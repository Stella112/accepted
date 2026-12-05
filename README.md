# Accepted

An autonomous obligation and working-capital protocol (ETHGlobal Agentic Markets, testnet only). The flagship flow is invoice financing. A buyer agent accepts a supplier's invoice against a purchase order and a delivery receipt, and signs that acceptance with EIP-712. An underwriting agent reasons about the invoice, a Challenger agent tries to refute its decision, and PolicyGuard enforces the limits on-chain. The pool funds the invoice early at a discount, and a Hedera HIP-1215 scheduled call collects it on the due date.

Nothing here is claimed as working unless it appears as VERIFIED in [docs/TRUTH.md](docs/TRUTH.md), with a transaction hash or command output. The full README (architecture, economics, track evidence, real-vs-simulated, known limits) is completed in Phase 8.

## Quickstart (from a fresh clone)

Requirements:
- Node 20 or later.
- Foundry (`forge`).
- Git, with submodules.

```bash
git clone --recursive <repo-url> accepted && cd accepted
npm ci
cd contracts && forge build && forge test && cd ..   # contract tests
npm test                                             # vitest (agents/lib, challenger)
npm run typecheck
```

### Run the demo against the deployed testnet contracts

The addresses and topic IDs of the deployed contracts are committed in `config/`. To run against them:

1. Copy `.env.example` to `.env`.
2. Fill in the testnet keys. They must be the keys of the accounts listed in `config/accounts.sepolia.json`, so ask the builder for them, or deploy your own (below).
3. Run the demo:

```bash
npm run demo          # live: six invoices (T1-T6), spoofed payout change (T7), prompt injection (T8)
npm run demo:mock     # same flow; LLM answers replayed from agents/recorded/ (labelled mock-llm-replay)
npm run dashboard     # read-only dashboard on http://localhost:5173 (no keys needed)
```

What the demo needs:
- **LLM:** the demo calls the Fortytwo API (OpenAI-compatible) with `LLM_MODEL` from `.env`.
- **Gas:** the agents spend testnet HBAR. To top them up from the operator account, run `npx tsx scripts/deploy/topup.ts seller=30 buyer=30 underwriter=30`. It pays only the roles listed in `config/accounts.sepolia.json`.
- **Timing:** T4 waits until earlier globex advances have been collected, which can take up to about 20 minutes after a previous run. T1 waits about 3 minutes for its scheduled collection to fire.

### Deploy your own (Hedera testnet + Sepolia)

Run these in order (scripts in `scripts/deploy/`, Phase 0 spikes in `scripts/phase0/`):

```bash
npx tsx scripts/deploy/phase1.ts          # TestToken + ObligationRegistry, demo orgs
npx tsx scripts/deploy/phase2.ts          # PolicyGuard, FundingPool x2, Collection (HIP-1215)
npx tsx scripts/deploy/phase3-topics.ts   # HCS topics
npx tsx scripts/phase0/s3-ens.ts          # ENS name + resolver on Sepolia (ENSv2 beta)
npx tsx scripts/phase0/s4-bloxchain.ts    # Bloxchain BasicAccount guarding the payout record
npx tsx scripts/deploy/phase5-ens.ts      # buyer mandates as ENS text records
npx tsx scripts/deploy/phase5-align-payout.ts
```

## What is real and what is simulated (short form)

| Real (testnet records) | Simulated or builder-owned |
|---|---|
| Contract calls, reverts, HIP-1215 scheduled collections on Hedera testnet | All organisations, invoices, POs and receipts are demo data |
| Signed HCS evidence (every message carries the agent's EVM signature) | tUSD is a builder-minted test token; buyer escrow is builder-funded |
| ENS records on Sepolia; Bloxchain-guarded payout changes | Every agent account and the HCS fee payer are builder-owned |
| LLM decision memos (`producer: "llm"`) | `--mock-llm` replays recorded answers (`producer: "mock-llm-replay"`) |
