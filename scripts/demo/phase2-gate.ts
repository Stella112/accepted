// Phase 2 gate on Hedera testnet: T1 (fund + HIP-1215 collection fires by itself), T6 (second lender
// reverts on-chain), T9 (scheduled call finds escrow short, re-arms itself, retry collects WITH late fee).
// SIMULATED DATA: invoices, PO, receipts and all tUSD are builder-made demo values.
// memoSeq = 0: decision memos on HCS arrive in Phase 3; here the funding decision is scripted.
// Run: npx tsx scripts/demo/phase2-gate.ts
import { decodeErrorResult, keccak256, parseEventLogs, toHex, type Abi, type Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet, hashscanTx } from "../deploy/common.js";
import { MIRROR } from "../phase0/env.js";

const cfg = readConfig();
const p2 = cfg.phase2!;
const regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;
const tokAbi = artifact("TestToken.sol", "TestToken").abi;
const poolAbi = artifact("FundingPool.sol", "FundingPool").abi;
const collAbi = artifact("Collection.sol", "Collection").abi;
const buyer = wallet("AGENT_PK_BUYER");
const seller = wallet("AGENT_PK_SELLER");
const uw = wallet("AGENT_PK_UNDERWRITER");
const rival = wallet("AGENT_PK_COMPETING_LENDER");
const BUYER = cfg.orgs["acme-buyer"].orgId;
const SUPPLIER = cfg.orgs["sunrise-supplier"].orgId;
const T = 10n ** 6n;
const FACE = 10_000n * T;
const MAX_BPS = 300;
const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));
const read = <R>(address: Hex, abi: Abi, functionName: string, args: unknown[] = []) =>
  publicClient.readContract({ address, abi, functionName, args }) as Promise<R>;
const chainNow = async () => Number((await publicClient.getBlock()).timestamp);

async function financeable(tag: string, dueInSecs: number): Promise<{ id: Hex; due: bigint }> {
  const run = `${tag}-${Date.now()}`;
  const line = keccak256(toHex(`acme:PO-${run}#1`));
  await mined(await buyer.writeContract({ address: cfg.registry, abi: regAbi, functionName: "registerPoLine", args: [BUYER, line, 100n], gas: 200_000n }), `[${tag}] buyer registerPoLine`);
  const ref = keccak256(toHex(`acme:INV-${run}`));
  const termsHash = keccak256(toHex(JSON.stringify({ invoice: run, amount: "10000.00 tUSD", maxDiscountBps: MAX_BPS })));
  const due = BigInt((await chainNow()) + dueInSecs);
  const receipt = keccak256(toHex(`acme:GRN-${run}`));
  await mined(await seller.writeContract({ address: cfg.registry, abi: regAbi, functionName: "register", args: [BUYER, SUPPLIER, ref, termsHash, FACE, due, [line], [10n], [receipt]], gas: 800_000n }), `[${tag}] seller register`);
  const id = await read<Hex>(cfg.registry, regAbi, "obligationId", [BUYER, SUPPLIER, ref]);
  const refsHash = await read<Hex>(cfg.registry, regAbi, "refsHash", [[line], [10n], [receipt]]);
  const sig = await buyer.signTypedData({
    domain: { name: "AcceptedObligationRegistry", version: "1", chainId: 296, verifyingContract: cfg.registry },
    types: { Acceptance: [{ name: "obligationId", type: "bytes32" }, { name: "termsHash", type: "bytes32" }, { name: "version", type: "uint32" }, { name: "amount", type: "uint256" }, { name: "dueDate", type: "uint64" }, { name: "refsHash", type: "bytes32" }] },
    primaryType: "Acceptance",
    message: { obligationId: id, termsHash, version: 1, amount: FACE, dueDate: due, refsHash },
  });
  await mined(await seller.writeContract({ address: cfg.registry, abi: regAbi, functionName: "accept", args: [id, termsHash, 1, sig], gas: 600_000n }), `[${tag}] accept (buyer EIP-712)`);
  console.log(`[${tag}] obligation ${id} due ${due}`);
  return { id, due };
}

