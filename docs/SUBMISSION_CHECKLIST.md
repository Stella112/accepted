# Submission checklist

Deadline: **Sunday 2026-12-06 18:00 Lagos (17:00 UTC)**. Plan to submit by 16:00 Lagos.

## Track proof map (spec section 9.1)

| Track | Requirement | Proof artifact | Status |
|---|---|---|---|
| Hedera Most Profitable | Own account that earns and spends | Underwriter `0.0.11744751`: x402 inflow tx `0.0.9185802@1796483992.610032388`, x402 outflow `0.0.9185802@1796483998.668807947`, gas outflows on HashScan | DONE |
| Hedera Most Profitable | Paid for work, and pays at least one of its own inputs | x402 `/verify` revenue (ledger seq 5) and x402 risk-data cost (ledger seq 6) | DONE |
| Hedera Most Profitable | Revenue from non-builder counterparties | All counterparties are builder-owned and tagged so; README lists them | **NOT DONE**: needs an external payer (Maris to recruit) |
| Hedera Most Profitable | Revenue and cost ledger on HashScan | HCS topic `0.0.11745253` (signed LEDGER_* rows) | DONE |
| Hedera Most Profitable | Public repo; README (setup, architecture, economic model); demo ≤ 5 min | README.md, docs/ARCHITECTURE.md, docs/ECONOMICS.md, docs/DEMO_SCRIPT.md | DONE (docs). Repo public: https://github.com/Stella112/accepted. **Video not recorded** |
| Hedera Smartest DeFi | Decides and executes a DeFi action | Funding advances + HIP-1215 collections on testnet, each tied to a memo seq on HCS (T1, T3, T4, T5, T9) | DONE |
| Hedera Smartest DeFi | README explains how it decides | README "How the agent decides"; docs/ARCHITECTURE.md with real sample memos (rejection, counter-offer) | DONE |
| Hedera Smartest DeFi | Extras | Live mirror data; PolicyGuard; HCS audit trail; underwriter + Challenger + competing lender; x402 for data; ERC-8004 agents 411-415 on Hedera testnet (config/erc8004.hedera.json) | DONE |
| ENS | Names resolve; records drive behaviour | Mandates read live in the buyer review (log prints `ens:accepted-demo.eth#accepted.mandate.acme-buyer`); the payout record drives the funding check (T7) | DONE |
| ENS | Agents have ENS names with endpoint and capability records | `underwriter/challenger/buyer/seller/lender2.accepted-demo.eth` (scripts/phase7/check-identity.ts) | DONE (the underwriter's endpoint is localhost, and the record says so) |
| ENS | Live demo | Video | **NOT DONE** (recording) |
| Bloxchain | One allowed and one rejected on-chain action | rejected [0x95069b2f…](https://sepolia.etherscan.io/tx/0x95069b2fe2cb3e3b2d97b94efc342a9276ae246dbd5f573c5d287bbc2356fc01), allowed [0x90b5067e…](https://sepolia.etherscan.io/tx/0x90b5067e596c27928ccf18219a76ca18dc91a5c62a6d749541d8dfa5c4b16669) | DONE |
| Bloxchain | FEEDBACK.md | FEEDBACK.md | DONE |
| Bloxchain | Feedback form | Maris submits | **NOT DONE** (Maris) |

## Acceptance tests (spec section 6)

| # | Status | Evidence |
|---|---|---|
| T1–T8 | PASS (live, across two runs) | docs/TRUTH.md P4–P6 |
| T9 | PASS | docs/TRUTH.md (Phase 2) |
| T10 | PASS (the clone reuses the deployed contracts and builder keys) | docs/TRUTH.md P6 |

## Before submitting (Maris)

- [x] Make the GitHub repo public (https://github.com/Stella112/accepted); `.env` is not in history (checked 2026-12-06: only `.env.example`).
- [ ] Record the 5-minute video using docs/DEMO_SCRIPT.md.
- [ ] Optional: recruit one external payer for `/verify`, which turns the external-revenue row to DONE.
- [ ] Submit the Bloxchain feedback form.
- [ ] Confirm with organizers whether one project can enter both Hedera tracks. The README makes no claim either way.
- [ ] Submit by 16:00 Lagos.
