import { describe, expect, it } from "vitest";
import { earnedLimit, type AuthorityPolicy } from "./authority.js";

const p: AuthorityPolicy = { baseTokens: 30000, stepTokens: 2500, maxTokens: 35000, relatedGroups: [["a", "a-sub"]] };
const d = (id: string, buyer: string, supplier: string, outcome = "PAID_ON_TIME") => ({ obligationId: id, buyerOrg: buyer, supplierOrg: supplier, outcome });

describe("earned authority", () => {
  it("counts only on-time deals with unrelated parties", () => {
    const r = earnedLimit(p, [d("1", "a", "s"), d("2", "a", "s", "PAID_LATE"), d("3", "a-sub", "a"), d("1", "a", "s")]);
    expect(r.eligible).toEqual(["1"]);
    expect(r.limitTokens).toBe(32500);
    expect(r.excluded.map((x) => x.why)).toEqual(["outcome PAID_LATE", "related parties"]);
  });
  it("is capped", () => expect(earnedLimit(p, ["1", "2", "3"].map((i) => d(i, "a", "s"))).limitTokens).toBe(35000));
  it("no history -> base", () => expect(earnedLimit(p, []).limitTokens).toBe(30000));
});
