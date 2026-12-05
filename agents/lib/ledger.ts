// Revenue-and-cost ledger of the underwriter agent, written to the HCS ledger topic as signed envelopes.
// Every row names its counterparty and tags it "external" or "builder-owned". In this demo EVERY counterparty
// is builder-owned (listed in README); no external revenue is claimed.
import type { LocalAccount } from "viem";
import { signAndPublish, type Published } from "./hcs.js";

export type LedgerRow = {
  kind: "REVENUE" | "COST";
  source: string; // e.g. "x402:verify", "x402:risk-data", "discount-spread", "late-fee", "hcs-fees"
  amount: string; // base units of `asset`
  asset: "HBAR(tinybar)" | "tUSD(6dp)";
  counterparty: string; // Hedera account ID or contract
  counterpartyTag: "external" | "builder-owned";
  tx?: string; // Hedera transaction ID or EVM hash
  ref?: Record<string, unknown>;
};

export const BUILDER_OWNED_NOTE = "every account in config/accounts.sepolia.json, the HEDERA_OPERATOR_ID account, and both pools are builder-owned";

export async function recordLedger(account: LocalAccount, row: LedgerRow): Promise<Published> {
  return signAndPublish(account, "underwriter", "ledger", `LEDGER_${row.kind}`, row as unknown as Record<string, unknown>);
}
