// S4: Bloxchain BasicAccount on Sepolia guarding an ENS payout-record change.
// Roles: OWNER_PK = human owner (signs EIP-712 meta-tx), AGENT_PK_UNDERWRITER = broadcaster (submits).
// Every SDK name below verified in node_modules/@bloxchain/sdk@2.0.2 *.d.ts; action formats read on-chain
// via getRoleConfigActionSpecs / getGuardConfigActionSpecs. Uses request-and-approve meta-tx (no 1-day timelock wait).
import { createPublicClient, createWalletClient, encodeFunctionData, parseAbi, parseEther, toHex, keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import * as Bx from "@bloxchain/sdk";
import BasicAccountAbi from "@bloxchain/sdk/abi/BasicAccount";
import { need, sepoliaTransport } from "./env.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const transport = sepoliaTransport();
const pc = createPublicClient({ chain: sepolia, transport });
const deployer = privateKeyToAccount(need("DEPLOYER_PK") as Hex);
const owner = privateKeyToAccount(need("OWNER_PK") as Hex);
const agent = privateKeyToAccount(need("AGENT_PK_UNDERWRITER") as Hex);
const w = (a: typeof owner) => createWalletClient({ chain: sepolia, transport, account: a });
const [dW, oW, aW] = [w(deployer), w(owner), w(agent)];
const log = (...a: unknown[]) => console.log(...a);
const RESOLVER = ens.resolver as Address;
const DNS = toHex(packetToBytes(normalize(ens.name)));
const SETTEXT_SIG = "setText(bytes,string,string)";
const SETTEXT = "0xc7279f88" as Hex; // cast sig setText(bytes,string,string)
const net = Bx.resolveOfficialNetwork(official as unknown as Bx.OfficialAddressesFile, sepolia.id) /* JSON import widens literal types */;
const rbacDefs = Bx.getOfficialAddress(net, "RuntimeRBACDefinitions") as Address;
const guardDefs = Bx.getOfficialAddress(net, "GuardControllerDefinitions") as Address;

// 0. gas for owner + agent
for (const a of [owner.address, agent.address]) {
  if ((await pc.getBalance({ address: a })) < parseEther("0.004")) {
    const h = await dW.sendTransaction({ to: a, value: parseEther("0.006") });
    await pc.waitForTransactionReceipt({ hash: h }); log("funded", a, h);
  }
}

// 1. Mint the account (owner must be msg.sender). Reuse if S4_ACCOUNT is set.
let account = process.env.S4_ACCOUNT as Address | undefined;
if (!account) {
  const { factory } = Bx.getOfficialBasicMint(net);
  const f = new Bx.BasicFactory(pc, oW, factory as Address, sepolia, Bx.basicFactorySendGasLimit(net));
  const tx = await f.cloneBlox({ initialOwner: owner.address, broadcaster: agent.address, recovery: deployer.address, timeLockPeriodSec: 86_400n }, { from: owner.address });
  const r = await tx.wait();
  account = f.cloneAddressFromReceipt(r) as Address;
  log("mint BasicAccount:", r.status, tx.hash, "account:", account);
}

// helper: owner signs, agent broadcasts, inner status asserted
async function ownerSignedBatch(kind: "guard" | "rbac", execParams: Hex) {
  const gc = new Bx.GuardController(pc, oW, account!, sepolia);
  const rb = new Bx.RuntimeRBAC(pc, oW, account!, sepolia);
  const [obj, metaSel, execSel, op] = kind === "guard"
    ? [gc, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, Bx.GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH]
    : [rb, Bx.RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR, Bx.RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, Bx.RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH];
  const params = await obj.createMetaTxParams(account!, metaSel, Bx.TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n as Bx.MetaTxDeadlineDuration, 0n, owner.address);
  const unsigned = await obj.generateUnsignedMetaTransactionForNew(owner.address, account!, 0n, 0n /* 0 = forward all gas (docs); 1M ran out on register */, op, execSel, execParams, params);
  const signed = await new Bx.MetaTransactionSigner(pc, oW, account!, sepolia).signMetaTransactionWithWallet(unsigned);
  const sub = kind === "guard"
    ? await new Bx.GuardController(pc, aW, account!, sepolia).guardConfigBatchRequestAndApprove(signed, { from: agent.address, gas: 15_000_000n /* SDK estimate starves the inner call (caught OOG) */ })
    : await new Bx.RuntimeRBAC(pc, aW, account!, sepolia).roleConfigBatchRequestAndApprove(signed, { from: agent.address, gas: 15_000_000n /* SDK estimate starves the inner call (caught OOG) */ });
  await Bx.waitForTransactionAndAssertInner(pc, sub.hash);
  log(`${kind} config batch:`, sub.hash);
}

if (!process.env.S4_SKIP_SETUP) {
  // 2. Guard: register setText as a governed function and whitelist the ENS resolver as its only target.
  await ownerSignedBatch("guard", Bx.guardConfigBatchExecutionParams(pc, guardDefs, [
    { actionType: Bx.GuardConfigActionType.REGISTER_FUNCTION, data: Bx.encodeRegisterFunction(pc, guardDefs, SETTEXT_SIG, "ENS_SET_TEXT", [Bx.TxAction.SIGN_META_REQUEST_AND_APPROVE, Bx.TxAction.EXECUTE_META_REQUEST_AND_APPROVE]) },
    { actionType: Bx.GuardConfigActionType.ADD_TARGET_TO_WHITELIST, data: Bx.encodeAddTargetToWhitelist(pc, guardDefs, SETTEXT, RESOLVER) },
  ]) as Hex);
  // 3. RBAC: owner may SIGN, broadcaster (agent) may only EXECUTE. Self-registered selector => handler = itself.
  await ownerSignedBatch("rbac", Bx.roleConfigBatchExecutionParams(pc, rbacDefs, [
    { actionType: Bx.RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: Bx.encodeAddFunctionToRole(pc, rbacDefs, Bx.EngineBlox.OWNER_ROLE as Hex, { functionSelector: SETTEXT, grantedActionsBitmap: Bx.createBitmapFromActions([Bx.TxAction.SIGN_META_REQUEST_AND_APPROVE]), handlerForSelectors: [SETTEXT] }) },
    { actionType: Bx.RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: Bx.encodeAddFunctionToRole(pc, rbacDefs, Bx.EngineBlox.BROADCASTER_ROLE as Hex, { functionSelector: SETTEXT, grantedActionsBitmap: Bx.createBitmapFromActions([Bx.TxAction.EXECUTE_META_REQUEST_AND_APPROVE]), handlerForSelectors: [SETTEXT] }) },
  ]));
  // 4. ENS: give the Bloxchain account ROLE_SET_TEXT (1<<4) on the resolver. Deployer holds the admin role.
  const g = await dW.writeContract({ address: RESOLVER, abi: parseAbi(["function grantRootRoles(uint256,address) returns (bool)"]), functionName: "grantRootRoles", args: [1n << 4n, account] });
  log("ENS grant ROLE_SET_TEXT -> Bloxchain account:", (await pc.waitForTransactionReceipt({ hash: g })).status, g);
}

// 5. Payout change meta-tx. operationType = keccak256(operationName) per EngineBlox.sol:1266.
const OP = keccak256(toBytes("ENS_SET_TEXT"));
const readPayout = () => createPublicClient({ chain: sepolia, transport }).getEnsText({ name: normalize(ens.name), key: "accepted.payout" });
async function signedChange(signer: typeof owner, signerWallet: typeof oW, newPayout: string) {
  const gc = new Bx.GuardController(pc, signerWallet, account!, sepolia);
  const full = encodeFunctionData({ abi: parseAbi([`function ${SETTEXT_SIG}`]), functionName: "setText", args: [DNS, "accepted.payout", newPayout] });
  const params = await gc.createMetaTxParams(account!, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, Bx.TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n as Bx.MetaTxDeadlineDuration, 0n, signer.address);
  const unsigned = await gc.generateUnsignedMetaTransactionForNew(signer.address, RESOLVER, 0n, 300_000n, OP, SETTEXT, `0x${full.slice(10)}` as Hex, params);
  return new Bx.MetaTransactionSigner(pc, signerWallet, account!, sepolia).signMetaTransactionWithWallet(unsigned);
}
// Send without preflight so a rejection is recorded ON-CHAIN as a reverted tx (evidence for the track).
async function submitRaw(metaTx: unknown, label: string) {
  const data = encodeFunctionData({ abi: BasicAccountAbi, functionName: "requestAndApproveExecution", args: [metaTx] } as Parameters<typeof encodeFunctionData>[0]);
  const h = await aW.sendTransaction({ to: account!, data, gas: 800_000n });
  const r = await pc.waitForTransactionReceipt({ hash: h });
  let inner = "";
  try { inner = JSON.stringify(Bx.readInnerOutcomes(r), (_k, v) => (typeof v === "bigint" ? v.toString() : v)); } catch { /* no inner events */ }
  log(`${label}: outer=${r.status} tx=${h} inner=${inner}`);
  return r;
}
log("payout before:", await readPayout());

if (!process.env.S4_SKIP_SPOOF) {
// 5a. SPOOF: agent signs its own payout change (no owner signature) and submits it.
const SPOOF = "0x000000000000000000000000000000000000dEaD";
try {
  const spoof = await signedChange(agent, aW, SPOOF);
  try { await pc.simulateContract({ address: account!, abi: BasicAccountAbi, functionName: "requestAndApproveExecution", args: [spoof], account: agent } as never); log("spoof simulate: did NOT revert (unexpected)"); }
  catch (e) { log("spoof simulate revert:", (() => { const x = Bx.explainError(e); return `${x.kind} ${x.errorName} ${JSON.stringify(x.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v))}`; })()); }
  await submitRaw(spoof, "SPOOF (agent-signed) submit");
} catch (e) { log("spoof could not even be built/signed:", (e as Error).message.split("\n")[0]); }
log("payout after spoof:", await readPayout());
}

// 5b. AUTHORISED: owner signs the change, agent broadcasts it.
const NEW_PAYOUT = "0x7d29FDb5B6333785827Fa6c5A7b8bCd9fc44F6B3".toLowerCase().replace(/b3$/, "b3"); // same seller payout, re-written; distinct marker below
const ok = await signedChange(owner, oW, `${NEW_PAYOUT}`);
try { await pc.simulateContract({ address: account!, abi: BasicAccountAbi, functionName: "requestAndApproveExecution", args: [ok], account: agent, gas: 15_000_000n } as never); log("owner-signed simulate: OK"); }
catch (e) { const x = Bx.explainError(e); log("owner-signed simulate revert:", x.kind, x.errorName, JSON.stringify(x.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v))); }
const sub = await new Bx.GuardController(pc, aW, account!, sepolia).requestAndApproveExecution(ok, { from: agent.address, gas: 15_000_000n });
await Bx.waitForTransactionAndAssertInner(pc, sub.hash);
log("OWNER-SIGNED change submitted by agent:", sub.hash);
log("payout after owner-signed change:", await readPayout());
log("account:", account);
