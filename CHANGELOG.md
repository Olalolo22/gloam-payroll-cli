# Changelog

All notable changes to `gloam-payroll-cli` are documented here.

## 0.4.0 (25 December 2026)

### Pays from Gloam's post-quantum vaults (SDK `^0.18.0`, from `^0.12.0`)
On 8–9 December 2026 Gloam moved every EVM mainnet (Robinhood Chain, Tempo, Base, Ethereum, Elysium, BNB Chain) to a new vault that checks post-quantum (hash-based) proofs. `0.3.x` could not see the move: it kept funding the old vaults, and its relay requests named no vault, so the relay checked them against the new one and turned them down.

- **New runs fund and pay in the post-quantum vault.** Deposits and payments are proved with the SDK's post-quantum prover (`pqProver` + `pqWasmBackend`); its files are downloaded once and checked against the SDK's pinned SHA-256 like the Groth16 files.
- **Relay requests name their vault** (SDK 0.13+), so a note is always spent in the vault it is in. The relay writes the ~152 KB payment proof in parts itself.
- **`--direct` sends in parts.** A post-quantum payment is too big for one transaction (128 KiB on most nodes, 95,000 bytes on Robinhood Chain, 85,000 on Elysium), so its start is written through `GloamProofStage` first, then the payment goes as `forward()`. Those writes move nothing, and a retry writes only the parts still missing.
- **Safer `--direct` retries.** An error on a direct payment's final transaction now leaves the row `unconfirmed` (it was `failed`), so `resume` checks the chain and re-sends the identical payment only if it did not land. Only a failed part write, which pays nothing, marks a row `failed`.
- **Runs started before the move finish safely.** A ledger pointing at an old vault keeps proving with Groth16 against that vault while any of its money or an in-flight payment is there, so nothing is paid twice. A run none of whose money reached the old vault moves to the new vault. Any other vault address in a ledger is refused.
- `--funding-note` refuses a note in an old vault, with how to move it.
- `plan` and `networks` show each network's vault kind (`proofSystem`, and `oldPool` in `--json`).

### `@name` payees resolve to post-quantum addresses
GloamNamesPQ went live on Robinhood Chain mainnet on 11 December 2026 (`0xEF8103d6563e0C292655c1a8a3624b3a6171cD4a`). Names are now read there first: if the holder added a post-quantum key, the name pays their `gloamr2.` address; if not, or that read fails, it pays their classic `gloamr1.` address from GloamNames, as before. Name records now carry `classicTag` too.

### Short Gloam addresses (`gloamr3.`)
- CSVs can use a post-quantum address's 36-character short form. `plan` and `run` look up the full address on Base mainnet and check it is exactly the one the short address names.
- A short address that is not on chain, leads to the wrong keys, or can't be read right now is a row issue, so `run` stops before any money moves.
- The run ledger keeps the full address (and the short one as `shortTag`), so `resume` pays the same person.
- `plan --json` gains `shortCount`, `unresolvedShortCount` and `resolvedShortAddresses`. `--offline` skips this lookup too.

### Delisted tokens are caught early
- Gloam takes no new deposits of GRIFT, PONS, CASHCAT, AI and ORBIO on Robinhood Chain. `plan` now says so (`depositsClosed` in `--json`) and exits 1; `run` refuses before writing a ledger, and `resume` before paying for a token approval.
- A private note already held in one still pays a run with `--funding-note`.
- `networks` lists these tokens apart (`delisted` in `--json`).

### Solana
- `@heliuslabs/spr` `0.10.1-alpha` (from `0.9.0-alpha`), which SDK 0.18.0 needs. Payments now carry Helius's signature on each proof. Solana mainnet accepts payments with and without it today; devnet already asks for it.

## 0.3.0 (6 December 2026)

### Upgraded `@gloamtrade/sdk` to `^0.12.0` (from `0.9.0`)
The old `^0.9.0` range could never pick up 0.10 or later, so the CLI was stuck three releases behind.

### Post-quantum Gloam addresses (`gloamr2.`)
- **Pay `gloamr2.` addresses.** New Gloam receive keys are post-quantum by default since SDK 0.12.0, and an older SDK refuses to pay them. CSVs can now mix classic `gloamr1.` and post-quantum `gloamr2.` addresses; payments to `gloamr2.` are sealed with ML-KEM-768 + P-256, and the larger ticket (up to ~3.2 KB) still fits the GloamPayMemo board and the relay's memo cap.
- **`plan` counts post-quantum payees** (`postQuantumCount` in `--json`), and a mistyped `gloamr2.` address gets the same "incomplete or mistyped" message as a `gloamr1.` one.
- **`new-receive-key`** now makes a `gloamr2.` key (with its secret `mlkemSeed`) by default; `--classic` makes a `gloamr1.` key.
- `@name` payees still resolve to `gloamr1.`: Gloam's post-quantum names registry (GloamNamesPQ) is not deployed yet.

