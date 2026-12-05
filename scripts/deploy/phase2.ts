// Phase 2 deploy: Collection (HIP-1215 callee) + one PolicyGuard/FundingPool per lender
// (underwriter, competing lender). Wires registry allow-lists, owner sets guard params,
// builder mints test tokens (BUILDER-OWNED demo liquidity). Extends config/hedera.json.
// Run: npx tsx scripts/deploy/phase2.ts   (after `forge build` in contracts/)
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hashgraph/sdk";
import { parseEther, type Hex } from "viem";
import { need } from "../phase0/env.js";
import { artifact, mined, readConfig, wallet, writeConfig, hashscanContract } from "./common.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const cfg = readConfig();
const admin = wallet("HEDERA_OPERATOR_KEY");
const owner = wallet("OWNER_PK");
const GRACE = 60, LATE_BPS = 200, RETRY = 120;
const T = 10n ** 6n; // tUSD decimals
const lenders = {
  underwriter: { agent: accounts.underwriter as Hex, agentEnv: "AGENT_PK_UNDERWRITER" },
  "competing-lender": { agent: accounts.competingLender as Hex, agentEnv: "AGENT_PK_COMPETING_LENDER" },
};

// 1) gas HBAR for owner + both lender agents
const client = Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY")));
const ftx = await new TransferTransaction()
  .addHbarTransfer(need("HEDERA_OPERATOR_ID"), new Hbar(-50))
  .addHbarTransfer(AccountId.fromEvmAddress(0, 0, accounts.owner), new Hbar(10))
  .addHbarTransfer(AccountId.fromEvmAddress(0, 0, lenders.underwriter.agent), new Hbar(20))
  .addHbarTransfer(AccountId.fromEvmAddress(0, 0, lenders["competing-lender"].agent), new Hbar(20))
  .execute(client);
console.log("fund owner/lenders:", ftx.transactionId.toString(), (await ftx.getReceipt(client)).status.toString());
client.close();

const deployTxs: Record<string, Hex> = {};
async function deploy(file: string, name: string, args: unknown[], label = name): Promise<Hex> {
  const { abi, bytecode } = artifact(file, name);
  const hash = await admin.deployContract({ abi, bytecode, args, gas: 6_000_000n });
  deployTxs[label] = hash;
  const r = await mined(hash, `deploy ${label}`);
  if (!r.contractAddress) throw new Error(`${label}: no contractAddress`);
  console.log(`  ${label} @ ${r.contractAddress} ${hashscanContract(r.contractAddress)}`);
  return r.contractAddress;
}

const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;
const tokAbi = artifact("TestToken.sol", "TestToken").abi;
const guardAbi = artifact("PolicyGuard.sol", "PolicyGuard").abi;

// 2) Collection, pre-funded with HBAR (it pays for its HIP-1215 schedules, verified in S2)
const collection = await deploy("Collection.sol", "Collection", [cfg.registry, cfg.token, GRACE, LATE_BPS, RETRY]);
await mined(await admin.sendTransaction({ to: collection, value: parseEther("60"), gas: 100_000n }), "fund Collection 60 HBAR");
await mined(await admin.writeContract({ address: cfg.registry, abi: regAbi, functionName: "setCollector", args: [collection, true], gas: 200_000n }), "registry.setCollector");

// 3) per-lender guard + pool
const pools: NonNullable<typeof cfg.phase2>["pools"] = {};
for (const [name, l] of Object.entries(lenders)) {
  // cap 50k per buyer group, 10% reserve, owner approval above 20k
  const guard = await deploy("PolicyGuard.sol", "PolicyGuard", [accounts.owner, cfg.registry, 50_000n * T, 1000, 20_000n * T], `PolicyGuard:${name}`);
  const pool = await deploy("FundingPool.sol", "FundingPool", [cfg.registry, guard, collection, cfg.token, l.agent], `FundingPool:${name}`);
  await mined(await owner.writeContract({ address: guard, abi: guardAbi, functionName: "setPool", args: [pool], gas: 200_000n }), `owner guard.setPool ${name}`);
  await mined(await owner.writeContract({ address: guard, abi: guardAbi, functionName: "setAgentLimit", args: [l.agent, 30_000n * T], gas: 200_000n }), `owner setAgentLimit ${name}`);
  await mined(await admin.writeContract({ address: cfg.registry, abi: regAbi, functionName: "setPool", args: [pool, true], gas: 200_000n }), `registry.setPool ${name}`);
  await mined(await admin.writeContract({ address: cfg.token, abi: tokAbi, functionName: "mint", args: [pool, 100_000n * T], gas: 200_000n }), `mint 100k tUSD -> ${name} pool (builder-owned)`);
  pools[name] = { pool, guard, agent: l.agent, agentEnv: l.agentEnv };
}

// 4) buyer agent gets test tokens for its collection escrow (builder-owned)
await mined(await admin.writeContract({ address: cfg.token, abi: tokAbi, functionName: "mint", args: [accounts.buyer as Hex, 200_000n * T], gas: 200_000n }), "mint 200k tUSD -> buyer (builder-owned)");

cfg.phase2 = { collection, graceSecs: GRACE, lateFeeBps: LATE_BPS, retryDelaySecs: RETRY, pools, deployTxs, deployedAt: new Date().toISOString() };
writeConfig(cfg);
console.log("wrote config/hedera.json phase2");
