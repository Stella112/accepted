// Top up demo agent accounts with testnet HBAR from the builder operator (gas only; builder-owned funds).
// Only roles defined in config/accounts.sepolia.json are allowed as recipients.
// Run: npx tsx scripts/deploy/topup.ts seller=40 buyer=20
import { AccountId, Client, Hbar, PrivateKey, TransferTransaction } from "@hashgraph/sdk";
import { need } from "../phase0/env.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const book = accounts as unknown as Record<string, unknown>;
const pairs = process.argv.slice(2).map((a) => a.split("="));
if (!pairs.length) throw new Error("usage: topup.ts role=hbar ...");
const client = Client.forTestnet().setOperator(need("HEDERA_OPERATOR_ID"), PrivateKey.fromStringECDSA(need("HEDERA_OPERATOR_KEY")));
const tx = new TransferTransaction();
let total = 0;
for (const [role, amt] of pairs) {
  const addr = book[role];
  if (typeof addr !== "string" || !/^0x[0-9a-fA-F]{40}$/.test(addr)) throw new Error(`unknown role ${role}`);
  const h = Number(amt);
  if (!(h > 0 && h <= 100)) throw new Error(`amount for ${role} must be in (0,100]`);
  tx.addHbarTransfer(AccountId.fromEvmAddress(0, 0, addr), new Hbar(h));
  total += h;
}
tx.addHbarTransfer(need("HEDERA_OPERATOR_ID"), new Hbar(-total));
const res = await tx.execute(client);
const rx = await res.getReceipt(client);
console.log("topup:", res.transactionId.toString(), rx.status.toString(), pairs.map((p) => p.join("=")).join(" "));
client.close();
