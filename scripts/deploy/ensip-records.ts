// ENSIP-25 + ENSIP-26 text records (both DRAFT standards; key names from docs.ens.domains/ensip/25 and /26, read
// 2026-12-06, docs/SOURCES.md) on the agent subnames of accepted-demo.eth (Sepolia ENSv2), next to the existing
// accepted.* records (scripts/deploy/phase7-identity.ts):
//   agent-registration[<ERC-7930 of the Hedera-testnet ERC-8004 registry>][<agentId>] = "1"   (ENSIP-25)
//   agent-context = short JSON describing the agent, pointing at the two keys below           (ENSIP-26)
//   agent-endpoint[web] = the public Accepted site                                            (ENSIP-26)
// Also corrects the underwriter's accepted.endpoint to the public x402 /verify URL (was localhost).
// Then resolves every record back and checks ENSIP-25 verification (non-empty value) for each agent.
// Run: npx tsx scripts/deploy/ensip-records.ts
import { readFileSync } from "node:fs";
import { createPublicClient, createWalletClient, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { addEnsContracts } from "@ensdomains/ensjs";
import { setRecords } from "@ensdomains/ensjs/wallet/v2";
import { need, sepoliaTransport } from "../phase0/env.js";
import { AGENTS, agentName, ensip25Key, PUBLIC_SITE } from "../../agents/lib/identity.js";
import erc8004 from "../../config/erc8004.hedera.json" with { type: "json" };

const ens = JSON.parse(readFileSync(new URL("../../config/ens.sepolia.json", import.meta.url), "utf8")) as Record<string, string>;
const chain = addEnsContracts(sepolia);
const transport = sepoliaTransport();
const pub = createPublicClient({ chain, transport });
const w = createWalletClient({ chain, transport, account: privateKeyToAccount(need("DEPLOYER_PK") as Hex) });
const ids = erc8004.agents as Record<string, { agentId: string }>;

const results: string[] = [];
for (const a of AGENTS) {
  const agentId = ids[a.role]?.agentId;
  if (!agentId) throw new Error(`no ERC-8004 agentId for ${a.role}`);
  const regKey = ensip25Key(erc8004.registry, erc8004.chainId, agentId);
  const endpoint = a.role === "underwriter" ? `${PUBLIC_SITE}/verify/` : PUBLIC_SITE;
  const context = JSON.stringify({
    name: agentName(a.role), role: a.role, description: a.description, capabilities: a.capabilities,
    erc8004: { registry: erc8004.agentRegistry, agentId, ensip25Key: regKey },
    endpoints: { web: PUBLIC_SITE, ...(a.role === "underwriter" ? { x402Verify: `${PUBLIC_SITE}/verify/{obligationId}` } : {}) },
    operator: "builder-owned demo agent (testnet)",
  });
  const texts = [
    { key: regKey, value: "1" },
    { key: "agent-context", value: context },
    { key: "agent-endpoint[web]", value: endpoint },
    ...(a.role === "underwriter" ? [{ key: "accepted.endpoint", value: `${PUBLIC_SITE}/verify/{obligationId} (x402, 0.1 HBAR, Hedera testnet)` }] : []),
  ];
  const h = await setRecords(w, { name: agentName(a.role), resolverAddress: ens.resolver as Address, texts });
  const r = await pub.waitForTransactionReceipt({ hash: h });
  if (r.status !== "success") throw new Error(`setRecords ${agentName(a.role)} reverted ${h}`);
  // read back through normal ENS resolution
  const back = await pub.getEnsText({ name: normalize(agentName(a.role)), key: regKey });
  const ctx = await pub.getEnsText({ name: normalize(agentName(a.role)), key: "agent-context" });
  const ok = !!back && !!ctx;
  results.push(`${ok ? "PASS" : "FAIL"} ${agentName(a.role)} ENSIP-25 ${regKey}=${back} | agent-context ${ctx ? "set" : "missing"} | tx https://sepolia.etherscan.io/tx/${h}`);
  console.log(results.at(-1));
}
if (results.some((r) => r.startsWith("FAIL"))) process.exit(1);
