// HBAR runway monitor for the underwriter. Gas/HCS spend is measured from the agent's balance; thresholds:
//   balance >= LOW  -> OK (normal pricing)
//   SHUTDOWN <= balance < LOW -> LOW: adaptive pricing (operating cost in quotes x RUNWAY_PRICE_MULT)
//   balance < SHUTDOWN -> SHUTDOWN: the agent stops funding and only publishes NOT_FUNDED (graceful shutdown)
import { MIRROR } from "../../scripts/phase0/env.js";

export const RUNWAY_LOW_HBAR = 20;
export const RUNWAY_SHUTDOWN_HBAR = 5;
export const RUNWAY_PRICE_MULT = 3;
export const EST_HBAR_PER_DECISION = 1.5; // fund() with nested HIP-1215 schedule + HCS messages, measured order of magnitude on testnet

export type Runway = { accountId: string; balanceHbar: number; status: "OK" | "LOW" | "SHUTDOWN"; decisionsLeft: number; operatingCostMultiplier: number };

export async function runwayStatus(accountId: string): Promise<Runway> {
  const r = await fetch(`${MIRROR}/balances?account.id=${accountId}`);
  const j = (await r.json()) as { balances: { balance: number }[] };
  const balanceHbar = (j.balances[0]?.balance ?? 0) / 1e8;
  const status = balanceHbar < RUNWAY_SHUTDOWN_HBAR ? "SHUTDOWN" : balanceHbar < RUNWAY_LOW_HBAR ? "LOW" : "OK";
  return { accountId, balanceHbar, status, decisionsLeft: Math.floor(Math.max(0, balanceHbar - RUNWAY_SHUTDOWN_HBAR) / EST_HBAR_PER_DECISION), operatingCostMultiplier: status === "LOW" ? RUNWAY_PRICE_MULT : 1 };
}

// Adaptive model choice: when runway is LOW the agent switches to a cheaper model (LLM_MODEL_CHEAP, if set).
// Returns undefined to keep the default LLM_MODEL.
export function modelForRunway(status: Runway["status"], cheap = (process.env.LLM_MODEL_CHEAP ?? "").split("#")[0].trim()): string | undefined {
  return status === "LOW" && cheap ? cheap : undefined;
}
