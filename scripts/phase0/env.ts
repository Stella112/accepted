// Shared env loader for Phase 0 spikes. Never logs secret values.
import "dotenv/config";
export function need(name: string): string {
  const v = (process.env[name] ?? "").split("#")[0].trim();
  if (!v) throw new Error(`Missing env ${name}`);
  return v;
}
export const HEDERA_RPC = "https://testnet.hashio.io/api"; // verified: eth_chainId 0x128 (296), 2026-12-05
export const MIRROR = "https://testnet.mirrornode.hedera.com/api/v1"; // verified: /accounts lookup returned our account
import { fallback, http } from "viem";
/** Sepolia transport: PublicNode first, Tenderly public gateway second (PublicNode intermittently returns a Cloudflare 403). */
export const sepoliaTransport = () =>
  fallback([need("SEPOLIA_RPC_URL"), process.env.SEPOLIA_RPC_URL_FALLBACK].filter((u): u is string => !!u).map((u) => http(u, { retryCount: 3, retryDelay: 1500, timeout: 45_000 })));
