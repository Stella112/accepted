// Shared env loader for Phase 0 spikes. Never logs secret values.
import "dotenv/config";
export function need(name: string): string {
  const v = (process.env[name] ?? "").split("#")[0].trim();
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}
export const HEDERA_RPC = "https://testnet.hashio.io/api"; // verified: eth_chainId 0x128 (296), 2026-12-05
export const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1"; // verified: /accounts lookup returned our account
