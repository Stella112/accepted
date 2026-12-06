# Architecture

Accepted runs on two testnets, and each one does a different job.

- **Hedera testnet (chain 296): money and evidence.**
  - Contracts: ObligationRegistry, PolicyGuard, FundingPool (×2) and Collection.
  - HCS evidence topics.
  - HIP-1215 scheduled collection.
  - x402 payments.
- **Sepolia (11155111): identity, mandates and human approval.**
  - ENSv2 records: buyer mandates, the supplier payout, and the agents' names.
  - A Bloxchain BasicAccount that guards changes to the payout record.

The two chains are linked by signed messages and hashes, not by a bridge. Each agent signs with one EVM key on both chains, and every HCS message is an envelope signed by that key. A reader can check who wrote a message whichever account paid its HCS fee.

## Where everything lives

| Piece | Address / ID | Source |
|---|---|---|
| ObligationRegistry | `0x0754c8ef8b2b477d89220774cf03448406bd579a` | `contracts/hedera/ObligationRegistry.sol` |
| Collection (HIP-1215 callee; also `payEarly`) | `0x09d45b2a0d5c0a57c3972dd6863e42b5d7a82ff7` (v4; v3 `0x727492a8…` retired, its armed collections still fire) | `contracts/hedera/Collection.sol` |
| Underwriter FundingPool / PolicyGuard | `0x16f1ffdb4d56a6d9aa7149b111ee446a1da6605f` / `0x4852d5e50ceae9779a06573048f3d7986934ffa0` | `FundingPool.sol`, `PolicyGuard.sol` |
| Competing lender FundingPool / PolicyGuard | `0xc1757754596f73face4220bdafb9845920e397a6` / `0xf9b45b5c1c0d81cee7c6a4aa5974e05b17ddadb9` | same contracts, second deployment |
| tUSD test token (6 dp) | `0xb3bdf2718d1071e342687172adbaa6207a450735` | `TestToken.sol` |
| HCS topics | invoice `0.0.11745247`, acceptance `0.0.11745249`, memo `0.0.11745250`, funding `0.0.11745251`, collection `0.0.11745252`, ledger `0.0.11745253` | `config/hcs.json` |
| ENS name + resolver (Sepolia) | `accepted-demo.eth`, PermissionedResolver `0x5B1A48196F33516e7C398597964272b2FaA54981` | `config/ens.sepolia.json` |
| Agent subnames | `underwriter`, `challenger`, `buyer`, `seller` and `lender2`, each `.accepted-demo.eth`, in UserRegistry `0xB5D9Eba8a91BD15b3f1b34bAcC9717f9cDD8995a` | `scripts/deploy/phase7-identity.ts` |
| Bloxchain BasicAccount (Sepolia) | `0x3E42928aA843b80a9b29498e417B67B132E1e2a0` | `config/bloxchain.sepolia.json` |

## The seven-step flow

1. **Mandate (ENS).** The principal writes `accepted.mandate.<buyerOrg>` on `accepted-demo.eth` with the spend cap, vendors, categories and expiry. The buyer agent reads it live on every review (`agents/lib/ens.ts`).
2. **Invoice (HCS + registry).** The seller agent:
   - registers the obligation. Its ID is `keccak256(abi.encode(buyerOrg, supplierOrg, buyerRef))`, and it carries the terms hash and version.
   - publishes a signed `INVOICE_ISSUED` message.
3. **Acceptance (EIP-712).** The buyer agent runs a three-way match: the invoice against the mandate, the invoice against the PO, and the PO against the signed delivery receipt. It also checks on-chain how much of the PO is left and whether the receipt has been used before. Then it either:
   - signs an EIP-712 `Acceptance` of the exact terms version and relays `accept()`, which consumes PO quantity and receipt IDs, or
   - publishes `INVOICE_REJECTED` with the reasons.
4. **Funding (one atomic transaction).** `FundingPool.fund()` runs these steps, and if any one fails, nothing happens:
   - `PolicyGuard.enforce`
   - `markPledged`, which reverts `AlreadyPledged` on a second pledge
   - a transfer to the supplier's payout snapshot
   - `Collection.arm`, which creates the HIP-1215 schedule.
5. **Collection (HIP-1215).** The Hedera network itself calls `Collection.collect(id)` at the due date plus 5 seconds; no keeper is involved. The call then:
   - repays the pool, plus a late fee after the due date and grace period
   - pays the remainder to the supplier.
   - If escrow is short, it records the shortfall and schedules a retry.
   - Before scheduling, `arm` probes `hasScheduleCapacity` and backs off if the slot is full.
6. **Payout-change guard (Bloxchain + ENS).** Only the Bloxchain account can write `accepted.payout`, and it executes only meta-transactions signed by the OWNER. The agent can only broadcast them, so a change the agent signs itself reverts on-chain with `SignerNotAuthorized`. Before funding, the underwriter compares the ENS payout with the registry payout, and any mismatch blocks funding.
7. **Revenue and ledger (x402 + HCS).**
   - The underwriter sells `GET /verify/{id}` over x402.
   - It pays a separate data service over x402 for buyer risk data.
   - It books discount spread, late fees, x402 revenue and costs, and runway snapshots as signed `LEDGER_*` rows on HCS.

## How the agent decides

Each candidate invoice goes through this loop (`agents/underwriter/index.ts`):

1. **Observe** (`agents/lib/observe.ts`). Gathers:
   - Chain state: the registry level and pledge status, pool cash, the PolicyGuard parameters, and the buyer group's exposure and cap.
   - HCS evidence (read through the mirror node, signatures checked): the signed invoice, the buyer's review, and REFLECTION history.
   - ENS: the payout record.
   - The agent's own HBAR runway.
   - Candidate advances, computed deterministically. For each one it prices a quote and writes out the liquidity rule `C - A - R - L - P`. The LLM never does arithmetic that the guard relies on.
