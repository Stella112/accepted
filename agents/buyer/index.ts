// Buyer agent: registers PO lines on-chain, signs delivery receipts (receiving key), runs the three-way
// match (invoice vs PO vs signed receipt, plus on-chain PO remaining / receipt reuse), then either signs an
// EIP-712 acceptance of the exact terms version and relays accept(), or publishes a rejection with reasons.
// Invoice-vs-mandate leg: spend cap, vendors, categories and expiry are read live from the buyer's ENS
// mandate record (accepted.mandate.<buyerOrg> on Sepolia), never hard-coded.
import type { Hex } from "viem";
import { artifact, mined, publicClient, readConfig, wallet } from "../../scripts/deploy/common.js";
import { signAndPublish, type Published } from "../lib/hcs.js";
import { checkMandate, readMandate } from "../lib/ens.js";
import { docHash, orgId, poLineId, receiptDigest, receiptKey, termsHash, threeWayMatch, type DeliveryReceipt, type Invoice, type MatchResult, type PurchaseOrder, type ReceiptBody } from "../lib/match.js";

const ROLE = "buyer";

export class BuyerAgent {
  readonly w = wallet("AGENT_PK_BUYER");
  private cfg = readConfig();
  private regAbi = artifact("ObligationRegistry.sol", "ObligationRegistry").abi;

  get address(): Hex {
    return this.w.account.address;
  }

