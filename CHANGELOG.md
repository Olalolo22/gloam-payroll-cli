# Changelog

All notable changes to `gloam-payroll-cli` are documented here.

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
