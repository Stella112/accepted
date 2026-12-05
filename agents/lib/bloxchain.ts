// Payout-change guard: the ENS payout record (accepted.payout) can only be written by the Bloxchain
// BasicAccount (it holds ENS ROLE_SET_TEXT). The account executes setText only for a meta-tx SIGNED by the
// OWNER role; the agent (BROADCASTER) can only submit. A change the agent signs itself reverts on-chain
// (SignerNotAuthorized). No timelock wait: signed request-and-approve path (Phase 0 S4, docs/TRUTH.md).
// Every SDK symbol below was verified in node_modules/@bloxchain/sdk@2.0.2 (docs/SOURCES.md).
import { createPublicClient, createWalletClient, encodeFunctionData, keccak256, parseAbi, toBytes, toHex, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import * as Bx from "@bloxchain/sdk";
import BasicAccountAbi from "@bloxchain/sdk/abi/BasicAccount";
import { need, sepoliaTransport } from "../../scripts/phase0/env.js";
import blox from "../../config/bloxchain.sepolia.json" with { type: "json" };
import ens from "../../config/ens.sepolia.json" with { type: "json" };
import { PAYOUT_KEY } from "./ens.js";

const SETTEXT_SIG = "setText(bytes,string,string)";
const OP = keccak256(toBytes(blox.operationName)); // operationType = keccak256(name), EngineBlox.sol:1266
const ACCOUNT = blox.account as Address;
const RESOLVER = blox.guardedTarget as Address;
const SETTEXT = blox.guardedSelector as Hex;
const DNS = toHex(packetToBytes(normalize(ens.name)));

const transport = sepoliaTransport();
export const sepoliaClient = createPublicClient({ chain: sepolia, transport });
const walletFor = (pkEnv: string) => createWalletClient({ chain: sepolia, transport, account: privateKeyToAccount(need(pkEnv) as Hex) });

export type ChangeResult = { tx: Hex; outerStatus: "success" | "reverted"; applied: boolean; signer: Address; reason?: string; etherscan: string };

/** Build + EIP-712-sign a meta-tx asking the Bloxchain account to set accepted.payout. */
async function signChange(signerPkEnv: string, newPayout: Address) {
  const w = walletFor(signerPkEnv);
  const gc = new Bx.GuardController(sepoliaClient, w, ACCOUNT, sepolia);
  const full = encodeFunctionData({ abi: parseAbi([`function ${SETTEXT_SIG}`]), functionName: "setText", args: [DNS, PAYOUT_KEY, newPayout] });
  const params = await gc.createMetaTxParams(ACCOUNT, Bx.GUARD_CONTROLLER_FUNCTION_SELECTORS.REQUEST_AND_APPROVE_EXECUTION_SELECTOR, Bx.TxAction.SIGN_META_REQUEST_AND_APPROVE, 3600n as Bx.MetaTxDeadlineDuration, 0n, w.account.address);
  const unsigned = await gc.generateUnsignedMetaTransactionForNew(w.account.address, RESOLVER, 0n, 300_000n, OP, SETTEXT, `0x${full.slice(10)}` as Hex, params);
  return { signed: await new Bx.MetaTransactionSigner(sepoliaClient, w, ACCOUNT, sepolia).signMetaTransactionWithWallet(unsigned), signer: w.account.address };
}

/**
 * The agent (broadcaster, AGENT_PK_UNDERWRITER) submits a payout change signed by `signerPkEnv`.
 * Sent without preflight so an unauthorised change is recorded on-chain as a reverted tx.
 */
export async function submitPayoutChange(signerPkEnv: "OWNER_PK" | "AGENT_PK_UNDERWRITER", newPayout: Address): Promise<ChangeResult> {
  const { signed, signer } = await signChange(signerPkEnv, newPayout);
  let reason: string | undefined;
  try {
    await sepoliaClient.simulateContract({ address: ACCOUNT, abi: BasicAccountAbi, functionName: "requestAndApproveExecution", args: [signed], account: walletFor("AGENT_PK_UNDERWRITER").account, gas: 15_000_000n } as never);
  } catch (e) {
    const x = Bx.explainError(e);
    reason = `${x.errorName ?? x.kind}${x.args ? " " + JSON.stringify(x.args, (_k, v) => (typeof v === "bigint" ? v.toString() : v)) : ""}`;
  }
  const agent = walletFor("AGENT_PK_UNDERWRITER");
  const data = encodeFunctionData({ abi: BasicAccountAbi, functionName: "requestAndApproveExecution", args: [signed] } as Parameters<typeof encodeFunctionData>[0]);
  // Explicit gas: the SDK estimate starves the inner call (Phase 0 finding).
  const tx = await agent.sendTransaction({ to: ACCOUNT, data, gas: reason ? 800_000n : 15_000_000n });
  const r = await sepoliaClient.waitForTransactionReceipt({ hash: tx });
  let applied = false;
  if (r.status === "success") {
    try {
      await Bx.waitForTransactionAndAssertInner(sepoliaClient, tx);
      applied = true;
    } catch (e) {
      reason = `inner execution failed: ${(e as Error).message.split("\n")[0]}`;
    }
  }
  return { tx, outerStatus: r.status, applied, signer, reason, etherscan: `https://sepolia.etherscan.io/tx/${tx}` };
}
