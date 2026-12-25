import { createHash, randomBytes } from "node:crypto";
import { existsSync, mkdirSync, readFileSync, renameSync, writeFileSync } from "node:fs";
import { homedir } from "node:os";
import { dirname, join } from "node:path";
import {
  GLOAM_ARTIFACTS_URL,
  PQ_ARTIFACTS,
  PQ_NOT_READY_MESSAGE,
  artifactProver,
  ceremonyForChainId,
  circuitArtifactFiles,
  pqArtifactsReady,
  pqProver,
  pqWasmBackend,
  type CeremonyKind,
  type GloamCircuit,
  type PqCircuit,
  type PqWasmBackend,
  type ProofSystem,
  type Prover,
} from "@gloamtrade/sdk";

/**
 * `payroll_total` verification key hashes for optional local `--snark` verification.
 * Proving artifacts (`.wasm` and dev/final `.zkey`) are resolved directly from
 * `@gloamtrade/sdk` (`circuitArtifactFiles` / `CIRCUIT_SHA256`, added in `0.8.2`).
 */
export const PAYROLL_TOTAL_VKEYS: Record<CeremonyKind, { path: string; sha256: string }> = {
  dev: {
    path: "payroll_total_vkey.json",
    sha256: "52be3bb32335f3ec838cf02aa6eab2b30134d6df3f32ffbc5f39a49862b8d44a",
  },
  production: {
    path: "final/payroll_total_vkey.json",
    sha256: "83f3d0998ac773db5556491908480fbdb3decaefd0fd8d908973d31fe5fc7bc8",
  },
};

export interface ResolvedCircuitPaths {
  wasm: string;
  zkey: string;
  vkey?: string;
  ceremony: CeremonyKind;
}

export function defaultCircuitsCacheDir(): string {
  return process.env.GLOAM_CIRCUITS_CACHE?.trim() || join(homedir(), ".cache", "gloam", "circuits");
}

function sha256Hex(buf: Uint8Array): string {
  return createHash("sha256").update(buf).digest("hex");
}

async function ensureVerifiedFile(
  cacheDir: string,
  relPath: string,
  expectedSha256: string,
  baseUrl: string = GLOAM_ARTIFACTS_URL
): Promise<string> {
  const dest = join(cacheDir, relPath);
  if (existsSync(dest)) {
    const existing = readFileSync(dest);
    const actual = sha256Hex(existing);
    if (actual === expectedSha256) return dest;
    throw new Error(
      `Cached circuit file ${dest} failed SHA-256 check (got ${actual}, expected ${expectedSha256}). Delete it and retry.`
    );
  }

  const root = baseUrl.replace(/\/+$/, "");
  const url = `${root}/${relPath}`;
  const res = await fetch(url);
  if (!res.ok) {
    throw new Error(`Failed to download circuit artifact ${url} (HTTP ${res.status}).`);
  }
  const bytes = new Uint8Array(await res.arrayBuffer());
  const actual = sha256Hex(bytes);
  if (actual !== expectedSha256) {
    throw new Error(
      `Downloaded circuit artifact ${url} failed SHA-256 verification (got ${actual}, expected ${expectedSha256}).`
    );
  }
  mkdirSync(dirname(dest), { recursive: true });
  // Atomic rename prevents a killed download from leaving a half-written cache file.
  const tmp = `${dest}.tmp.${process.pid}.${randomBytes(4).toString("hex")}`;
  writeFileSync(tmp, bytes);
  renameSync(tmp, dest);
  return dest;
}

/**
 * Resolve and SHA-256-verify local circuit files via `@gloamtrade/sdk`'s pinned
 * `circuitArtifactFiles` matching the target chain's ceremony (`dev` vs `production`).
 */
export async function resolveCircuitArtifacts(
  circuit: GloamCircuit,
  chainId: number,
  opts?: { cacheDir?: string; baseUrl?: string; includeVkey?: boolean }
): Promise<ResolvedCircuitPaths> {
  const ceremony = ceremonyForChainId(chainId);
  const cacheDir = opts?.cacheDir ?? defaultCircuitsCacheDir();
  const baseUrl = opts?.baseUrl ?? GLOAM_ARTIFACTS_URL;

  const spec = circuitArtifactFiles(circuit, ceremony);
  const [wasm, zkey] = await Promise.all([
    ensureVerifiedFile(cacheDir, spec.wasm, spec.sha256.wasm, baseUrl),
    ensureVerifiedFile(cacheDir, spec.zkey, spec.sha256.zkey, baseUrl),
  ]);

  let vkey: string | undefined;
  if (opts?.includeVkey && circuit === "payroll_total") {
    const vkeySpec = PAYROLL_TOTAL_VKEYS[ceremony];
    vkey = await ensureVerifiedFile(cacheDir, vkeySpec.path, vkeySpec.sha256, baseUrl);
  }

  return { wasm, zkey, vkey, ceremony };
}

