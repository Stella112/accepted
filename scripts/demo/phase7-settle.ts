// Settle-and-learn pass for the underwriter (run after collections fire):
//  - REFLECT: for each obligation the underwriter funded and that is now collected (or past due),
//    publish REFLECTION (predicted vs actual loss, PD update) to HCS - the agent loop's "reflect" step.
//  - BOOK: ledger REVENUE rows for the discount spread and late fees earned, and a RUNWAY row
//    (underwriter HBAR balance vs minimum; status OK / LOW -> adaptive pricing / SHUTDOWN).
// Idempotent: skips obligations already reflected / booked. Run: npx tsx scripts/demo/phase7-settle.ts
import type { Hex } from "viem";
import { readConfig } from "../deploy/common.js";
import { UnderwriterAgent } from "../../agents/underwriter/index.js";
import { readTopic } from "../../agents/lib/mirror.js";
import { readTopics, closeHcs } from "../../agents/lib/hcs.js";
import { recordLedger } from "../../agents/lib/ledger.js";
import { runwayStatus } from "../../agents/lib/runway.js";
import { accountIdOf } from "../../agents/lib/x402.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const cfg = readConfig();
const U = cfg.phase2!.pools.underwriter;
const uw = new UnderwriterAgent({ pool: U.pool, guard: U.guard, agent: U.agent, agentEnv: U.agentEnv });
const t = readTopics();
const [funding, memos, ledger] = await Promise.all([readTopic(t.funding), readTopic(t.memo), readTopic(t.ledger)]);
const reflected = new Set(memos.filter((m) => m.envelope?.type === "REFLECTION").map((m) => String(m.envelope!.body.obligationId)));
const booked = new Set(ledger.filter((m) => m.envelope?.body.source === "discount-spread").map((m) => String((m.envelope!.body.ref as { obligationId?: string } | undefined)?.obligationId)));
const ours = funding.filter((m) => m.signatureValid && m.envelope?.type === "FUNDED" && String(m.envelope.body.pool).toLowerCase() === U.pool.toLowerCase());
console.log(`underwriter FUNDED obligations on HCS: ${ours.length}`);
for (const f of ours) {
  const b = f.envelope!.body as { obligationId: Hex; advance: string; discountBps: number; fundTx: string };
  if (!reflected.has(b.obligationId)) {
    try {
      const r = await uw.reflect(b.obligationId);
      const rb = r.envelope.body as { outcome: string; pdBeforeBps: number; pdAfterBps: number; lateFee: string };
      console.log(`REFLECTION ${b.obligationId.slice(0, 10)} ${rb.outcome} pd ${rb.pdBeforeBps}->${rb.pdAfterBps} ${r.mirrorUrl}`);
      reflected.add(b.obligationId);
      if (!booked.has(b.obligationId) && rb.outcome.startsWith("PAID")) {
        const spread = (BigInt(b.advance) * BigInt(b.discountBps)) / 10_000n;
        const p = await recordLedger(uw.w.account, { kind: "REVENUE", source: "discount-spread", amount: spread.toString(), asset: "tUSD(6dp)", counterparty: "acme/globex buyer escrow via Collection", counterpartyTag: "builder-owned", tx: b.fundTx, ref: { obligationId: b.obligationId, advance: b.advance, discountBps: b.discountBps } });
        console.log(`  LEDGER discount-spread ${spread} ${p.mirrorUrl}`);
        if (BigInt(rb.lateFee) > 0n) {
          const q = await recordLedger(uw.w.account, { kind: "REVENUE", source: "late-fee", amount: rb.lateFee, asset: "tUSD(6dp)", counterparty: "buyer escrow via Collection", counterpartyTag: "builder-owned", ref: { obligationId: b.obligationId } });
          console.log(`  LEDGER late-fee ${rb.lateFee} ${q.mirrorUrl}`);
        }
      }
    } catch (e) {
      console.log(`skip ${b.obligationId.slice(0, 10)}: ${(e as Error).message.split("\n")[0]}`);
    }
  }
}
const rw = await runwayStatus(await accountIdOf(accounts.underwriter));
const p = await recordLedger(uw.w.account, { kind: "COST", source: "runway-snapshot", amount: "0", asset: "HBAR(tinybar)", counterparty: "self", counterpartyTag: "builder-owned", ref: rw as unknown as Record<string, unknown> });
console.log(`RUNWAY ${JSON.stringify(rw)} ${p.mirrorUrl}`);
closeHcs();
