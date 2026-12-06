// Read-only live ENS snapshot for the dashboard (GET /api/ens). Resolves on Sepolia ENSv2 at request time
// through the same readers the agents use; nothing here is hard-coded except which record keys to ask for.
import { createPublicClient } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { addEnsContracts } from "@ensdomains/ensjs";
import { sepoliaTransport } from "../../scripts/phase0/env.js";
import { ENS_NAME, PAYOUT_KEY, mandateKey } from "./ens.js";
import { slaKey } from "./sla.js";
import { AGENTS, agentName, ensip25Key } from "./identity.js";
import erc8004 from "../../config/erc8004.hedera.json" with { type: "json" };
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
  agents: { role: string; name: string; configuredAddress: string; records: Record<string, string | null>; ensip25?: { key: string; agentId: string; registry: string; verified: boolean } }[];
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
      const agentId = (erc8004.agents as Record<string, { agentId: string }>)[a.role]?.agentId;
      const regKey = agentId ? ensip25Key(erc8004.registry, erc8004.chainId, agentId) : undefined;
      const keys = [...AGENT_KEYS, "agent-context", "agent-endpoint[web]", ...(regKey ? [regKey] : [])];
      const vals = await Promise.all(keys.map((k) => text(n, k)));
      const records = Object.fromEntries(keys.map((k, i) => [k, vals[i]]));
      // ENSIP-25 verification: the agent-registration record for (registry, agentId) must be non-empty.
      const ensip25 = regKey ? { key: regKey, agentId: agentId!, registry: erc8004.agentRegistry, verified: !!records[regKey] } : undefined;
      return { role: a.role, name: n, configuredAddress: a.address, records, ensip25 };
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
