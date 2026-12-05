// Shared Hedera-testnet helpers for deploy and demo scripts. Never logs secret values.
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createPublicClient, createWalletClient, defineChain, http, type Abi, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { need, HEDERA_RPC } from "../phase0/env.js";

const ROOT = new URL("../../", import.meta.url);

/** Hedera testnet EVM. Chain ID 296 verified via eth_chainId in Phase 0 (TRUTH.md). */
export const hederaTestnet = defineChain({
  id: 296,
  name: "Hedera Testnet",
  nativeCurrency: { name: "HBAR", symbol: "HBAR", decimals: 18 },
  rpcUrls: { default: { http: [HEDERA_RPC] } },
  blockExplorers: { default: { name: "HashScan", url: "https://hashscan.io/testnet" } },
});

export const publicClient = createPublicClient({ chain: hederaTestnet, transport: http(HEDERA_RPC, { retryCount: 3 }) });

export function pk(name: string): Hex {
  const v = need(name);
  return (v.startsWith("0x") ? v : `0x${v}`) as Hex;
}

export function wallet(envName: string) {
  const account = privateKeyToAccount(pk(envName));
  return createWalletClient({ account, chain: hederaTestnet, transport: http(HEDERA_RPC, { retryCount: 3 }) });
}

export function artifact(file: string, name: string): { abi: Abi; bytecode: Hex } {
  const j = JSON.parse(readFileSync(new URL(`contracts/out/${file}/${name}.json`, ROOT), "utf8")) as {
    abi: Abi;
    bytecode: { object: Hex };
  };
  return { abi: j.abi, bytecode: j.bytecode.object };
}

export const CONFIG_PATH = new URL("config/hedera.json", ROOT);

export type HederaConfig = {
  chainId: 296;
  registry: Hex;
  token: Hex;
  admin: Hex;
  orgs: Record<string, { orgId: Hex; signer: Hex; payout: Hex }>;
  deployTxs: Record<string, Hex>;
  deployedAt: string;
  phase2?: {
    collection: Hex;
    graceSecs: number;
    lateFeeBps: number;
    retryDelaySecs: number;
    pools: Record<string, { pool: Hex; guard: Hex; agent: Hex; agentEnv: string }>;
    deployTxs: Record<string, Hex>;
    deployedAt: string;
  };
};

export function readConfig(): HederaConfig {
  if (!existsSync(CONFIG_PATH)) throw new Error("config/hedera.json missing: run scripts/deploy/phase1.ts first");
  return JSON.parse(readFileSync(CONFIG_PATH, "utf8")) as HederaConfig;
}

export function writeConfig(c: HederaConfig): void {
  writeFileSync(CONFIG_PATH, JSON.stringify(c, null, 2) + "\n");
}

export const hashscanTx = (h: string) => `https://hashscan.io/testnet/transaction/${h}`;
export const hashscanContract = (a: string) => `https://hashscan.io/testnet/contract/${a}`;

/** Wait for a receipt and throw if it reverted (relay receipts can lag a few seconds). */
export async function mined(hash: Hex, label: string) {
  const r = await publicClient.waitForTransactionReceipt({ hash, timeout: 90_000 });
  if (r.status !== "success") throw new Error(`${label} reverted: ${hash}`);
  console.log(`${label}: ${hashscanTx(hash)} (gas ${r.gasUsed})`);
  return r;
}
