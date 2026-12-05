// Bloxchain time-lock path (Sepolia): the agent REQUESTS a time-locked payout-record change; nobody can apply it
// before the account's time-lock (BasicAccount: 1 day) expires; the agent can never approve it; only the owner
// can approve after the delay (or cancel). The requested value equals the current payout, so a later approval is
// harmless. Run: npx tsx scripts/demo/bloxchain-timelock.ts
import { createWalletClient, encodeFunctionData, keccak256, parseAbi, parseEventLogs, toBytes, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import * as Bx from "@bloxchain/sdk";
import { need, sepoliaTransport } from "../phase0/env.js";
import { sepoliaClient as pc } from "../../agents/lib/bloxchain.js";
import { PAYOUT_KEY, readPayout } from "../../agents/lib/ens.js";
import blox from "../../config/bloxchain.sepolia.json" with { type: "json" };
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const transport = sepoliaTransport();
const wal = (env: string) => createWalletClient({ chain: sepolia, transport, account: privateKeyToAccount(need(env) as Hex) });
const aW = wal("AGENT_PK_UNDERWRITER"), oW = wal("OWNER_PK");
const ACCOUNT = blox.account as Address;
const OP = keccak256(toBytes(blox.operationName));
const DNS = toHex(packetToBytes(normalize(ens.name)));
const evAbi = parseAbi(["event TransactionEvent(uint256 indexed txId, bytes4 indexed functionHash, uint8 status, address indexed requester, address target, bytes32 operationType, bytes32 resultHash)"]);
const why = (e: unknown) => { const x = Bx.explainError(e); return `${x.errorName ?? x.kind}${x.args ? " " + JSON.stringify(x.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : ""}`; };

const { payout } = await readPayout();
const full = encodeFunctionData({ abi: parseAbi(["function setText(bytes,string,string)"]), functionName: "setText", args: [DNS, PAYOUT_KEY, payout] });
const agc = new Bx.GuardController(pc, aW, ACCOUNT, sepolia);
const ogc = new Bx.GuardController(pc, oW, ACCOUNT, sepolia);
console.log(`time-lock period: ${await agc.getTimeLockPeriodSec()} s`);

// 1. agent requests (allowed)
const req = await agc.executeWithTimeLock(blox.guardedTarget as Address, 0n, blox.guardedSelector as Hex, `0x${full.slice(10)}` as Hex, 300_000n, OP, { from: aW.account.address, gas: 3_000_000n });
const rc = await pc.waitForTransactionReceipt({ hash: req.hash });
const txId = parseEventLogs({ abi: evAbi, logs: rc.logs, eventName: "TransactionEvent" })[0]?.args.txId;
console.log(`agent REQUESTED time-locked change: ${rc.status} txId ${txId} https://sepolia.etherscan.io/tx/${req.hash}`);
if (txId === undefined) throw new Error("no txId");
const rec = await ogc.getTransaction(txId, oW.account.address);
console.log(`pending; releaseTime ${new Date(Number((rec as unknown as { releaseTime: bigint }).releaseTime) * 1000).toISOString()}`);

// 2. agent tries to approve its own request -> rejected (recorded on-chain)
let agentReason = "";
try { await pc.simulateContract({ account: aW.account, address: ACCOUNT, abi: parseAbi(["function approveTimeLockExecution(uint256)"]), functionName: "approveTimeLockExecution", args: [txId] }); } catch (e) { agentReason = why(e); }
const bad = await aW.sendTransaction({ to: ACCOUNT, data: encodeFunctionData({ abi: parseAbi(["function approveTimeLockExecution(uint256)"]), functionName: "approveTimeLockExecution", args: [txId] }), gas: 500_000n });
const badR = await pc.waitForTransactionReceipt({ hash: bad });
console.log(`agent APPROVE attempt: ${badR.status} (${agentReason}) https://sepolia.etherscan.io/tx/${bad}`);

// 3. owner tries to approve before the delay -> rejected (simulation only)
let ownerEarly = "";
try { await pc.simulateContract({ account: oW.account, address: ACCOUNT, abi: parseAbi(["function approveTimeLockExecution(uint256)"]), functionName: "approveTimeLockExecution", args: [txId] }); ownerEarly = "WOULD SUCCEED (unexpected)"; } catch (e) { ownerEarly = why(e); }
console.log(`owner APPROVE before release: ${ownerEarly}`);
console.log(`\nTIMELOCK RESULT: ${rc.status === "success" && badR.status === "reverted" && ownerEarly !== "WOULD SUCCEED (unexpected)" ? "PASS" : "FAIL"} (request pending; owner can approve after the release time, or cancel)`);
