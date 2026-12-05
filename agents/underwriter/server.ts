// The underwriter's paid service: GET /verify/{obligationId}, gated by x402 (HBAR to the underwriter's own
// Hedera account). Answers from chain state and signed HCS evidence: verification level, buyer acceptance,
// duplicate-pledge status, and the HCS sequence numbers that prove each fact.
import type { Hex } from "viem";
import { artifact, publicClient, readConfig } from "../../scripts/deploy/common.js";
import { readTopic } from "../lib/mirror.js";
import { readTopics } from "../lib/hcs.js";
import type { PaidRoute } from "../lib/x402.js";

const LEVELS = ["None", "Submitted", "Authenticated", "Accepted", "Verified", "Financeable", "Secured", "Settled"];

export function verifyRoute(payTo: string, tinybars: bigint): PaidRoute {
  const cfg = readConfig();
  const abi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;
  return {
    pattern: "GET /verify/*",
    payTo,
    tinybars,
    description: "Accepted: verification level, buyer acceptance, duplicate-pledge status and HCS proofs for an obligation",
    handler: async (path) => {
      const id = path.split("/").pop() as Hex;
      if (!/^0x[0-9a-fA-F]{64}$/.test(id)) return { status: 400, body: { error: "obligationId must be bytes32 hex" } };
      const o = (await publicClient.readContract({ address: cfg.registry, abi, functionName: "getObligation", args: [id] })) as { level: number; lender: Hex; amount: bigint; dueDate: bigint; version: number };
      const t = readTopics();
      const [inv, acc, memo, fund] = await Promise.all([readTopic(t.invoice), readTopic(t.acceptance), readTopic(t.memo), readTopic(t.funding)]);
      const seqs = (list: typeof inv, types: string[]) => list.filter((m) => m.signatureValid && m.envelope && types.includes(m.envelope.type) && (m.envelope.body.obligationId === id || (m.envelope.body.memo as { obligationId?: string } | undefined)?.obligationId === id)).map((m) => ({ seq: m.seq, type: m.envelope!.type }));
      const review = seqs(acc, ["INVOICE_ACCEPTED", "INVOICE_REJECTED"]).at(-1);
      return {
        status: 200,
        body: {
          obligationId: id,
          exists: o.level !== 0,
          verificationLevel: LEVELS[o.level],
          amount: o.amount.toString(),
          dueDate: Number(o.dueDate),
          termsVersion: o.version,
          buyerAcceptance: review ? review.type : "NONE",
          pledged: o.lender !== "0x0000000000000000000000000000000000000000",
          pledgedTo: o.lender,
          hcs: { topics: t, invoice: seqs(inv, ["INVOICE_ISSUED"]), acceptance: seqs(acc, ["INVOICE_ACCEPTED", "INVOICE_REJECTED"]), memos: seqs(memo, ["DECISION_MEMO"]), funding: seqs(fund, ["FUNDED", "FUNDING_REVERTED", "NOT_FUNDED"]) },
          servedBy: "underwriter.accepted-demo.eth",
        },
      };
    },
  };
}
