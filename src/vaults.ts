import {
  GLOAM_LEAVES_URL,
  gloamLeafSeed,
  pqNetwork,
  type GloamNetwork,
  type ProofSystem,
  type TreeSeed,
  type VaultView,
} from "@gloamtrade/sdk";
import type { Address } from "viem";

/**
 * Gloam's post-quantum move (SDK 0.13, 8–9 December 2026).
 *
 * Every EVM mainnet (and Base Sepolia) got a NEW vault next to the old one. The new vault
 * checks hash-based (post-quantum) proofs; the old one keeps checking Groth16 proofs for the
 * notes still in it. Both have the same ABI, notes, tree and public inputs.
 *
 * - New payroll runs always fund and pay in the network's live vault (the new one where it exists).
 * - A run started before the move keeps finishing in the vault it started in, so a payment that
 *   was in flight is re-proved and re-sent exactly as recorded and can never be paid twice. The
 *   relay still serves the old vault when a request names it, which SDK 0.13+ does.
 */

/** A network with its live vault applied (`pqNetwork`): `pool` and `deployBlock` are the vault new money goes to. */
export type LiveNetwork = GloamNetwork & {
  proofSystem: ProofSystem;
  legacyPool: VaultView | null;
  moveRouter: Address | null;
};

/** The vault one payroll run proves and pays against. */
export interface RunVault {
  pool: Address;
  deployBlock: bigint;
  proofSystem: ProofSystem;
  /** True when this is the network's old vault (a run started before Gloam's post-quantum move). */
  legacy: boolean;
}

/** The network with its live vault: the post-quantum vault on a network that moved, else unchanged. */
export function liveNetwork(net: GloamNetwork): LiveNetwork {
  // Already pointed at its live vault: applying pqNetwork twice would read the new vault as the old one.
  if (isLiveNetwork(net)) return net;
  return pqNetwork(net);
}

function isLiveNetwork(net: GloamNetwork): net is LiveNetwork {
  return "proofSystem" in net && "legacyPool" in net && "moveRouter" in net;
}

/** The network's live vault, as a RunVault. */
export function liveVault(net: GloamNetwork | LiveNetwork): RunVault {
  const live = liveNetwork(net);
  return { pool: live.pool, deployBlock: live.deployBlock, proofSystem: live.proofSystem, legacy: false };
}

/**
 * The vault a run recorded (`state.pool`): the live vault, or the old vault of a network that
 * moved. Refuses any other address, so a ledger can never be pointed at a vault that is not Gloam's.
 */
export function vaultForPool(net: GloamNetwork | LiveNetwork, pool: string): RunVault {
  const live = liveNetwork(net);
  const p = pool.toLowerCase();
  if (live.pool.toLowerCase() === p) {
    return { pool: live.pool, deployBlock: live.deployBlock, proofSystem: live.proofSystem, legacy: false };
  }
  if (live.legacyPool && live.legacyPool.pool.toLowerCase() === p) {
    return {
      pool: live.legacyPool.pool,
      deployBlock: live.legacyPool.deployBlock,
      proofSystem: live.legacyPool.proofSystem,
      legacy: true,
    };
  }
  throw new Error(
    `Vault ${pool} is not a Gloam vault on ${net.label} (${net.key}). Live vault: ${live.pool}${
      live.legacyPool ? `, old vault: ${live.legacyPool.pool}` : ""
    }.`
  );
}

/**
 * Where a cold tree sync gets its leaves: Gloam's public leaf list for that vault. The list is
 * never trusted (createTreeSync checks the rebuilt root against the vault on chain and walks the
 * chain when it does not match). The old vault's list is served with `&vault=old`.
 */
export function vaultLeafSeed(net: GloamNetwork, vault: RunVault): TreeSeed {
  if (!vault.legacy) return gloamLeafSeed(net.key);
  return async () => {
    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(), 20_000);
    try {
      const res = await fetch(
        `${GLOAM_LEAVES_URL}?network=${encodeURIComponent(net.key)}&vault=old`,
        { signal: ctrl.signal, headers: { Accept: "application/json" } }
      );
      return res.ok ? await res.json() : null;
    } catch {
      return null;
    } finally {
      clearTimeout(timer);
    }
  };
}
