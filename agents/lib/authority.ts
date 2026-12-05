// Earned authority (spec 2.3): graduated, capped, revocable. It never grows from volume alone:
// only settled-on-time obligations with unrelated counterparties count, and only the owner can apply a change.
export type AuthorityPolicy = { baseTokens: number; stepTokens: number; maxTokens: number; relatedGroups: string[][] };
export type SettledDeal = { obligationId: string; buyerOrg: string; supplierOrg: string; outcome: string };

export const related = (p: AuthorityPolicy, a: string, b: string): boolean =>
  a === b || p.relatedGroups.some((g) => g.includes(a) && g.includes(b));

export function earnedLimit(p: AuthorityPolicy, deals: SettledDeal[]): { limitTokens: number; eligible: string[]; excluded: { obligationId: string; why: string }[] } {
  const eligible: string[] = [];
  const excluded: { obligationId: string; why: string }[] = [];
  const seen = new Set<string>();
  for (const d of deals) {
    if (seen.has(d.obligationId)) continue;
    seen.add(d.obligationId);
    if (d.outcome !== "PAID_ON_TIME") excluded.push({ obligationId: d.obligationId, why: `outcome ${d.outcome}` });
    else if (related(p, d.buyerOrg, d.supplierOrg)) excluded.push({ obligationId: d.obligationId, why: "related parties" });
    else eligible.push(d.obligationId);
  }
  return { limitTokens: Math.min(p.maxTokens, p.baseTokens + p.stepTokens * eligible.length), eligible, excluded };
}
