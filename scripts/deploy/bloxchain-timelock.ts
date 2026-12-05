// Bloxchain time-lock path for payout changes (in addition to the owner-signed meta-tx path).
// Re-registers setText with time-lock actions and re-grants roles:
//   OWNER       : SIGN_META_REQUEST_AND_APPROVE (unchanged path), EXECUTE_TIME_DELAY_APPROVE, EXECUTE_TIME_DELAY_CANCEL
//   BROADCASTER : EXECUTE_META_REQUEST_AND_APPROVE (unchanged path), EXECUTE_TIME_DELAY_REQUEST
// plus BROADCASTER gets EXECUTE_TIME_DELAY_REQUEST on GuardController.executeWithTimeLock (the handler selector;
// EngineBlox._validateExecutionAndHandlerPermissions checks both). That system grant is not revocable
// (isGrantRevocable=false in GuardControllerDefinitions.sol), so it is permanent on this TESTNET account.
// The ENS resolver target whitelist persists across unregister/register (EngineBlox.sol unregisterFunction notes).
// Every config batch is owner-signed EIP-712 and broadcast by the agent (same helper as Phase 0 S4).
// Run: npx tsx scripts/deploy/bloxchain-timelock.ts
import { createPublicClient, createWalletClient, keccak256, toBytes, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import official from "@bloxchain/contracts/official-deployed-addresses.json" with { type: "json" };
import * as Bx from "@bloxchain/sdk";
import { need, sepoliaTransport } from "../phase0/env.js";
import blox from "../../config/bloxchain.sepolia.json" with { type: "json" };

const transport = sepoliaTransport();
const pc = createPublicClient({ chain: sepolia, transport });
const owner = privateKeyToAccount(need("OWNER_PK") as Hex);
const agent = privateKeyToAccount(need("AGENT_PK_UNDERWRITER") as Hex);
const oW = createWalletClient({ chain: sepolia, transport, account: owner });
const aW = createWalletClient({ chain: sepolia, transport, account: agent });
const account = blox.account as Address;
const SETTEXT_SIG = "setText(bytes,string,string)";
const SETTEXT = blox.guardedSelector as Hex;
const EXEC_TL = "0x" + keccak256(toBytes("executeWithTimeLock(address,uint256,bytes4,bytes,uint256,bytes32)")).slice(2, 10) as Hex;
const net = Bx.resolveOfficialNetwork(official as unknown as Bx.OfficialAddressesFile, sepolia.id);
const rbacDefs = Bx.getOfficialAddress(net, "RuntimeRBACDefinitions") as Address;
const guardDefs = Bx.getOfficialAddress(net, "GuardControllerDefinitions") as Address;
const A = Bx.TxAction;

async function ownerSignedBatch(kind: "guard" | "rbac", execParams: Hex) {
  const gc = new Bx.GuardController(pc, oW, account, sepolia);
  const rb = new Bx.RuntimeRBAC(pc, oW, account, sepolia);
  const [obj, metaSel, execSel, op] = kind === "guard"
    ? [gc, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_META_SELECTOR, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.GUARD_CONFIG_BATCH_EXECUTE_SELECTOR, Bx.GUARD_CONTROLLER_OPERATION_TYPES.CONTROLLER_CONFIG_BATCH]
    : [rb, Bx.RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_META_SELECTOR, Bx.RUNTIME_RBAC_FUNCTION_SELECTORS.ROLE_CONFIG_BATCH_EXECUTE_SELECTOR, Bx.RUNTIME_RBAC_OPERATION_TYPES.ROLE_CONFIG_BATCH];
  const params = await obj.createMetaTxParams(account, metaSel, A.SIGN_META_REQUEST_AND_APPROVE, 3600n as Bx.MetaTxDeadlineDuration, 0n, owner.address);
  const unsigned = await obj.generateUnsignedMetaTransactionForNew(owner.address, account, 0n, 0n, op, execSel, execParams, params);
  const signed = await new Bx.MetaTransactionSigner(pc, oW, account, sepolia).signMetaTransactionWithWallet(unsigned);
  const sub = kind === "guard"
    ? await new Bx.GuardController(pc, aW, account, sepolia).guardConfigBatchRequestAndApprove(signed, { from: agent.address, gas: 15_000_000n })
    : await new Bx.RuntimeRBAC(pc, aW, account, sepolia).roleConfigBatchRequestAndApprove(signed, { from: agent.address, gas: 15_000_000n });
  await Bx.waitForTransactionAndAssertInner(pc, sub.hash);
  console.log(`${kind} config batch: https://sepolia.etherscan.io/tx/${sub.hash}`);
}
const perm = (role: Hex, sel: Hex, actions: Bx.TxAction[], handlers: Hex[] = [sel]) =>
  ({ actionType: Bx.RoleConfigActionType.ADD_FUNCTION_TO_ROLE, data: Bx.encodeAddFunctionToRole(pc, rbacDefs, role, { functionSelector: sel, grantedActionsBitmap: Bx.createBitmapFromActions(actions), handlerForSelectors: handlers }) });
const OWNER = Bx.EngineBlox.OWNER_ROLE as Hex, BROAD = Bx.EngineBlox.BROADCASTER_ROLE as Hex;
const step = process.env.TL_FROM ? Number(process.env.TL_FROM) : 1; // resume support

if (step <= 1) await ownerSignedBatch("rbac", Bx.roleConfigBatchExecutionParams(pc, rbacDefs, [
  { actionType: Bx.RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE, data: Bx.encodeRemoveFunctionFromRole(pc, rbacDefs, OWNER, SETTEXT) },
  { actionType: Bx.RoleConfigActionType.REMOVE_FUNCTION_FROM_ROLE, data: Bx.encodeRemoveFunctionFromRole(pc, rbacDefs, BROAD, SETTEXT) },
]));
if (step <= 2) await ownerSignedBatch("guard", Bx.guardConfigBatchExecutionParams(pc, guardDefs, [
  { actionType: Bx.GuardConfigActionType.UNREGISTER_FUNCTION, data: Bx.encodeUnregisterFunction(pc, guardDefs, SETTEXT, true) },
  { actionType: Bx.GuardConfigActionType.REGISTER_FUNCTION, data: Bx.encodeRegisterFunction(pc, guardDefs, SETTEXT_SIG, blox.operationName, [A.SIGN_META_REQUEST_AND_APPROVE, A.EXECUTE_META_REQUEST_AND_APPROVE, A.EXECUTE_TIME_DELAY_REQUEST, A.EXECUTE_TIME_DELAY_APPROVE, A.EXECUTE_TIME_DELAY_CANCEL]) },
]));
if (step <= 3) await ownerSignedBatch("rbac", Bx.roleConfigBatchExecutionParams(pc, rbacDefs, [
  perm(OWNER, SETTEXT, [A.SIGN_META_REQUEST_AND_APPROVE, A.EXECUTE_TIME_DELAY_APPROVE, A.EXECUTE_TIME_DELAY_CANCEL]),
  perm(BROAD, SETTEXT, [A.EXECUTE_META_REQUEST_AND_APPROVE, A.EXECUTE_TIME_DELAY_REQUEST]),
  perm(BROAD, EXEC_TL, [A.EXECUTE_TIME_DELAY_REQUEST]),
]));
console.log("done: agent may request a time-locked payout change; only the owner may approve it after the delay or cancel it");
