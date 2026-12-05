import { describe, expect, it } from "vitest";
import { privateKeyToAccount, generatePrivateKey } from "viem/accounts";
import { slaCredit, uptimeDomain, uptimeTypes, verifyUptime, type SlaTerms } from "./sla.js";

const terms: SlaTerms = { v: 1, provider: "cloudco", customer: "sunrise-supplier", monthlyFee: "10000000000", targetBps: 9990, tiers: [{ belowBps: 9990, creditBps: 1000 }, { belowBps: 9900, creditBps: 2500 }], providerSigner: "0x0000000000000000000000000000000000000001" };

describe("sla credit", () => {
  it("no credit when target met", () => expect(slaCredit(terms, 9995).credit).toBe(0n));
  it("first tier", () => expect(slaCredit(terms, 9950).credit).toBe(1_000_000_000n));
  it("deepest tier wins", () => expect(slaCredit(terms, 9800).creditBps).toBe(2500));
  it("verifies the provider's signed uptime record and rejects a forged one", async () => {
    const p = privateKeyToAccount(generatePrivateKey());
    const rec = { provider: "cloudco", customer: "sunrise-supplier", period: "2026-11", uptimeBps: 9950 };
    const sig = await p.signTypedData({ domain: uptimeDomain, types: uptimeTypes, primaryType: "UptimeRecord", message: rec });
    expect(await verifyUptime(rec, sig, p.address)).toBe(true);
    expect(await verifyUptime({ ...rec, uptimeBps: 9000 }, sig, p.address)).toBe(false);
  });
});