async function sellerCap(guard: Hex, id: Hex): Promise<Hex> {
  return seller.signTypedData({
    domain: { name: "AcceptedPolicyGuard", version: "1", chainId: 296, verifyingContract: guard },
    types: { DiscountCap: [{ name: "obligationId", type: "bytes32" }, { name: "maxDiscountBps", type: "uint16" }] },
    primaryType: "DiscountCap",
    message: { obligationId: id, maxDiscountBps: MAX_BPS },
  });
}

async function fund(tag: string, id: Hex, bps: number) {
  const u = p2.pools.underwriter;
  const cap = await sellerCap(u.guard, id);
  const reason = await read<number>(u.pool, poolAbi, "dryRun", [id, FACE, bps, 0n, MAX_BPS, cap, "0x"]);
  console.log(`[${tag}] PolicyGuard dry-run reason = ${reason} (0 = OK)`);
  const r = await mined(await uw.writeContract({ address: u.pool, abi: poolAbi, functionName: "fund", args: [id, FACE, bps, 0n, MAX_BPS, cap, "0x"], gas: 3_000_000n }), `[${tag}] underwriter fund() (atomic: guard+pledge+pay+HIP-1215 arm)`);
  const ev = parseEventLogs({ abi: collAbi, logs: r.logs, eventName: "Armed" })[0] as unknown as { args: { scheduledFor: bigint; scheduleAddress: Hex } };
  console.log(`[${tag}] armed: scheduledFor ${ev.args.scheduledFor}, schedule ${ev.args.scheduleAddress} (0.0.${BigInt(ev.args.scheduleAddress)})`);
  return ev.args.scheduleAddress;
}

async function scheduleExecution(scheduleAddr: Hex): Promise<string | undefined> {
  const sid = `0.0.${BigInt(scheduleAddr)}`;
  for (let i = 0; i < 40; i++) {
    const s = (await (await fetch(`${MIRROR}/schedules/${sid}`)).json()) as { executed_timestamp?: string | null; payer_account_id?: string };
    if (s.executed_timestamp) {
      for (let j = 0; j < 10; j++) {
        const res = await fetch(`${MIRROR}/contracts/${p2.collection}/results/${s.executed_timestamp}`);
        if (res.ok) {
          const h = (await res.json()) as { hash: string; result: string; error_message?: string; gas_used: number };
          console.log(`  schedule ${sid} executed at ${s.executed_timestamp} (payer ${s.payer_account_id}) -> ${h.result} gas ${h.gas_used} ${hashscanTx(h.hash)}${h.error_message ? " err " + h.error_message : ""}`);
          return h.hash;
        }
        await sleep(3000);
      }
      console.log(`  schedule ${sid} executed at ${s.executed_timestamp}; contract result not indexed yet`);
      return;
    }
    await sleep(6000);
  }
  console.log(`  schedule ${sid}: not executed within wait window`);
}

const ARM_STATUS = ["None", "Armed", "Collected"];
const armStatus = async (id: Hex) => ARM_STATUS[(await read<readonly [Hex, bigint, number, bigint, Hex, number]>(p2.collection, collAbi, "arms", [id]))[2]];

// ---------------------------------------------------------------- T1 + T6
console.log("\n=== T1: clean invoice, funded, collected by HIP-1215 ===");
const A = await financeable("T1", 180);
await mined(await buyer.writeContract({ address: cfg.token, abi: tokAbi, functionName: "approve", args: [p2.collection, 1_000_000n * T], gas: 200_000n }), "[T1] buyer approve escrow");
await mined(await buyer.writeContract({ address: p2.collection, abi: collAbi, functionName: "depositEscrow", args: [BUYER, FACE], gas: 300_000n }), "[T1] buyer depositEscrow 10,000 tUSD (exactly face)");
const uwCash0 = await read<bigint>(p2.pools.underwriter.pool, poolAbi, "cash");
const schedA = await fund("T1", A.id, 150);