/** Load and parse a SHA-256-verified `payroll_total` verification key JSON. */
export async function loadPayrollVkey(
  chainId: number,
  opts?: { cacheDir?: string; baseUrl?: string }
): Promise<unknown> {
  const ceremony = ceremonyForChainId(chainId);
  const cacheDir = opts?.cacheDir ?? defaultCircuitsCacheDir();
  const baseUrl = opts?.baseUrl ?? GLOAM_ARTIFACTS_URL;
  const spec = PAYROLL_TOTAL_VKEYS[ceremony];
  const file = await ensureVerifiedFile(cacheDir, spec.path, spec.sha256, baseUrl);
  return JSON.parse(readFileSync(file, "utf8")) as unknown;
}

let pqBackend: { key: string; backend: Promise<PqWasmBackend> } | null = null;

/**
 * pq-core's prover module (the file `PQ_ARTIFACTS.prover` names and pins; its name changes with each build),
 * downloaded and checked once, then kept for the process.
 */
function loadPqBackend(cacheDir: string, baseUrl: string): Promise<PqWasmBackend> {
  const key = `${cacheDir}|${baseUrl}`;
  if (!pqBackend || pqBackend.key !== key) {
    const backend = (async () => {
      const file = await ensureVerifiedFile(cacheDir, PQ_ARTIFACTS.prover.file, PQ_ARTIFACTS.prover.sha256, baseUrl);
      return pqWasmBackend(readFileSync(file));
    })();
    const entry = { key, backend };
    pqBackend = entry;
    // A failed download or start is not kept, so the next proof tries again.
    backend.catch(() => {
      if (pqBackend === entry) pqBackend = null;
    });
  }
  return pqBackend.backend;
}

/**
 * The prover for `circuit` on the vault being paid from.
 * - `groth16` (the old vaults): snarkjs with the pinned `.wasm` + `.zkey` for the chain's key set.
 * - `pq` (the post-quantum vaults): pq-core's WebAssembly prover with the circuit's pinned `.pqc`
 *   blob and the same circom witness generator (`.wasm`). Proofs are about 61 KB (shield) and
 *   152 KB (transfer). Each proof's randomness is drawn inside the SDK's backend; nothing here
 *   passes a seed. Every file is checked against the SHA-256 the SDK pins before use.
 */
export async function resolveVaultProver(
  circuit: PqCircuit,
  chainId: number,
  proofSystem: ProofSystem,
  opts?: { cacheDir?: string; baseUrl?: string }
): Promise<Prover> {
  if (proofSystem === "groth16") {
    return artifactProver(await resolveCircuitArtifacts(circuit, chainId, opts));
  }
  if (!pqArtifactsReady()) throw new Error(PQ_NOT_READY_MESSAGE);
  const ceremony = ceremonyForChainId(chainId);
  const cacheDir = opts?.cacheDir ?? defaultCircuitsCacheDir();
  const baseUrl = opts?.baseUrl ?? GLOAM_ARTIFACTS_URL;
  const blobSpec = PQ_ARTIFACTS.blob[circuit];
  const witnessSpec = circuitArtifactFiles(circuit, ceremony);
  // Fetch and check everything up front, so a bad download fails before any note is made.
  const [blobFile, witnessFile] = await Promise.all([
    ensureVerifiedFile(cacheDir, blobSpec.file, blobSpec.sha256, baseUrl),
    ensureVerifiedFile(cacheDir, witnessSpec.wasm, witnessSpec.sha256.wasm, baseUrl),
  ]);
  const backend = await loadPqBackend(cacheDir, baseUrl);
  return pqProver({
    backend,
    circuit,
    load: async () => ({ blob: readFileSync(blobFile), wasm: readFileSync(witnessFile) }),
  });
}
