// Phase 1 deploy: TestToken + ObligationRegistry on Hedera testnet, register demo orgs,
// fund buyer/seller agent EVM accounts with a little testnet HBAR for gas. Writes config/hedera.json.
// Run: npx tsx scripts/deploy/phase1.ts   (after `forge build` in contracts/)
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hashgraph/sdk";
import { keccak256, toHex, type Hex } from "viem";
import { need } from "../phase0/env.js";
import { artifact, mined, publicClient, wallet, writeConfig, hashscanContract, type HederaConfig } from "./common.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const admin = wallet("HEDERA_OPERATOR_KEY"); // operator's ECDSA key doubles as EVM deployer/admin (as in S1)
const adminAddr = admin.account.address;
const buyer = accounts.buyer as Hex;
const seller = accounts.seller as Hex;
const supplierPayout = accounts.owner as Hex; // seller-side human's payout account; Phase 5 syncs it from ENS

// 1) gas money for agents (HBAR transfer to EVM alias auto-creates the account)
const client = Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY")));
const tx = await new TransferTransaction()
  .addHbarTransfer(need("HEDERA_OPERATOR_ID"), new Hbar(-40))
  .addHbarTransfer(AccountId.fromEvmAddress(0, 0, buyer), new Hbar(20))
  .addHbarTransfer(AccountId.fromEvmAddress(0, 0, seller), new Hbar(20))
  .execute(client);
const rx = await tx.getReceipt(client);
console.log("fund agents:", tx.transactionId.toString(), rx.status.toString());
client.close();

// 2) deploy
const deployTxs: Record<string, Hex> = {};
async function deploy(file: string, name: string, args: unknown[]): Promise<Hex> {
  const { abi, bytecode } = artifact(file, name);
  const hash = await admin.deployContract({ abi, bytecode, args, gas: 6_000_000n });
  deployTxs[name] = hash;
  const r = await mined(hash, `deploy ${name}`);
  if (!r.contractAddress) throw new Error(`${name}: no contractAddress`);
  console.log(`  ${name} @ ${r.contractAddress} ${hashscanContract(r.contractAddress)}`);
  return r.contractAddress;
}
const token = await deploy("TestToken.sol", "TestToken", [adminAddr]);
const registry = await deploy("ObligationRegistry.sol", "ObligationRegistry", [adminAddr]);

// 3) orgs (trusted admin issues org IDs in the demo: README "Known limits")
const { abi } = artifact("ObligationRegistry.sol", "ObligationRegistry");
const orgs: HederaConfig["orgs"] = {
  "acme-buyer": { orgId: keccak256(toHex("org:acme-buyer")), signer: buyer, payout: adminAddr },
  "sunrise-supplier": { orgId: keccak256(toHex("org:sunrise-supplier")), signer: seller, payout: supplierPayout },
};
for (const [name, o] of Object.entries(orgs)) {
  const h = await admin.writeContract({ address: registry, abi, functionName: "registerOrg", args: [o.orgId, o.signer, o.payout], gas: 300_000n });
  await mined(h, `registerOrg ${name}`);
}

writeConfig({ chainId: 296, registry, token, admin: adminAddr, orgs, deployTxs, deployedAt: new Date().toISOString() });
console.log("wrote config/hedera.json; block", await publicClient.getBlockNumber());
