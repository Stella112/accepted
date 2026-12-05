// SHOULD 2: register every agent in the ERC-8004 Identity Registry on Hedera testnet.
// Registry: 0x8004A818BFB912233c491871b3d84c89A494BD9e (shared CREATE2 testnet address; on Hedera testnet it is
// contract 0.0.7919997, name() "AgentIdentity", getVersion() "2.0.0"; checked by eth_getCode + calls, see SOURCES.md).
// Each agent registers itself (msg.sender = its own key) with a data: URI registration file (EIP-8004
// registration-v1) that links its ENS name. Idempotent: skips agents whose balanceOf > 0.
// Run: npx tsx scripts/deploy/erc8004-register.ts
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { parseAbi, parseEventLogs, type Hex } from "viem";
import { mined, publicClient, wallet, hashscanTx } from "./common.js";
import { AGENTS, agentName } from "../../agents/lib/identity.js";

export const ERC8004_IDENTITY = "0x8004A818BFB912233c491871b3d84c89A494BD9e" as const;
const abi = parseAbi([
  "function register(string agentURI) returns (uint256 agentId)",
  "function balanceOf(address owner) view returns (uint256)",
  "function tokenURI(uint256 agentId) view returns (string)",
  "event Registered(uint256 indexed agentId, string agentURI, address indexed owner)",
]);
const ENV: Record<string, string> = { underwriter: "AGENT_PK_UNDERWRITER", challenger: "AGENT_PK_CHALLENGER", buyer: "AGENT_PK_BUYER", seller: "AGENT_PK_SELLER", lender2: "AGENT_PK_COMPETING_LENDER" };
const CFG = new URL("../../config/erc8004.hedera.json", import.meta.url);
const prev = existsSync(CFG) ? (JSON.parse(readFileSync(CFG, "utf8")).agents as Record<string, { address: string; agentId?: string; tx?: string }>) : {};
const out: Record<string, { address: string; agentId?: string; tx?: string; evidence?: string }> = { ...prev };
for (const a of AGENTS) {
  const w = wallet(ENV[a.role]);
  if (w.account.address.toLowerCase() !== a.address.toLowerCase()) throw new Error(`${a.role}: key/address mismatch`);
  if ((await publicClient.readContract({ address: ERC8004_IDENTITY, abi, functionName: "balanceOf", args: [w.account.address] })) > 0n) {
    // keep what an earlier run recorded
    console.log(`${a.role}: already registered (agentId ${out[a.role]?.agentId ?? "?"})`); continue;
  }
  const file = {
    type: "https://eips.ethereum.org/EIPS/eip-8004#registration-v1",
    name: agentName(a.role),
    description: `${a.description}. DEMO: builder-owned agent.`,
    image: "",
    services: [{ name: "ENS", endpoint: agentName(a.role) }, { name: "web", endpoint: a.endpoint }],
    x402Support: a.role === "underwriter",
    active: true,
    registrations: [] as { agentId: number; agentRegistry: string }[], // agentId unknown before registration
    supportedTrust: [],
  };
  const uri = `data:application/json;base64,${Buffer.from(JSON.stringify(file)).toString("base64")}`;
  const tx = await w.writeContract({ address: ERC8004_IDENTITY, abi, functionName: "register", args: [uri], gas: 1_500_000n });
  const rc = await mined(tx, `${a.role} ERC-8004 register`);
  const ev = parseEventLogs({ abi, logs: rc.logs, eventName: "Registered" })[0];
  out[a.role] = { address: a.address, agentId: ev?.args.agentId.toString(), tx: hashscanTx(tx as Hex) };
  console.log(`${a.role}: agentId ${out[a.role].agentId} ${out[a.role].tx}`);
}
writeFileSync(CFG, JSON.stringify({ registry: ERC8004_IDENTITY, chainId: 296, agentRegistry: `eip155:296:${ERC8004_IDENTITY}`, agents: out }, null, 2) + "\n");
