// Second obligation type on the same rails (spec 2: "obligation protocol"): an SLA credit.
// Terms live in ENS (text record accepted.sla.<provider>); proof of performance is an uptime record signed by the
// provider (EIP-712); the credit becomes an obligation in the same ObligationRegistry, accepted by the provider's
// EIP-712 acceptance, funded by the same FundingPool and collected by the same HIP-1215 Collection.
import { verifyTypedData, type Hex } from "viem";
import { z } from "zod";
import { ENS_NAME, readText } from "./ens.js";

export const slaKey = (provider: string) => `accepted.sla.${provider}`;

export const SlaTermsSchema = z.object({
  v: z.literal(1),
  provider: z.string(),
  customer: z.string(),
  monthlyFee: z.string().regex(/^\d+$/), // tUSD base units
  targetBps: z.number().int(), // e.g. 9990 = 99.90%
  tiers: z.array(z.object({ belowBps: z.number().int(), creditBps: z.number().int() })), // credit as bps of monthly fee
  providerSigner: z.string().regex(/^0x[0-9a-fA-F]{40}$/),
});
export type SlaTerms = z.infer<typeof SlaTermsSchema>;

export async function readSlaTerms(provider: string, name = ENS_NAME): Promise<{ terms: SlaTerms; source: string }> {
  const raw = await readText(slaKey(provider), name);
  if (!raw) throw new Error(`ENS ${name} has no ${slaKey(provider)} record`);
  return { terms: SlaTermsSchema.parse(JSON.parse(raw)), source: `ens:${name}#${slaKey(provider)}` };
}

export type UptimeRecord = { provider: string; customer: string; period: string; uptimeBps: number };
export const uptimeTypes = {
  UptimeRecord: [
    { name: "provider", type: "string" },
    { name: "customer", type: "string" },
    { name: "period", type: "string" },
    { name: "uptimeBps", type: "uint16" },
  ],
} as const;
export const uptimeDomain = { name: "AcceptedSLA", version: "1", chainId: 296 } as const;

export const verifyUptime = (rec: UptimeRecord, sig: Hex, signer: Hex) =>
  verifyTypedData({ address: signer, domain: uptimeDomain, types: uptimeTypes, primaryType: "UptimeRecord", message: rec, signature: sig });

/** Credit owed: the deepest tier the uptime falls below; 0 if the target was met. */
export function slaCredit(terms: SlaTerms, uptimeBps: number): { credit: bigint; creditBps: number; reason: string } {
  if (uptimeBps >= terms.targetBps) return { credit: 0n, creditBps: 0, reason: `uptime ${uptimeBps} >= target ${terms.targetBps}` };
  const tier = [...terms.tiers].sort((a, b) => a.belowBps - b.belowBps).find((t) => uptimeBps < t.belowBps);
  const creditBps = tier?.creditBps ?? 0;
  return { credit: (BigInt(terms.monthlyFee) * BigInt(creditBps)) / 10_000n, creditBps, reason: `uptime ${uptimeBps} < ${tier?.belowBps} -> ${creditBps} bps of fee` };
}