console.log("\n=== T6: competing lender tries to fund the same obligation ===");
{
  const c = p2.pools["competing-lender"];
  const cap = await sellerCap(c.guard, A.id);
  try {
    await publicClient.simulateContract({ account: rival.account, address: c.pool, abi: poolAbi, functionName: "fund", args: [A.id, FACE, 120, 0n, MAX_BPS, cap, "0x"] });
    console.log("[T6] UNEXPECTED: simulation passed");
  } catch (e) {
    console.log("[T6] simulated revert reason:", (e as Error).message.split("\n").find((l) => l.includes("AlreadyPledged") || l.includes("reverted")) ?? (e as Error).message.split("\n")[0]);
  }
  const h = await rival.writeContract({ address: c.pool, abi: poolAbi, functionName: "fund", args: [A.id, FACE, 120, 0n, MAX_BPS, cap, "0x"], gas: 3_000_000n });
  const r = await publicClient.waitForTransactionReceipt({ hash: h, timeout: 90_000 });
  console.log(`[T6] on-chain second-lender fund(): status=${r.status} ${hashscanTx(h)}`);
  for (let i = 0; i < 10; i++) {
    const res = await fetch(`${MIRROR}/contracts/results/${h}`);
    const j = (await res.json()) as { error_message?: Hex };
    if (res.ok && j.error_message?.startsWith("0x")) {
      const d = decodeErrorResult({ abi: regAbi, data: j.error_message });
      console.log(`[T6] on-chain revert reason: ${d.errorName}(${(d.args ?? []).join(", ")})`);
      break;
    }
    await sleep(3000);
  }
}

// ---------------------------------------------------------------- T9 (armed now, runs in parallel with T1's wait)
console.log("\n=== T9: scheduled call fires, escrow short -> re-arms itself -> late fee collected ===");
// T9 due AFTER T1: both share the buyer escrow, which holds exactly T1's face.
const B = await financeable("T9", Number(A.due) + 45 - (await chainNow()));
const schedB = await fund("T9", B.id, 150);

console.log("\n[T1] waiting for the network to execute the schedule (no keeper)...");
while ((await chainNow()) < Number(A.due) + 10) await sleep(5000);
await scheduleExecution(schedA);
for (let i = 0; i < 12 && (await armStatus(A.id)) !== "Collected"; i++) await sleep(5000);
const uwCash1 = await read<bigint>(p2.pools.underwriter.pool, poolAbi, "cash");
console.log(`[T1] arm status: ${await armStatus(A.id)}; registry level: ${(await read<{ level: number }>(cfg.registry, regAbi, "getObligation", [A.id])).level} (7 = Settled)`);
// Between these reads B's advance (FACE - 1.5%) also left the pool, so add it back to isolate A.
const advB = FACE - (FACE * 150n) / 10_000n;
console.log(`[T1] underwriter pool cash: before A ${uwCash0}, after A collected ${uwCash1} (+B advance ${advB}) => A net gain ${uwCash1 + advB - uwCash0}; totalDiscountEarned ${await read<bigint>(p2.pools.underwriter.pool, poolAbi, "totalDiscountEarned")}`);

console.log("\n[T9] first scheduled run (escrow now empty):");
while ((await chainNow()) < Number(B.due) + 10) await sleep(5000);
await scheduleExecution(schedB);
const armB = await read<readonly [Hex, bigint, number, bigint, Hex, number]>(p2.collection, collAbi, "arms", [B.id]);
console.log(`[T9] after first run: status ${ARM_STATUS[armB[2]]}, retries ${armB[5]}, re-armed for ${armB[3]} schedule ${armB[4]}`);
const [face, fee] = await read<readonly [bigint, bigint]>(p2.collection, collAbi, "owedNow", [B.id]);
const lateFee = (FACE * BigInt(p2.lateFeeBps)) / 10_000n;
console.log(`[T9] buyer tops up escrow with face + 2% late fee = ${FACE + lateFee} (owedNow now: face ${face} fee ${fee})`);
await mined(await buyer.writeContract({ address: p2.collection, abi: collAbi, functionName: "depositEscrow", args: [BUYER, FACE + lateFee], gas: 300_000n }), "[T9] buyer depositEscrow");
while ((await chainNow()) < Number(armB[3]) + 10) await sleep(5000);
await scheduleExecution(armB[4]);
for (let i = 0; i < 12 && (await armStatus(B.id)) !== "Collected"; i++) await sleep(5000);
console.log(`[T9] final status: ${await armStatus(B.id)}; pool totalLateFeesEarned = ${await read<bigint>(p2.pools.underwriter.pool, poolAbi, "totalLateFeesEarned")}; totalDiscountEarned = ${await read<bigint>(p2.pools.underwriter.pool, poolAbi, "totalDiscountEarned")}`);
