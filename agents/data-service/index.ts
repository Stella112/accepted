// Builder-owned "buyer risk data" service, paid per call over x402 (HBAR). It runs on a DIFFERENT Hedera
// account (the builder operator) from the underwriter, so the underwriter genuinely pays for one of its inputs.
// Data served: the buyer's settlement history as recorded on HCS (REFLECTION messages) plus on-time counts.
import { readTopic } from "../lib/mirror.js";
import { readTopics } from "../lib/hcs.js";
import type { PaidRoute } from "../lib/x402.js";

export function riskDataRoute(payTo: string, tinybars: bigint): PaidRoute {
  return {
    pattern: "GET /risk/*",
    payTo,
    tinybars,
    description: "Buyer settlement history and PD estimate from HCS (builder-owned data service)",
    handler: async (path) => {
      const buyerOrg = decodeURIComponent(path.split("/").pop() ?? "");
      const msgs = await readTopic(readTopics().memo);
      const refl = msgs.filter((m) => m.signatureValid && m.envelope?.type === "REFLECTION" && m.envelope.body.buyerOrg === buyerOrg).map((m) => ({ seq: m.seq, ...m.envelope!.body }) as { seq: number; outcome?: string; pdAfterBps?: number });
      return { status: 200, body: { buyerOrg, reflections: refl.length, onTime: refl.filter((r) => r.outcome === "PAID_ON_TIME").length, latestPdBps: refl.at(-1)?.pdAfterBps ?? null, source: `hcs ${readTopics().memo} REFLECTION`, servedBy: "builder-owned data service" } };
    },
  };
}
