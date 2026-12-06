// Phase 7 x402 demo (Hedera testnet, HBAR, public facilitator https://x402.org/facilitator):
//  SELLER: the underwriter serves GET /verify/{id} for 0.1 HBAR; the competing lender (builder-run) pays it.
//  BUYER:  the underwriter pays 0.05 HBAR for buyer risk data to a separate builder-owned data service.
// Both settlements are recorded as signed LEDGER rows on HCS with counterparty tags (all builder-owned).
// Run: npx tsx scripts/demo/phase7-x402.ts [obligationId]
import type { Hex } from "viem";
import { need } from "../phase0/env.js";
import { wallet } from "../deploy/common.js";
import { accountIdOf, payingFetch, startPaidServer, type Settlement } from "../../agents/lib/x402.js";
import { verifyRoute } from "../../agents/underwriter/server.js";
import { riskDataRoute } from "../../agents/data-service/index.js";
import { recordLedger } from "../../agents/lib/ledger.js";
import { readTopic } from "../../agents/lib/mirror.js";
import { readTopics, closeHcs } from "../../agents/lib/hcs.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };


const uwWallet = wallet("AGENT_PK_UNDERWRITER");
const underwriterId = await accountIdOf(accounts.underwriter);
const lenderId = await accountIdOf(accounts.competingLender);
const dataServiceId = need("HEDERA_OPERATOR_ID");
console.log(`underwriter ${underwriterId} | competing lender ${lenderId} | data service (operator) ${dataServiceId}`);

// pick an obligation: arg or the latest FUNDED one on HCS
let id = process.argv[2] as Hex | undefined;
if (!id) id = (await readTopic(readTopics().funding)).filter((m) => m.envelope?.type === "FUNDED").at(-1)!.envelope!.body.obligationId as Hex;

const ledgerRows: string[] = [];
const verifySrv = await startPaidServer(8402, [verifyRoute(underwriterId, 10_000_000n)], async (s: Settlement) => {
  const p = await recordLedger(uwWallet.account, { kind: "REVENUE", source: "x402:verify", amount: s.amountTinybars, asset: "HBAR(tinybar)", counterparty: s.payer ?? lenderId, counterpartyTag: "builder-owned", tx: s.transaction, ref: { path: s.path, facilitator: s.facilitator } });
  ledgerRows.push(p.mirrorUrl);
});
const dataSrv = await startPaidServer(8403, [riskDataRoute(dataServiceId, 5_000_000n)], () => {});
try {
  // 1) unpaid request -> 402
  const unpaid = await fetch(`http://localhost:8402/verify/${id}`);
  console.log(`unpaid GET /verify -> HTTP ${unpaid.status} (payment-required header present: ${[...unpaid.headers.keys()].some((k) => k.toLowerCase().includes("payment"))})`);
  // 2) competing lender pays for verification
  const lenderFetch = payingFetch(lenderId, need("AGENT_PK_COMPETING_LENDER"));
  const v = await lenderFetch(`http://localhost:8402/verify/${id}`);
  console.log(`competing lender paid /verify -> HTTP ${v.status}; settlement ${JSON.stringify(v.settlement)}`);
  console.log("verify body:", JSON.stringify(v.body).slice(0, 400));
  // 3) underwriter pays for buyer risk data (one of its own inputs)
  const uwFetch = payingFetch(underwriterId, need("AGENT_PK_UNDERWRITER"));
  const d = await uwFetch(`http://localhost:8403/risk/acme-buyer`);
  console.log(`underwriter paid /risk -> HTTP ${d.status}; settlement ${JSON.stringify(d.settlement)}`);
  console.log("risk body:", JSON.stringify(d.body));
  if (d.settlement?.success) {
    const p = await recordLedger(uwWallet.account, { kind: "COST", source: "x402:risk-data", amount: "5000000", asset: "HBAR(tinybar)", counterparty: dataServiceId, counterpartyTag: "builder-owned", tx: d.settlement.transaction, ref: { path: "/risk/acme-buyer" } });
    ledgerRows.push(p.mirrorUrl);
  }
  console.log("ledger rows:", ledgerRows);
  console.log(v.status === 200 && v.settlement?.success && d.status === 200 && d.settlement?.success ? "PASS x402 seller + buyer" : "FAIL x402");
} finally {
  verifySrv.close();
  dataSrv.close();
  closeHcs();
}