  async registerPo(po: PurchaseOrder): Promise<Published> {
    const txs: Hex[] = [];
    for (const l of po.lines) {
      const h = await this.w.writeContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "registerPoLine", args: [orgId(po.buyerOrg), poLineId(po.buyerOrg, po.poNumber, l.line), BigInt(l.qty)], gas: 200_000n });
      await mined(h, `buyer registerPoLine ${po.poNumber}#${l.line}`);
      txs.push(h);
    }
    return signAndPublish(this.w.account, ROLE, "acceptance", "PO_REGISTERED", { poNumber: po.poNumber, buyerOrg: po.buyerOrg, supplierOrg: po.supplierOrg, documentHash: docHash(po), lines: po.lines.length, txs });
  }

  /** The buyer's receiving dock signs what actually arrived. */
  async signReceipt(body: Omit<ReceiptBody, "receiver">): Promise<DeliveryReceipt> {
    const full: ReceiptBody = { ...body, receiver: this.address };
    return { ...full, sig: await this.w.account.signMessage({ message: { raw: receiptDigest(full) } }) };
  }

  private async onchainContext(inv: Invoice, po: PurchaseOrder) {
    const poLines: Record<string, { capacity: bigint; consumed: bigint }> = {};
    for (const l of inv.lines) {
      const id = poLineId(po.buyerOrg, po.poNumber, l.line);
      const [capacity, consumed, owner] = await Promise.all([
        publicClient.readContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "poCapacity", args: [id] }) as Promise<bigint>,
        publicClient.readContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "poConsumed", args: [id] }) as Promise<bigint>,
        publicClient.readContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "poOwner", args: [id] }) as Promise<Hex>,
      ]);
      if (owner !== `0x${"0".repeat(64)}`) poLines[id] = { capacity, consumed };
    }
    const receiptUsed: Record<string, boolean> = {};
    for (const r of inv.receiptIds) {
      const k = receiptKey(po.buyerOrg, r);
      receiptUsed[k] = (await publicClient.readContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "receiptUsed", args: [k] })) as boolean;
    }
    return { poLines, receiptUsed };
  }

  async review(obligationId: Hex, inv: Invoice, po: PurchaseOrder, receipts: DeliveryReceipt[]): Promise<{ match: MatchResult; hcs: Published; acceptTx?: Hex }> {
    const base = await threeWayMatch(inv, po, receipts, this.address, await this.onchainContext(inv, po));
    const { mandate, source: mandateSource } = await readMandate(inv.buyerOrg);
    const mchecks = checkMandate(mandate, inv);
    const match: MatchResult = { ...base, ok: base.ok && mchecks.every((c) => c.ok), checks: [...mchecks, ...base.checks] };
    console.log(`buyer mandate from ${mandateSource}: ${mchecks.filter((c) => !c.ok).map((c) => c.name).join(",") || "all ok"}`);
    if (!match.ok) {
      const hcs = await signAndPublish(this.w.account, ROLE, "acceptance", "INVOICE_REJECTED", { obligationId, invoiceNumber: inv.invoiceNumber, termsHash: termsHash(inv), version: inv.version, invoiceValue: match.invoiceValue, poValueForLines: match.poValueForLines, mandateSource, checks: match.checks });
      return { match, hcs };
    }
    const o = (await publicClient.readContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "getObligation", args: [obligationId] })) as { termsHash: Hex; version: number; amount: bigint; dueDate: bigint; refsHash: Hex };
    if (o.termsHash !== termsHash(inv) || o.version !== inv.version) throw new Error("on-chain terms differ from the document under review; refusing to sign");
    const sig = await this.w.signTypedData({
      domain: { name: "AcceptedObligationRegistry", version: "1", chainId: 296, verifyingContract: this.cfg.registry },
      types: { Acceptance: [{ name: "obligationId", type: "bytes32" }, { name: "termsHash", type: "bytes32" }, { name: "version", type: "uint32" }, { name: "amount", type: "uint256" }, { name: "dueDate", type: "uint64" }, { name: "refsHash", type: "bytes32" }] },
      primaryType: "Acceptance",
      message: { obligationId, termsHash: o.termsHash, version: o.version, amount: o.amount, dueDate: o.dueDate, refsHash: o.refsHash },
    });
    const acceptTx = await this.w.writeContract({ address: this.cfg.registry, abi: this.regAbi, functionName: "accept", args: [obligationId, o.termsHash, o.version, sig], gas: 600_000n });
    await mined(acceptTx, `buyer accept ${inv.invoiceNumber} (EIP-712)`);
    const hcs = await signAndPublish(this.w.account, ROLE, "acceptance", "INVOICE_ACCEPTED", { obligationId, invoiceNumber: inv.invoiceNumber, termsHash: o.termsHash, version: o.version, eip712Signature: sig, acceptTx, invoiceValue: match.invoiceValue, poValueForLines: match.poValueForLines, mandateSource, checks: match.checks });
    return { match, hcs, acceptTx };
  }

  /** Pay an obligation early at a financier-authorized discount (Collection.payEarly, C6). */
  async payEarly(id: Hex, discountBps: number, deadline: bigint, financierSig: Hex): Promise<Hex> {
    const p2 = readConfig().phase2!;
    const collAbi = artifact("Collection.sol", "Collection").abi;
    const h = await this.w.writeContract({ address: p2.collection, abi: collAbi, functionName: "payEarly", args: [id, discountBps, deadline, financierSig], gas: 600_000n });
    await mined(h, `buyer payEarly ${discountBps} bps`);
    return h;
  }

  async depositEscrow(buyerOrg: string, amount: bigint): Promise<Hex> {
    const p2 = this.cfg.phase2!;
    const tokAbi = artifact("TestToken.sol", "TestToken").abi;
    const collAbi = artifact("Collection.sol", "Collection").abi;
    const allowance = (await publicClient.readContract({ address: this.cfg.token, abi: tokAbi, functionName: "allowance", args: [this.address, p2.collection] })) as bigint;
    if (allowance < amount) await mined(await this.w.writeContract({ address: this.cfg.token, abi: tokAbi, functionName: "approve", args: [p2.collection, 10n ** 15n], gas: 200_000n }), "buyer approve Collection");
    const h = await this.w.writeContract({ address: p2.collection, abi: collAbi, functionName: "depositEscrow", args: [orgId(buyerOrg), amount], gas: 300_000n });
    await mined(h, `buyer depositEscrow ${amount}`);
    return h;
  }
}
