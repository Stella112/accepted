// Seller agent: registers its invoice on the ObligationRegistry, posts the invoice evidence
// (hashes + terms, never the document) to HCS, and signs the maximum approved discount (DiscountCap).
import type { Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet } from "../../scripts/deploy/common.js";
import { signAndPublish, type Published } from "../lib/hcs.js";
import { buyerRef, docHash, orgId, poLineId, receiptKey, termsHash, type Invoice } from "../lib/match.js";

const ROLE = "seller";

export class SellerAgent {
  readonly w = wallet("AGENT_PK_SELLER");
  private cfg = readConfig();
  private regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;

  get address(): Hex {
    return this.w.account.address;
  }

  obligationIdFor(inv: Invoice): Promise<Hex> {
    return publicClient.readContract({
      address: this.cfg.registry, abi: this.regAbi, functionName: "obligationId",
      args: [orgId(inv.buyerOrg), orgId(inv.supplierOrg), buyerRef(inv.buyerOrg, inv.invoiceNumber, inv.supplierOrg)],
    }) as Promise<Hex>;
  }

  /** Register on-chain (level Authenticated) then publish INVOICE_ISSUED to HCS. */
  async issue(inv: Invoice): Promise<{ id: Hex; registerTx: Hex; hcs: Published }> {
    const due = BigInt(Math.floor(Date.parse(inv.dueDate) / 1000));
    const lines = inv.lines.map((l) => poLineId(inv.buyerOrg, inv.poNumber, l.line));
    const qtys = inv.lines.map((l) => BigInt(l.qty));
    const recs = inv.receiptIds.map((r) => receiptKey(inv.buyerOrg, r));
    const registerTx = await this.w.writeContract({
      address: this.cfg.registry, abi: this.regAbi, functionName: "register",
      args: [orgId(inv.buyerOrg), orgId(inv.supplierOrg), buyerRef(inv.buyerOrg, inv.invoiceNumber, inv.supplierOrg), termsHash(inv), BigInt(inv.amount), due, lines, qtys, recs],
      gas: 900_000n,
    });
    await mined(registerTx, `seller register ${inv.invoiceNumber}`);
    const id = await this.obligationIdFor(inv);
    const hcs = await signAndPublish(this.w.account, ROLE, "invoice", "INVOICE_ISSUED", {
      obligationId: id,
      invoiceNumber: inv.invoiceNumber,
      poNumber: inv.poNumber,
      buyerOrg: inv.buyerOrg,
      supplierOrg: inv.supplierOrg,
      amount: inv.amount,
      currency: inv.currency,
      dueDate: inv.dueDate,
      version: inv.version,
      maxDiscountBps: inv.maxDiscountBps,
      termsHash: termsHash(inv),
      documentHash: docHash(inv),
      registerTx,
    });
    return { id, registerTx, hcs };
  }

  /** Seller's signed maximum approved discount for one lender's PolicyGuard (EIP-712 DiscountCap). */
  signDiscountCap(guard: Hex, obligationId: Hex, maxDiscountBps: number): Promise<Hex> {
    return this.w.signTypedData({
      domain: { name: "AcceptedPolicyGuard", version: "1", chainId: 296, verifyingContract: guard },
      types: { DiscountCap: [{ name: "obligationId", type: "bytes32" }, { name: "maxDiscountBps", type: "uint16" }] },
      primaryType: "DiscountCap",
      message: { obligationId, maxDiscountBps },
    });
  }
}