### Solana reliability (SDK 0.10.1)
- Sends now rebroadcast while waiting and are re-sent once if Solana drops them. The ledger records `resent`, the fee (`feeLamports`, `feePaidBy`) and, for a payment still pending, its signed transaction, so `resume` keeps rebroadcasting the same transaction while it checks it. `status --json` shows `resent` and `feeLamports`.
- **No double top-up:** a funding add that was still pending is checked on `resume` before the balance is topped up again.

### Asset notices and ZEC on Solana (from #2)
- ZEC (Zcash bridged to Solana by NEAR's Omni Bridge, 8 decimals) is listed on Solana mainnet, from SDK 0.9.1.
- `plan` and `networks` show an asset's notice (`asset.note`), such as what stays public when bridging or adding ZEC, in text and `--json` output.

### Proof wording and security
- `verify-token` says a passing payroll total check is not settlement (`final: false` and `finality` in `--json`), matching Gloam's 4 December 2026 change.
- Picks up SDK 0.11.1's fix that strips invisible Unicode format characters from payment notes.

## 0.2.0 (23 November 2026)

### Safety & Crash-Recovery Fixes
- **Same-payment re-proving on `resume`**: Retrying an `unconfirmed` EVM row now re-proves the exact same `(spend -> payment, change)` outputs against a fresh Merkle path (matching official Gloam's `samePaymentWitness`) instead of generating new secrets and overwriting an in-flight payment or change note.
- **Shield-deposit crash & revert recovery**: Reconciles an unconfirmed `activeNote` against `commitmentSeen` and receipt status on `resume`, clearing failed/unbroadcast shield attempts cleanly instead of stranding the ledger.
- **RPC lag & network-drop resilience**: Retries Merkle tree sync with backoff after mined transactions, keeps ambiguous relay/network drops `unconfirmed` so `resume` always checks on-chain first, confirms `commitmentSeen` after receipts, and retries unposted `GloamPayMemo` notices on `resume`.
- **Spreadsheet formula-injection protection**: Payout CSV exports now neutralize cells starting with `=`, `+`, `-`, `@`, `\t`, or `\r` with a leading `'` (matching official Gloam).
- **Strict CLI argument parsing**: Switched to Node's built-in `util.parseArgs`, fixing a bug where boolean flags before positional arguments (such as `run --direct list.csv`) consumed filenames, and rejecting mistyped flags loudly.
- **Atomic circuit cache writes**: Downloads into `~/.cache/gloam/circuits` now write to a temp file before atomic rename.
- **Partial-proof guard**: `prove` now refuses unfinished EVM runs unless `--allow-partial` is explicitly passed.

### Parity with Official Gloam & SDK `0.9.0`
- **Gloam `@name` payees**: EVM CSVs now support `@name` recipients (e.g. `@ada`) and `gloam_name` / `gloam name` headers, resolved against `GloamNames` on Robinhood Chain mainnet (`4663`) with official blocked-name protection and explicit refusal of public `0x` wallet addresses.
- **Solana private payroll (`--network solana` / `solana-devnet`)**: Built on `@gloamtrade/sdk/solana` (Helius Privacy Rings) with pre-flight recipient registration checks, automatic balance top-up (or `--no-add`), relay rate-limit pacing, crash-safe `resume` via `solanaTxStatus`, and payout CSV export.
- **Script & CI commands**: Added `status <run.json>`, `networks`, `--json` output mode, `--offline` plan mode, `--version`, compiled `dist/` build, and `gloam-payroll` CLI binary entry.
- **Upgraded `@gloamtrade/sdk`** to `^0.9.0` with dynamic network discovery and clear archive-RPC guidance for BNB Chain `PrunedLogsError`.

### Repository Polish
- Added MIT `LICENSE`, `SECURITY.md`, `CHANGELOG.md`, and GitHub Actions CI (Node 20 & 22).

## 0.1.0 (22 November 2026)

- Initial headless EVM private CSV payroll runner (`plan`, `run`, `resume`, `prove`, `verify-token`, `new-receive-key`) and `gloamroll1:` total-proof CLI upgraded to `@gloamtrade/sdk` `0.8.2`.
