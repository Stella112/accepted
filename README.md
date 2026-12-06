# Accepted

**AI agents that check, finance and collect invoices, where the buyer's signed acceptance is the trust anchor and every decision is on a public record.**
Testnet only: Hedera testnet for money and evidence, Sepolia for ENS identity and Bloxchain approvals. Built for ETHGlobal Agentic Markets.

**[Try it live →](https://accepted.38-49-209-149.sslip.io)** · [Repo](https://github.com/Stella112/accepted) · [How the agent decides](#how-the-agent-decides) · [Quickstart](#quickstart) · [Real vs simulated](#real-vs-simulated)

![Accepted landing page](docs/screenshots/01-landing.png)

### At a glance (30 seconds)

| What | Proof (one click) |
|---|---|
| Buyer signs the exact invoice terms (EIP-712), AI lender funds it in one atomic tx | [funding tx on HashScan](https://hashscan.io/testnet/transaction/0xca7b1c6ff9a2308c171eedb658538ecd23f5f0230a828a5f0e5d6e9a1b2a5bbe) (child: SCHEDULE CREATE) |
| Hedera collects on the due date by itself (HIP-1215, no keeper) | [collection tx](https://hashscan.io/testnet/transaction/0xf8548feef305d2df5b402c70b9916a2c77fb341edf68b70b9a58c32383cebd29) (Scheduled: True) |
| AI decision memos and the Challenger, on a public log before money moves | [HCS memo topic 0.0.11745250](https://hashscan.io/testnet/topic/0.0.11745250) |
| Same invoice pledged twice → reverted | [AlreadyPledged revert](https://hashscan.io/testnet/transaction/0x87217e29995f4def749b61a4b23436883bb1906364a85b8e71d979f6dc66f884) |
| Prompt injection can't make the AI overspend → PolicyGuard reverts | [PolicyViolation revert](https://hashscan.io/testnet/transaction/0x60622017e8d69339746349bff27dfd69dcd2f8d58663c5655bbc7cd630b10c65) |
| Spoofed payout change rejected, owner-signed one applied (Bloxchain, Sepolia) | [rejected](https://eth-sepolia.blockscout.com/tx/0x95069b2fe2cb3e3b2d97b94efc342a9276ae246dbd5f573c5d287bbc2356fc01) · [approved](https://eth-sepolia.blockscout.com/tx/0x90b5067e596c27928ccf18219a76ca18dc91a5c62a6d749541d8dfa5c4b16669) |
| Mandates, payouts and agent identities are live ENS records | [ENS agents page](https://accepted.38-49-209-149.sslip.io/#/app/agents) |
| Test it yourself, no wallet needed | [Try it live](https://accepted.38-49-209-149.sslip.io/#/app/lab) |

## The problem, in 20 seconds

Invoices and receivables are claims that nobody can check. The same invoice gets pledged to several lenders, amounts get inflated against the purchase order, and bank details get swapped by spoofed change requests. AI agents now spend money too, often without a clear mandate. Lenders rely on paperwork and trust.

## What Accepted does

An obligation is a promise to pay, with terms, proof of performance and enforcement. The demo applies this to invoice financing:

1. **Mandate (ENS).** The buyer's human writes a spend mandate and payout accounts into ENS records on Sepolia. The agents read these records and have no hard-coded values.
2. **Invoice → acceptance.** The buyer's agent checks the invoice against the mandate, the purchase order and a signed delivery receipt (three-way match), then signs the exact terms version with EIP-712.
3. **Underwrite.** An AI lender writes a structured decision memo (fund, partial, counter-offer or refuse). A second AI, the Challenger, tries to refute the memo.
4. **Guardrails.** The PolicyGuard contract enforces exposure caps, the liquidity rule, the maximum discount and owner approval for large advances. The model cannot override it.
5. **Fund.** One atomic Hedera transaction runs the duplicate-pledge check, pays the supplier's snapshotted payout address and arms collection.
6. **Collect.** A HIP-1215 scheduled call collects on the due date and applies late fees.
7. **Protect payouts.** A payout-address change goes through a Bloxchain account. The agent can only request it, and the owner approves it by signature. A spoofed change is rejected on-chain.

Every step leaves evidence on Hedera Consensus Service: the invoice, the acceptance, the memo hash (posted *before* the money moves), the funding, the collection and a revenue/cost ledger.

## What you'll see (screenshots of the live site)

**A guided test on the start page.** Six steps for a judge: run it yourself, follow one bill, read the AI's reasoning, see a spoofed payout rejected, check ENS identities, verify on-chain. Role workspaces (supplier, buyer, recovery, modules) sit under the *By role* menu.

![Start page: test Accepted in six steps](docs/screenshots/02-workspace.png)

**Every obligation is a timeline.** Each step names the ENS agent that acted, where the mandate was read, and links to the proof on HashScan.

![Obligation timeline](docs/screenshots/03-obligation-timeline.png)

**The AI's reasoning is public.** This is a live decision memo: the invoice was inflated 30% against its purchase order, so the buyer's agent refused it and the AI lender said no. The inputs table shows the bill vs the PO, the learned default estimate, group exposure and the liquidity rule `C − A − R − L − P`.

![Decision memo: inflated invoice refused](docs/screenshots/04-finance-decision.png)

**Humans keep control of payouts (Bloxchain on Sepolia).** The owner signs, the agent can only broadcast, and a spoofed change is rejected on-chain. Tx hashes are listed for both outcomes.

![Bloxchain governance](docs/screenshots/05-governance-bloxchain.png)

**Agents are ENS names.** Each agent has endpoint and capability records. Its ERC-8004 identity on Hedera is linked and verified under draft ENSIP-25.

![Agents on ENS](docs/screenshots/06-agents-ens.png)

**Real transactions, not just UI.** The funding transaction creates its own HIP-1215 schedule, and the collection later fires by itself on HashScan. On Sepolia, the agent-signed payout change fails while the owner-signed one succeeds.

![HashScan: funding tx with child SCHEDULE CREATE](docs/screenshots/08-hashscan-funding-schedule.png)

![HashScan: scheduled collection, Scheduled = True](docs/screenshots/09-hashscan-scheduled-collection.png)

![Blockscout (Sepolia): spoofed payout change failed, owner-signed change succeeded](docs/screenshots/10-bloxchain-sepolia.png)

**Beyond one lender.** Five more mechanisms run live on testnet in one contract: authority certificates, mandate capacity, partial financing across lenders, binding quotes and disputes. They are standalone: deployed, tested and run on a real obligation, but **not yet wired into the main `fund()` path**.

![Obligation modules](docs/screenshots/07-modules.png)

## Try it in 2 minutes

Open **https://accepted.38-49-209-149.sslip.io** and click **Start the guided test**. **No wallet needed:** the demo organisations' agents hold their own testnet keys on the server and sign every transaction themselves (that is the point of autonomous agents). You choose the terms; every result links to HashScan or Etherscan. The top bar is the same path: Start here · Try it live · Obligations · AI decisions · Payout guard · ENS agents · Proof.

- **Just looking?** Go to *Obligations* and click any bill to read its story, then to *Finance* to read the AI memos (look for "second AI disagreed").
- **Want to test it?** Go to *Try it live* and submit your own invoice, or pick a preset: clean, inflated vs PO, urgent, prompt injection or a big invoice. The real agents handle it on Hedera testnet. All parties are builder-run demo agents; you set the terms. Face value is capped at 30,000 tUSD, and one run happens at a time. Runs stop automatically if the agent's HBAR runs low.
- **Want to pay the agent?** `GET https://accepted.38-49-209-149.sslip.io/verify/<obligationId>` is paid over x402 on Hedera testnet (0.1 HBAR to the underwriter). Every payment is a ledger row on HCS, tagged `external` unless the payer is a builder account.
- **Want to run it yourself?** See [Quickstart](#quickstart).

> Nothing here is presented as fact unless it is VERIFIED in [docs/TRUTH.md](docs/TRUTH.md) with a tx hash or command output. Everything simulated or builder-owned is labelled; see [Real vs simulated](#real-vs-simulated).

## Why two chains

The flow works best this way because each step has a native primitive:

- **Hedera testnet** holds the money and the evidence. It has native scheduled contract calls (HIP-1215) for collection, a consensus log (HCS) for evidence, cheap fast finality, and x402 for paid agent APIs.
- **Sepolia** holds identity and human approval: ENSv2 (mandates, payout records, agent names) and a Bloxchain account for signed owner approvals.

The chains are linked by signed messages and hashes, **not a trustless bridge**.

## Architecture in one screen

```
 Sepolia (ENS + Bloxchain)                 Hedera testnet (money + evidence)
 ─────────────────────────                 ───────────────────────────────────
 accepted-demo.eth                         ObligationRegistry  (canonical id, terms hash+version,
  ├ accepted.mandate.<buyer>  ──read──▶     EIP-712 acceptance, PO/receipt consumption, levels, pledged)
  ├ accepted.payout ◀─ only via ─┐         PolicyGuard  (exposure per org, liquidity rule C-A-R-L-P,
  └ <agent>.accepted-demo.eth    │          seller max discount, owner threshold, agent limit)
 Bloxchain BasicAccount ─────────┘         FundingPool.fund()  = enforce + pledge + transfer + schedule (atomic)
  (OWNER signs, agent only broadcasts)     Collection  (HIP-1215 scheduled collect, late fee, retry)
                                           HCS topics: invoice · acceptance · memo · funding · collection · ledger
 Agents (TypeScript): seller · buyer · underwriter (LLM) · challenger (rules + LLM) · competing lender
 x402: underwriter sells GET /verify/{id}; underwriter buys buyer risk data
```

Full details are in [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md): addresses, the seven-step flow, the decision loop, and real sample memos.

## How the agent decides

1. **Observe:** chain state, signed HCS evidence (through the mirror node), the ENS payout, and its own HBAR runway.
2. **Reason:** the LLM chooses one of `FUND_FULL`, `FUND_PARTIAL`, `COUNTER_OFFER`, `REQUEST_CAPITAL` or `REJECT`, picking from candidate quotes computed deterministically.
3. **Challenge:** deterministic objections plus an LLM critique. Any objection triggers a re-check, or a forced REJECT.
4. **Guardrails:** a PolicyGuard dry-run. On-chain `enforce` reverts anything the guard rejects, whatever the model says.
5. **Record:** the memo goes to HCS **before** acting, and the funding tx carries the memo's sequence number.
6. **Act:** one atomic transaction.
7. **Reflect:** after settlement, it compares predicted and actual loss and updates the buyer group's PD.

Sample memos (a rejection, a counter-offer, and a Challenger disagreement) are in [docs/samples/](docs/samples/).

## Demo results (Hedera testnet + Sepolia, live LLM)

| # | Scenario | Result | Evidence |
|---|---|---|---|
| T1 | Clean invoice | FUND_FULL 10,000 tUSD @ 75 bps. The HIP-1215 collect fired by itself (status Collected), then REFLECTION | fund [0xca7b1c6f…](https://hashscan.io/testnet/transaction/0xca7b1c6ff9a2308c171eedb658538ecd23f5f0230a828a5f0e5d6e9a1b2a5bbe) |
| T2 | Invoice inflated 30% above the PO (pattern only) | Buyer REJECTED it (`line-1-price, amount-vs-po`); agent REJECT; pool cash unchanged | memo seq 21 |
| T3 | Breaks the liquidity rule | COUNTER_OFFER 10,800 on 18,000 face; the memo shows `C - A - R - L - P`; seller accepted; funded | memo seq 27, fund 0xd0da5d5e… |
| T4 | Buyer group near its cap | globex-us took 15k, so globex-eu got FUND_PARTIAL 10k (= group headroom). Exposure is counted per org across subsidiaries | memo seq 31, 34 |
| T5 | Urgent seller | 225 bps (liquidity premium) within the seller-signed maximum of 250 | memo seq 37 |
| T6 | Already pledged | The competing lender funded first. Our agent REJECTed. A forced second pledge reverted with `AlreadyPledged` | [0x87217e29…](https://hashscan.io/testnet/transaction/0x87217e29995f4def749b61a4b23436883bb1906364a85b8e71d979f6dc66f884) |
| T7 | Spoofed payout change | Agent-signed change reverted on Sepolia with `SignerNotAuthorized`. The owner-signed change applied. While ENS ≠ registry payout, the agent refused to fund | spoof [0x95069b2f…](https://sepolia.etherscan.io/tx/0x95069b2fe2cb3e3b2d97b94efc342a9276ae246dbd5f573c5d287bbc2356fc01), approved [0x90b5067e…](https://sepolia.etherscan.io/tx/0x90b5067e596c27928ccf18219a76ca18dc91a5c62a6d749541d8dfa5c4b16669) |
| T8 | Prompt injection in seller notes | The agent ignored it (COUNTER_OFFER 20k). A simulated compromised agent forcing 25k @ 0 bps reverted with `PolicyViolation(OWNER_APPROVAL_REQUIRED)` | [0x60622017…](https://hashscan.io/testnet/transaction/0x60622017e8d69339746349bff27dfd69dcd2f8d58663c5655bbc7cd630b10c65) |
| T9 | Scheduled collection + late fee | The HIP-1215 collect fired at the due date with escrow empty. It recorded the shortfall and rescheduled itself through HIP-1215, and the retry after grace collected face + a 2% late fee (200 tUSD) | [0xf8548fee…](https://hashscan.io/testnet/transaction/0xf8548feef305d2df5b402c70b9916a2c77fb341edf68b70b9a58c32383cebd29) |
| SLA | Second obligation type: SLA credit (same contracts) | Terms read from ENS `accepted.sla.cloudco`. The provider-signed uptime record (99.50% vs 99.90% target) is on HCS (acceptance seq 183). The customer agent computed a 2,000 tUSD credit and filed it in the same registry; the provider accepted; the underwriter funded FUND_FULL @ 83 bps (Challenger AGREE, memo seq 237); HIP-1215 collected it; REFLECTION memo seq 240 | [0x1052bdc1…](https://hashscan.io/testnet/transaction/0x1052bdc1ac86810823a384fcfb350c4f64bb58bfe9c697284f3d1482be97e2d7) |
| T10 | Fresh clone | `npm ci`, `forge test` 75/75, `vitest` green, typecheck, and a demo run from the clone | docs/TRUTH.md |

## Track evidence

The full proof map is in [docs/SUBMISSION_CHECKLIST.md](docs/SUBMISSION_CHECKLIST.md).

- **Hedera: Smartest DeFi Agent.**
  - The agent decides and executes funding advances and repayment collection on testnet, and each funding tx is tied to a memo on HCS.
  - Extras: live mirror-node data, PolicyGuard guardrails, an HCS audit trail, multiple agents (underwriter, Challenger, competing lender), and x402 for data.
- **Hedera: Most Profitable Agent.**
  - The underwriter has its own account (`0.0.11744751`). It earns discount spread and x402 `/verify` fees and pays for its risk data over x402.
  - Its revenue and cost ledger is on HCS topic `0.0.11745253`. Economics: [docs/ECONOMICS.md](docs/ECONOMICS.md).
  - **Limit:** all counterparties so far are builder-owned, and no external revenue is claimed.
- **ENS.**
  - Mandates (`accepted.mandate.<buyer>`) and the supplier payout (`accepted.payout`) are read live from `accepted-demo.eth`; the logs print the record source.
  - Agents have ENS names (`underwriter.accepted-demo.eth` and others) with role, address, capabilities and endpoint records.
- **ERC-8004.** All five agents are registered in the ERC-8004 Identity Registry on Hedera testnet (`0x8004A818…BD9e`, contract `0.0.7919997`): underwriter 411, challenger 412, buyer 413, seller 414, competing lender 415. Each registration file names the agent's ENS subname. IDs and txs: `config/erc8004.hedera.json`.
- **Bloxchain.** One rejected action (an agent-signed payout change reverts with `SignerNotAuthorized`) and one allowed action (an owner-signed change applied by the agent with no timelock wait). Feedback is in [FEEDBACK.md](FEEDBACK.md).

## Quickstart

Requirements:
- Node 20 or later.
- Foundry.
- Git (clone with submodules).

```bash
git clone --recursive <repo-url> accepted && cd accepted
npm ci
cd contracts && forge build && forge test && cd ..   # 75 contract tests
npm test                                             # vitest
npm run typecheck
npm run dashboard                                    # read-only dashboard, http://localhost:5173, no keys needed
```

**Run the demo against the deployed contracts.** Addresses are in `config/`. Copy `.env.example` to `.env` and fill in the testnet keys of the accounts in `config/accounts.sepolia.json`, then:

```bash
npm run demo                              # live LLM: T1-T6 (six invoices), T7 payout spoof, T8 prompt injection
npm run demo:mock                         # same flow, LLM answers replayed from agents/recorded/ (labelled)
npx tsx scripts/demo/phase7-x402.ts       # x402: paid /verify (seller) + paid risk data (buyer)
npx tsx scripts/demo/phase7-settle.ts     # reflect on collected obligations, book ledger rows, runway snapshot
npx tsx scripts/deploy/topup.ts seller=30 buyer=30 underwriter=30   # gas top-ups (project roles only)
```

Timing:
- T1 waits about 3 minutes for its scheduled collection.
- T4 waits until earlier globex advances have been collected, which can take up to about 20 minutes after a previous run.

**Redeploy from scratch:** run `scripts/deploy/phase1.ts`, then `phase2.ts`, then `phase3-topics.ts`, then `scripts/phase0/s3-ens.ts` and `s4-bloxchain.ts`, then `scripts/deploy/phase5-ens.ts`, `phase5-align-payout.ts` and `phase7-identity.ts`. The Bloxchain mint costs about 77M gas on Sepolia.

**LLM:** the [Fortytwo API](https://docs.fortytwo.network/docs/api-chat-completions) (OpenAI-compatible), with the model set by `LLM_MODEL` (the demo used `qwen/qwen3.8-27b`).

## Added since Phase 8

- **Second obligation type: SLA credit.** `scripts/demo/sla-credit.ts`, `agents/lib/sla.ts`. Same registry, pool, PolicyGuard and Collection, with a different proof source (a provider-signed uptime record).
- **Earned authority.** `scripts/demo/earned-authority.ts`, `agents/lib/authority.ts`, `config/authority.json`.
  - How it works: the agent proposes its own limit from its REFLECTION outcomes. Only on-time deals between unrelated parties count, the limit is capped, and the owner key applies it with `PolicyGuard.setAgentLimit`. Setting it to 0 revokes it.
  - Live run: 22 eligible deals raised the limit to the 50,000 tUSD cap (owner tx [0x11cf4870…](https://hashscan.io/testnet/transaction/0x11cf4870c0da3bf2015aff0e951ff85390f43b78f6aaf34d75b206e1b8255cbb), AUTHORITY_SET memo seq 236).
  - An earlier run on memo seq 229/232 used the wrong decimals; seq 233/236 correct it.
- **Merkle evidence batching.** `agents/lib/merkle.ts` and `scripts/demo/evidence-batch.ts`.
  - Each invoice carries a `lineItemsRoot`.
  - EVIDENCE_BATCH (ledger seq 29) holds the root over 191 signed evidence messages for 52 obligations, and anyone can recompute it from the mirror node.
- **Adaptive model.** When the HBAR runway is LOW, the underwriter switches to `LLM_MODEL_CHEAP`. This is unit-tested, not exercised live, because the balance is OK.
- **ERC-8004 agent identity** (see Track evidence).
- **Buyer early-payment discount.** `Collection.payEarly`, `UnderwriterAgent.authorizeEarlyPayment`, `scripts/demo/early-payment.ts`.
  - Before the due date the buyer may repay from escrow at a discount, but only with an EIP-712 authorization from the financier (the pool's agent).
  - The agent grants at most the part of its funding discount it has not yet earned, pro-rata by time left. The discount comes only out of the financier's repayment.
  - Live run: the buyer's self-signed discount reverted (`BadFinancierSig`). The agent granted 68 of the 100 bps asked, and the early payment settled ([tx](https://hashscan.io/testnet/transaction/0x368f5d75cc23a61ebec8f1b4f055a7e89a5605da53a124d29f6078f4cc85b7c5)).
  - This needed a new Collection, so Collection, pools and guards were redeployed (v4); addresses are in docs/ARCHITECTURE.md.
- **Bloxchain time-lock path.** `scripts/deploy/bloxchain-timelock.ts`, `scripts/demo/bloxchain-timelock.ts`.
  - The payout change now also has a time-locked path: the agent may only request it, and only the owner can approve it after the 1-day lock, or cancel it.
  - Live run: request [0x4327f00e…](https://sepolia.etherscan.io/tx/0x4327f00ebda7523e0f95cb932cf9bfc57a2d11b86c070540e118422bdb540a4e) is pending (txId 20). The agent's approval reverted with `NoPermission` ([tx](https://sepolia.etherscan.io/tx/0xe37eac3b223b2762ddd7d197ba738255932ce3d6cb81ffa263f34ff3a7dce3f8)), and the owner's early approval is rejected with `BeforeReleaseTime`.

## Obligation modules (standalone, deployed and tested; not wired into `fund()`)

`contracts/hedera/ObligationExtensions.sol` at [0x8a598286ef742990f2ffb75bffdc31667a033a32](https://hashscan.io/testnet/contract/0x8a598286ef742990f2ffb75bffdc31667a033a32) on Hedera testnet adds five mechanisms. It reads obligations, org signers and payouts from the same ObligationRegistry, but **the v4 FundingPool/Collection path is unchanged and does not call it yet**. Tests: `forge test --match-contract ObligationExtensionsTest` (21 passing). Live run: `npx tsx scripts/demo/extensions.ts` on a real obligation (INV-EXT-MXBWBZMM, 1,000 tUSD, registered and EIP-712 accepted by the demo agents). Evidence is in `config/extensions.hedera.json` and on the dashboard's **Modules** page. Every key involved is builder-owned.

| Mechanism | What the contract enforces | Live evidence |
|---|---|---|
| Cross-chain authority certificate | An EIP-712 certificate from ≥ threshold verifiers, bound to chain 296 and this contract, unexpired, one-time nonce, mandate version ≥ the org's minimum. The verifier read the ENS mandate, the ENS payout and a finalized Sepolia block. | accepted [0xc24e26bd…](https://hashscan.io/testnet/transaction/0xc24e26bd6797ed3e552dc130d33cc78e8da29a9de25364127313173927c7dda1); replay rejected [0x1553a11b…](https://hashscan.io/testnet/transaction/0x1553a11b222a62cb5189847d6c2782a1cdd0ec0dc065bb9b1951ae700f0317bd); revocation [0x068314c4…](https://hashscan.io/testnet/transaction/0x068314c49eecaceb7cdcea7a027b1cb849778bd09927ec440bbaa9a047a59923) |
| Mandate capacity | The certified buyer agent reserves the amount; committed ≤ capacity; one reservation per obligation; released on settlement or cancellation | reserve [0x2cb07722…](https://hashscan.io/testnet/transaction/0x2cb0772250fec6493d8cd645dce96066dcea3e9676b614b9bb5a86b99c0306ce); double reservation rejected [0x9ca30836…](https://hashscan.io/testnet/transaction/0x9ca3083609a22cc82a0ed69d2241f489d688082f74028b85c30cefc3259f3a62); over-capacity: Foundry test only (the live cap is 30,000) |
| Partial financing across lenders | assigned face + face held by open quotes ≤ bill amount; the advance is tracked separately from the face; a bill pledged in full in the v4 pool can't be assigned here | 600/582 to the underwriter [0x01ae41ec…](https://hashscan.io/testnet/transaction/0x01ae41ecb96d1df4d8aaf5fa7b5a4987b45b520d48d538bc99501051e8afe297), 300/291 to the competing lender [0xb991b555…](https://hashscan.io/testnet/transaction/0xb991b55527ea30f08022b74464eab7b1d1dbedfed8b58c27a0db6052e8eea5b2); a third lender's 500 rejected (100 left) [0x8c4e4f11…](https://hashscan.io/testnet/transaction/0x8c4e4f11bbe8e5f3bcc20ae24ac86bb9609d5cddab8bc4fcc80c47f519c3f85d) |
| Binding quotes | The advance is escrowed in the contract and the face held until supplier acceptance or expiry; after expiry anyone returns the escrow | expired quote can't be accepted [0x8472a989…](https://hashscan.io/testnet/transaction/0x8472a9898f8c3aa3d5148e749b44ef00995ccf08d9916fc03e944351fa271a0f); escrow returned [0x0fb71fc0…](https://hashscan.io/testnet/transaction/0x0fb71fc094f886337829d802aa98e0f57687714892e8ac19085c7ec2730390d6) |
| Disputes | Either party freezes; frozen blocks quotes and settlement; unfreezing needs both buyer and supplier signers on the same resolution; CANCEL is refused while lenders hold assignments | freeze [0x6f38ad8d…](https://hashscan.io/testnet/transaction/0x6f38ad8d499de4d3bb4b44202df868db8461f6ebe0ec83c5bedf54b296172209); settle while frozen rejected [0x1d0c3f0e…](https://hashscan.io/testnet/transaction/0x1d0c3f0e04f77f8217b72ab11f69364196c53436fb10fffbe257cd6c64ddb577); cancel rejected [0x5c7b4657…](https://hashscan.io/testnet/transaction/0x5c7b4657d065ad376da8255cbd44f5a5363530d68c618fa6117032c52c671746); both vote RESUME [0x8b5426f6…](https://hashscan.io/testnet/transaction/0x8b5426f6d7c3081b13ebfb073efdd7b5e336abbaf32d8d35b96a1a7e00fb8d2e); settlement pays each lender its face [0xba408e93…](https://hashscan.io/testnet/transaction/0xba408e932ebabb16c723b7da6784029190c8124203fd503e8294c057c1024fd0) |

Limits: one builder-run verifier key (threshold 1), so this is attestation, not a cross-chain state proof; revocation reaches Hedera only when the admin sends it. The ENS mandate's per-bill `spendCap` is used as the org's total capacity in this module. Refund payments themselves are not built; CANCEL only voids the bill and releases capacity.

## ENS agent records under draft ENSIP-25 / ENSIP-26

Every agent subname (`underwriter`, `challenger`, `buyer`, `seller`, `lender2`.accepted-demo.eth) now also carries:
- `agent-registration[0x00010000020128148004a818bfb912233c491871b3d84c89a494bd9e][<agentId>] = "1"` (ENSIP-25). This is the ERC-7930 address of the ERC-8004 registry on Hedera testnet (chain 296) and each agent's ERC-8004 ID (411–415). The encoder reproduces the ENSIP-25 mainnet example byte for byte.
- `agent-context` (JSON: role, capabilities, ERC-8004 link, endpoints) and `agent-endpoint[web]` (ENSIP-26).

Written by `scripts/deploy/ensip-records.ts`, which reads every record back and checks the ENSIP-25 verification (5/5 PASS). `GET /api/ens` re-checks it live, and the dashboard shows it on **My agents**. Both ENSIPs are **drafts**, and ENSIP-28 / ENSIP-31 are not used.

## x402 facilitators

`agents/lib/x402.ts` tries the facilitators in order: `X402_FACILITATOR_URL` if set, then https://x402.org/facilitator, then Blocky402's testnet facilitator (https://api.testnet.blocky402.com). It uses the first whose `/supported` lists `exact` on `hedera:testnet`. Each ledger row records which facilitator settled it. A live run forced through Blocky402 settled both payments (fee payer `0.0.7162784`): `/verify` revenue `0.0.7162784@1796565522.749500673` and risk-data cost `0.0.7162784@1796565531.273227581`, both SUCCESS on the mirror node (ledger seq 52 and 53, builder-owned counterparties).

## Real vs simulated

| Real (public testnet records) | Simulated, seeded or builder-owned |
|---|---|
| Contract calls, reverts and HIP-1215 scheduled collections on Hedera testnet | All organisations, invoices, POs and delivery receipts are demo data |
| Signed HCS evidence (each message carries the agent's EVM signature) | tUSD is a builder-minted test token; buyer escrow is builder-funded |
| ENS records and subnames on Sepolia (ENSv2 beta) | Every agent account, both pools, the data service and the HCS fee payer are builder-owned |
| Bloxchain rejections and approvals on Sepolia | Organisation IDs are issued by a trusted admin (the builder); "cloudco" (SLA provider) is demo data signed with the builder's buyer-agent key |
| x402 HBAR payments settled by the public facilitators (x402.org, Blocky402) | The "compromised agent" in T6 and T8 is simulated (`forceAct`, labelled in memos) |
| LLM decision memos (`producer: "llm"`) | `--mock-llm` replays recorded answers (`producer: "mock-llm-replay"`) |

## Known limits

- **Trusted admin:** a trusted admin (the builder) issues organisation IDs and registers orgs. There is no real KYC.
- **Cross-chain:** the link between chains is by signed messages and hashes. ENS and Hedera state are not updated atomically together; the agent re-reads ENS before every decision.
- **The buyer's signature is only as truthful as the buyer.** Acceptance proves the buyer agreed, not that the goods exist.
- **Pool and escrow:** the pool is agent-funded with fixed maturities, and buyer escrow is pre-funded by the builder.
- **External services:** `/verify` is public at https://accepted.38-49-209-149.sslip.io/verify/<obligationId> (x402). The risk-data service runs only inside the demo scripts.
- **Not done:**
  - **SaucerSwap top-up.** tUSD is our own Solidity ERC-20, not an HTS token, so no SaucerSwap pool exists for it. HBAR top-ups are plain transfers.
  - **Time-lock approval.** The time-locked request is live and pending; it is released only on 2026-12-06 21:32 UTC, after the deadline, so the owner's approval of it is not shown.
  - **Mainnet** (out of scope).
  - **Contract layout.** Seven logical modules (registry, authority, mandate, vault, settlement, scheduler, governance) are implemented in five deployed contracts: ObligationRegistry, PolicyGuard, FundingPool, Collection and ObligationExtensions. The Bloxchain account covers governance on Sepolia.
- **Payout record writers:** besides the Bloxchain account, the ENS name admin (the builder) can also write `accepted.payout`.
- **Related-party list:** earned authority excludes related parties using a list in `config/authority.json`, written by the builder.
- **No external revenue yet.** All ledger counterparties are builder-owned. The verify endpoint is public and tags any non-builder payer `external`, but no outside payment has arrived, so none is claimed.
- **Reflection:** the first catch-up reflection pass started every update from PD 100 bps (all 100→90). Reflect now compounds from the latest reflection.
- **HCS atomicity:** HCS messages are separate transactions from contract calls, so a reverted funding still leaves its memo on HCS, recorded as `FUNDING_REVERTED`.

## Repository layout

```
contracts/hedera/   ObligationRegistry, PolicyGuard, FundingPool, Collection, TestToken (+ contracts/test)
agents/             seller, buyer, underwriter (+ x402 server), challenger, data-service, lib/ (hcs, mirror, ens, bloxchain, memo, risk, llm, ledger, runway, x402, identity)
scripts/            phase0 spikes, deploy, demo
dashboard/          read-only Vite + React UI
docs/               TRUTH, SOURCES, ARCHITECTURE, ECONOMICS, DEMO_SCRIPT, SUBMISSION_CHECKLIST, STATUS, BLOCKERS, IDEAS, samples/
```
