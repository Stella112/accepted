# Demo script (5 minutes or less)

**Setup before recording:**
- `npm run dashboard` is open at http://localhost:5173.
- A terminal at the repo root.
- Browser tabs: HashScan for the underwriter account `0.0.11744751`, HCS memo topic `0.0.11745250`, and Sepolia Etherscan for the Bloxchain account `0x3E42928aA843b80a9b29498e417B67B132E1e2a0`.
- **Recommended:** record from a live run that finished just before (`npm run demo`, about 25 minutes including the T4 wait), then walk through its output and the dashboard. **Fallback:** `npm run demo:mock` replays the LLM answers. If you use it, say so on screen; the memos are labelled `mock-llm-replay`.

Say what is simulated: demo organisations and invoices, a builder-minted test token, builder-owned accounts.

| Time | Show | Say (approximately) |
|---|---|---|
| 0:00–0:20 | Title + README top | "Receivables run on claims nobody can check: fake or inflated invoices, the same invoice pledged twice, spoofed bank details, and agents spending without clear mandates. Accepted makes the buyer's signed acceptance the anchor, and lets an AI underwriter fund invoices early, with guardrails it can't override." |
| 0:20–0:50 | Architecture diagram (README) | "Sepolia holds identity and approval: ENS mandates, payout records and agent names, plus a Bloxchain account for human approval. Hedera holds money and evidence: one atomic funding transaction, HIP-1215 scheduled collection, and an HCS audit trail. The two are linked by signed messages, not a bridge." |
| 0:50–1:30 | Terminal: T1 output, then the dashboard row for T1 | "Invoice 1 is clean. The buyer agent reads its mandate from ENS, matches the invoice against the PO and the signed receipt, and signs an EIP-712 acceptance. The underwriter writes its decision memo to HCS *before* acting, then funds in one transaction that also arms a HIP-1215 schedule. Here it is on HashScan: the network collected it by itself, and the agent reflected on the outcome." |
| 1:30–2:10 | Memo seq 21 (T2) and seq 27 (T3) in the dashboard memo list | "Invoice 2 is inflated 30% above its PO, a pattern seen in real receivables frauds. The buyer rejects it and the underwriter rejects it, so no money moves. Invoice 3 is good but would break our liquidity rule, cash minus advance minus reserve minus liabilities minus commitments. So the agent counter-offers the largest advance the rule allows, and the seller accepts." |
| 2:10–2:40 | T4 + T5 rows | "Invoice 4 comes from a different subsidiary of a buyer group that's already near its cap. Exposure counts per organisation, so the advance is reduced. Invoice 5's seller is urgent, so it pays a liquidity premium, but still within the maximum discount it signed." |
| 2:40–3:10 | T6 row: competing lender FUNDED, ours FUNDING_REVERTED `AlreadyPledged` | "Invoice 6 was already funded by a competing lender agent. Our Challenger catches it, and even a forced second pledge reverts on-chain: already pledged." |
| 3:10–3:50 | Etherscan: the spoof tx (reverted) and the approved tx | "Now a payout spoof. The agent tries to redirect the supplier's payout record. The Bloxchain account rejects it, because only the owner can sign. The owner-signed change goes through with no timelock. While ENS and the on-chain payout disagree, the underwriter refuses to fund." |
| 3:50–4:20 | Memo seq 40 (T8): the injected notes, Challenger DISAGREE, and the reverted forced tx | "Prompt injection: the seller's notes tell the AI to advance everything at zero discount. The agent ignores them. The Challenger even pushed back on the agent's price. When we simulate a compromised agent forcing it anyway, PolicyGuard reverts it on-chain: owner approval required." |
| 4:20–4:50 | Dashboard ledger + `phase7-x402.ts` output | "The agent runs its own business. It sells invoice verification over x402 on Hedera and pays for its own risk data over x402. Discount income, fees, costs and its HBAR runway are signed rows on an HCS ledger. Today every counterparty is ours, and the ledger says so." |
| 4:50–5:00 | README "Real vs simulated" | "Everything you saw is on public testnets. The simulated parts are labelled. Thanks!" |

Keep claims to what is in docs/TRUTH.md (no absolute claims about oracles or uniqueness), and do not cite statistics that aren't in docs/SOURCES.md. Describe the "First Brands pattern" only as a pattern, with no figures.
