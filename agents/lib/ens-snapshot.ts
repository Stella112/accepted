// Read-only live ENS snapshot for the dashboard (GET /api/ens). Resolves on Sepolia ENSv2 at request time
// through the same readers the agents use; nothing here is hard-coded except which record keys to ask for.
import { createPublicClient } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { addEnsContracts } from "@ensdomains/ensjs";
import { sepoliaTransport } from "../../scripts/phase0/env.js";
import { ENS_NAME, PAYOUT_KEY, mandateKey } from "./ens.js";
import { slaKey } from "./sla.js";
import { AGENTS, agentName } from "./identity.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const c = createPublicClient({ chain: addEnsContracts(sepolia), transport: sepoliaTransport() });
const text = (name: string, key: string) => c.getEnsText({ name: normalize(name), key }).catch(() => null);
const AGENT_KEYS = ["description", "accepted.role", "accepted.evm", "accepted.capabilities", "accepted.endpoint", "accepted.hcs", "accepted.owner"];
const ORGS = ["acme-buyer", "globex", "globex-us", "globex-eu", "cloudco"];

export type EnsSnapshot = {
  name: string; resolver: string; resolvedAt: string; chain: "sepolia";
  payout: { value: string | null; source: string };
  mandates: { org: string; source: string; raw: string | null; parsed?: unknown }[];
  sla: { provider: string; source: string; raw: string | null; parsed?: unknown }[];
  agents: { role: string; name: string; configuredAddress: string; records: Record<string, string | null> }[];
};

let cache: { at: number; v: EnsSnapshot } | undefined;
export async function ensSnapshot(): Promise<EnsSnapshot> {
  if (cache && Date.now() - cache.at < 60_000) return cache.v;
  const parse = (raw: string | null) => { try { return raw ? JSON.parse(raw) : undefined; } catch { return undefined; } };
  const [payout, mandates, sla, agents] = await Promise.all([
    text(ENS_NAME, PAYOUT_KEY),
    Promise.all(ORGS.map(async (org) => { const raw = await text(ENS_NAME, mandateKey(org)); return { org, source: `ens:${ENS_NAME}#${mandateKey(org)}`, raw, parsed: parse(raw) }; })),
    Promise.all(["cloudco"].map(async (p) => { const raw = await text(ENS_NAME, slaKey(p)); return { provider: p, source: `ens:${ENS_NAME}#${slaKey(p)}`, raw, parsed: parse(raw) }; })),
    Promise.all(AGENTS.map(async (a) => {
      const n = agentName(a.role);
      const vals = await Promise.all(AGENT_KEYS.map((k) => text(n, k)));
      return { role: a.role, name: n, configuredAddress: a.address, records: Object.fromEntries(AGENT_KEYS.map((k, i) => [k, vals[i]])) };
    })),
  ]);
  const v: EnsSnapshot = {
    name: ENS_NAME, resolver: ens.resolver, resolvedAt: new Date().toISOString(), chain: "sepolia",
    payout: { value: payout, source: `ens:${ENS_NAME}#${PAYOUT_KEY}` },
    mandates: mandates.filter((m) => m.raw), sla, agents,
  };
  cache = { at: Date.now(), v };
  return v;
}