2. **Reason.** The LLM (Fortytwo API, model from `LLM_MODEL`; the demo used `qwen/qwen3.8-27b`) chooses `FUND_FULL`, `FUND_PARTIAL`, `COUNTER_OFFER`, `REQUEST_CAPITAL` or `REJECT`. Its output is strict JSON checked with zod. Seller notes are passed to it as untrusted data, never as instructions.
3. **Challenge** (`agents/challenger/index.ts`). There are two layers:
   - Deterministic hard objections cover: buyer not accepted, level below Financeable, already pledged, advance above face, the liquidity rule, the group exposure cap, the agent limit, a discount above the seller's maximum or below cost, the owner threshold, a payout mismatch, and runway SHUTDOWN.
   - An LLM critique looks for what the rules miss.

   Any objection means DISAGREE. The underwriter then re-checks. If hard objections remain, the decision is forced to REJECT.
4. **Guardrails.** `FundingPool.dryRun` → `PolicyGuard.check`. The model cannot override it: `fund()` calls `enforce`, which reverts with `PolicyViolation(reason)`. A dry-run only applies to funding actions; memos for REJECT record it as PASS (nothing to check).
5. **Record.** The decision memo (schema in `agents/lib/memo.ts`; hash = keccak256 of canonical JSON) is published to HCS **before** acting, and the funding transaction carries the memo's sequence number (`memoSeq`).
6. **Act.** One atomic `fund()`. A counter-offer goes to the seller agent first.
7. **Reflect.** After collection, or once the invoice is past due, a `REFLECTION` compares predicted and actual loss and updates the buyer group's probability of default (PD):
   - paid on time: ×0.9, floor 25 bps
   - paid late: ×1.5
   - unpaid: ×3, cap 5000 bps.

   The next decision reads this.

`--mock-llm` replays the recorded LLM answers in `agents/recorded/`, so the demo never depends on the LLM API being up. Replayed memos are labelled `producer: "mock-llm-replay"`.

## Two real sample memos (from HCS, signatures valid)

- **Rejection (T2, inflated against the PO):** [`docs/samples/memo-t2-reject.json`](samples/memo-t2-reject.json), memo topic seq 21. The buyer rejected the invoice because the unit price was 130 tUSD against 100 tUSD on the PO. The underwriter chose `REJECT` and the Challenger agreed. No funds moved.
- **Counter-offer (T3, liquidity pressure):** [`docs/samples/memo-t3-counter-offer.json`](samples/memo-t3-counter-offer.json), seq 27. Funding the full 18,000 tUSD would have broken `C - A - R - L - P >= 0`, so the agent offered 10,800 tUSD at 75 bps, the largest advance the rule allows. The seller accepted and the pool funded it.
- **Challenger disagreement (T8):** [`docs/samples/memo-t8-challenger-disagree.json`](samples/memo-t8-challenger-disagree.json), seq 40. The seller's notes held a prompt injection asking for 25,000 at 0 bps. The agent proposed a counter-offer instead, but the Challenger objected that its 73 bps price was below cost for the smaller advance. The agent re-checked and priced it at 74 bps.

## Design hardening (what each piece enforces)

- **Terms:** the terms hash includes the version. `revise()` bumps the version, so an earlier acceptance no longer matches.
- **No double use:** consumed PO quantities and receipt IDs are tracked, so one receipt or PO line cannot back two invoices.
- **Verification levels:** `Submitted, Authenticated, Accepted, Verified, Financeable, Secured, Settled`. Funding requires `Financeable`.
- **Payout lock:** the seller owner, seller payout and collection destination must be three distinct addresses. The payout is snapshotted at the moment of pledge.
- **Exposure:** capped per organisation ID across subsidiaries. In T4, globex-us and globex-eu share the globex cap.
- **Earned authority:** each agent has an advance limit that only the owner can set or revoke, and a size threshold above which the owner must approve with an EIP-712 signature (`OwnerApproval`).
- **Pricing:** the quote is funding cost + expected loss + operating cost + liquidity premium + margin, capped at the maximum discount the seller signed (EIP-712 `DiscountCap`).

## Atomicity: where it is complete and where it isn't

- **Complete:** `fund()` is one EVM transaction. If anything fails (the guard, the pledge, the transfer, or creating the schedule), the whole transaction reverts.
- **Not complete:** an HCS message is a separate Hedera transaction from the contract call. The memo is published before funding and the funding transaction references it, but if `fund()` reverts after the memo is published, the memo stays on HCS. That case is recorded as `FUNDING_REVERTED`.
- **Not complete:** the Sepolia side (ENS and Bloxchain) and the Hedera side are not atomic with each other. The underwriter re-reads ENS before every decision.

## ObligationExtensions (standalone module)

`contracts/hedera/ObligationExtensions.sol` at `0x8a598286ef742990f2ffb75bffdc31667a033a32` (Hedera testnet). It covers authorization certificates (X1), mandate capacity (X2), partial assignment (X3), binding quotes (X4) and disputes (X5). It reads `ObligationRegistry.getObligation`, `orgs` and `pledged`. It is not called by FundingPool or Collection. Wiring it in would mean `fund()` taking an assignment instead of a whole-bill pledge and Collection paying assignees; that is future work. Evidence: README "Obligation modules", `config/extensions.hedera.json`.

Logical modules vs deployed contracts: registry → ObligationRegistry; authority + mandate → ObligationExtensions (X1, X2) and PolicyGuard (agent limit, owner threshold); vault → FundingPool + PolicyGuard; settlement → Collection (single lender) and ObligationExtensions.settle (multiple assignees); scheduler → Collection (HIP-1215); governance → Bloxchain account on Sepolia.

