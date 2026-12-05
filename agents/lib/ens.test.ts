import { describe, expect, it } from "vitest";
import { checkMandate, MandateSchema, type Mandate } from "./ens.js";

const m: Mandate = MandateSchema.parse({ v: 1, buyerOrg: "acme-buyer", spendCap: "30000000000", vendors: ["sunrise-supplier"], categories: ["packaging"], expiry: "2026-12-31" });
const inv = { buyerOrg: "acme-buyer", supplierOrg: "sunrise-supplier", amount: "10000000000", category: "packaging" };
const failed = (c: ReturnType<typeof checkMandate>) => c.filter((x) => !x.ok).map((x) => x.name);
const NOW = new Date("2026-12-05T12:00:00Z");

describe("ENS mandate check", () => {
  it("passes a compliant invoice", () => expect(failed(checkMandate(m, inv, NOW))).toEqual([]));
  it("rejects an unlisted vendor", () => expect(failed(checkMandate(m, { ...inv, supplierOrg: "shady-co" }, NOW))).toEqual(["mandate-vendor"]));
  it("rejects above the spend cap", () => expect(failed(checkMandate(m, { ...inv, amount: "30000000001" }, NOW))).toEqual(["mandate-spend-cap"]));
  it("rejects a disallowed or missing category", () => {
    expect(failed(checkMandate(m, { ...inv, category: "electronics" }, NOW))).toEqual(["mandate-category"]);
    expect(failed(checkMandate(m, { ...inv, category: undefined }, NOW))).toEqual(["mandate-category"]);
  });
  it("rejects after expiry and for another buyer", () => {
    expect(failed(checkMandate(m, inv, new Date("2027-01-02")))).toEqual(["mandate-expiry"]);
    expect(failed(checkMandate(m, { ...inv, buyerOrg: "globex" }, NOW))).toEqual(["mandate-buyer"]);
  });
  it("schema rejects a malformed record", () => expect(() => MandateSchema.parse({ v: 1, buyerOrg: "x", spendCap: "10.5", vendors: [], categories: [], expiry: "" })).toThrow());
});
