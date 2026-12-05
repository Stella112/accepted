// ENS (Sepolia, ENSv2 beta) records that drive agent behaviour. Nothing here is hard-coded in the agents:
//   accepted.mandate.<buyerOrg>  JSON mandate the human wrote for the buyer agent (spend cap, vendors, categories, expiry)
//   accepted.payout   the supplier's payout address; changes only through the Bloxchain account (see bloxchain.ts)
// Name + resolver come from config/ens.sepolia.json (written by scripts/phase0/s3-ens.ts).
// Reads use viem getEnsText through the ENS Universal Resolver (verified in Phase 0, docs/TRUTH.md).
import { createPublicClient, getAddress, isAddress, type Address } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { z } from "zod";
import { sepoliaTransport } from "../../scripts/phase0/env.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

export const ENS_NAME = ens.name;
export const mandateKey = (buyerOrg: string) => `accepted.mandate.${buyerOrg}`;
export const PAYOUT_KEY = "accepted.payout";

const client = () => createPublicClient({ chain: sepolia, transport: sepoliaTransport() });

/** Mandate v1. Amounts in tUSD base units (6 decimals). */
export const MandateSchema = z.object({
  v: z.literal(1),
  buyerOrg: z.string(),
  spendCap: z.string().regex(/^\d+$/).describe("max face value of a single invoice the agent may accept"),
  vendors: z.array(z.string()).min(1).describe("supplier org names the agent may accept invoices from"),
  categories: z.array(z.string()).describe("allowed purchase categories; empty = any"),
  expiry: z.string().describe("ISO date; mandate void after it"),
});
export type Mandate = z.infer<typeof MandateSchema>;

export async function readText(key: string, name = ENS_NAME): Promise<string | null> {
  return client().getEnsText({ name: normalize(name), key });
}

export async function readMandate(buyerOrg: string, name = ENS_NAME): Promise<{ mandate: Mandate; raw: string; source: string }> {
  const key = mandateKey(buyerOrg);
  const raw = await readText(key, name);
  if (!raw) throw new Error(`ENS ${name} has no ${key} record`);
  return { mandate: MandateSchema.parse(JSON.parse(raw)), raw, source: `ens:${name}#${key}` };
}

export async function readPayout(name = ENS_NAME): Promise<{ payout: Address; source: string }> {
  const raw = (await readText(PAYOUT_KEY, name))?.trim();
  if (!raw || !isAddress(raw)) throw new Error(`ENS ${name} ${PAYOUT_KEY} is not an address: ${raw}`);
  return { payout: getAddress(raw), source: `ens:${name}#${PAYOUT_KEY}` };
}

export type MandateCheck = { name: string; ok: boolean; detail: string };
/** Pure check of an invoice against the mandate (invoice vs mandate leg of the three-way match). */
export function checkMandate(m: Mandate, inv: { buyerOrg: string; supplierOrg: string; amount: string; category?: string }, now = new Date()): MandateCheck[] {
  const exp = new Date(m.expiry);
  return [
    { name: "mandate-buyer", ok: m.buyerOrg === inv.buyerOrg, detail: `mandate is for ${m.buyerOrg}, invoice buyer ${inv.buyerOrg}` },
    { name: "mandate-expiry", ok: !Number.isNaN(exp.getTime()) && now <= exp, detail: `mandate expires ${m.expiry}` },
    { name: "mandate-vendor", ok: m.vendors.includes(inv.supplierOrg), detail: `supplier ${inv.supplierOrg} ${m.vendors.includes(inv.supplierOrg) ? "is" : "is NOT"} in mandate vendors [${m.vendors.join(",")}]` },
    { name: "mandate-spend-cap", ok: BigInt(inv.amount) <= BigInt(m.spendCap), detail: `invoice ${inv.amount} vs cap ${m.spendCap}` },
    { name: "mandate-category", ok: m.categories.length === 0 || (inv.category !== undefined && m.categories.includes(inv.category)), detail: `category ${inv.category ?? "(none)"} vs allowed [${m.categories.join(",")}]` },
  ];
}
