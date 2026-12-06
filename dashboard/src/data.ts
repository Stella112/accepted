// Browser-side readers. HCS: mirror node REST (chunk reassembly + envelope signature check, same rules as
// agents/lib/mirror.ts). Chain: Collection.arms(id) via the Hedera JSON-RPC relay.
import { createPublicClient, http, keccak256, parseAbi, toHex, verifyMessage, type Hex } from "viem";
import { hashJson } from "../../agents/lib/canonical.ts";
import hcs from "../../config/hcs.json";
import hedera from "../../config/hedera.json";

export const MIRROR = "https://testnet.mirrornode.hedera.com";
export const RPC = "https://testnet.hashio.io/api";
export const topics = hcs.topics as Record<string, string>;
export const cfg = hedera;

export type Envelope = { v: 1; type: string; role: string; agent: Hex; ts: string; body: Record<string, unknown>; sig: Hex };
export type Entry = { topic: string; kind: string; seq: number; consensusTimestamp: string; payer: string; env?: Envelope; sigOk: boolean; error?: string };

type RawMsg = { consensus_timestamp: string; sequence_number: number; message: string; payer_account_id: string; chunk_info?: { initial_transaction_id: { account_id: string; transaction_valid_start: string }; number: number; total: number } | null };

const b64 = (s: string) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0));

export async function readTopic(kind: string, topicId: string): Promise<Entry[]> {
  const raws: RawMsg[] = [];
  let next: string | null = `/api/v1/topics/${topicId}/messages?limit=100&order=asc`;
  while (next) {
    const r = await fetch(MIRROR + next);
    if (!r.ok) throw new Error(`mirror ${r.status}`);
    const page = (await r.json()) as { messages: RawMsg[]; links: { next: string | null } };
    raws.push(...page.messages);
    next = page.links.next;
  }
  const groups = new Map<string, RawMsg[]>();
  for (const m of raws) {
    const ci = m.chunk_info;
    const key = ci && ci.total > 1 ? `${ci.initial_transaction_id.account_id}@${ci.initial_transaction_id.transaction_valid_start}` : `s:${m.sequence_number}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: Entry[] = [];
  for (const parts of groups.values()) {
    parts.sort((a, b) => (a.chunk_info?.number ?? 1) - (b.chunk_info?.number ?? 1));
    const e: Entry = { topic: topicId, kind, seq: parts[0].sequence_number, consensusTimestamp: parts[parts.length - 1].consensus_timestamp, payer: parts[0].payer_account_id, sigOk: false };
    const total = parts[0].chunk_info?.total ?? 1;
    if (parts.length < total) { e.error = `incomplete ${parts.length}/${total}`; out.push(e); continue; }
    try {
      const bytes = parts.flatMap((p) => Array.from(b64(p.message)));
      const env = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes))) as Envelope;
      e.env = env;
      const { sig, ...unsigned } = env;
      e.sigOk = await verifyMessage({ address: env.agent, message: { raw: hashJson(unsigned) }, signature: sig });
    } catch (err) { e.error = (err as Error).message; }
    out.push(e);
  }
  return out.sort((a, b) => a.seq - b.seq);
}

export async function readAll(): Promise<Entry[]> {
  const lists = await Promise.all(Object.entries(topics).map(([k, id]) => readTopic(k, id).catch(() => [] as Entry[])));
  return lists.flat();
}

const client = createPublicClient({ transport: http(RPC) });
const collAbi = parseAbi(["function arms(bytes32) view returns (address pool, uint256 advance, uint8 status, uint64 scheduledFor, address scheduleAddress, uint8 retries)"]);
// Collection was redeployed (v1..v4); obligations armed on a retired one still settle there, so check all.
const retired = Object.values(import.meta.glob("../../config/hedera.phase2-retired-*.json", { eager: true, import: "default" })) as { phase2?: { collection?: string } }[];
const collections = [cfg.phase2!.collection, ...retired.map((r) => r.phase2?.collection)].filter((c): c is string => !!c);
export async function collectionStatus(id: Hex): Promise<string> {
  try {
    const st = await Promise.all(collections.map((address) => client.readContract({ address: address as Hex, abi: collAbi, functionName: "arms", args: [id] }).then((a) => Number(a[2]))));
    const best = Math.max(...st);
    const where = best > 0 && st.indexOf(best) > 0 ? " (retired Collection)" : "";
    return (["not armed", "armed (scheduled)", "collected"][best] ?? "?") + where;
  } catch { return "n/a (RPC)"; }
}

export const hashscanTx = (h: string) => `https://hashscan.io/testnet/transaction/${h}`;
export const hashscanContract = (a: string) => `https://hashscan.io/testnet/contract/${a}`;
export const hashscanTopic = (t: string) => `https://hashscan.io/testnet/topic/${t}`;
export const mirrorMsg = (t: string, seq: number) => `${MIRROR}/api/v1/topics/${t}/messages/${seq}`;
export const tusd = (v: unknown) => (v === undefined || v === null || v === "" ? "" : (Number(BigInt(String(v))) / 1e6).toLocaleString("en-US", { maximumFractionDigits: 2 }));

// Live financing state of the CURRENT underwriter and competing-lender pools (v4 contracts).
const poolAbi = parseAbi([
  "function cash() view returns (uint256)",
  "function totalDiscountEarned() view returns (uint256)",
  "function totalLateFeesEarned() view returns (uint256)",
  "function totalEarlyDiscountGiven() view returns (uint256)",
]);
const guardAbi = parseAbi([
  "function outstanding() view returns (uint256)",
  "function defaultGroupCap() view returns (uint256)",
  "function reserveBps() view returns (uint16)",
  "function ownerThreshold() view returns (uint256)",
  "function agentLimit(address) view returns (uint256)",
  "function exposure(bytes32) view returns (uint256)",
]);
export type PoolState = { cash: bigint; outstanding: bigint; discountEarned: bigint; lateFees: bigint; earlyGiven: bigint; groupCap: bigint; reserveBps: number; ownerThreshold: bigint; agentLimit: bigint };
export async function readPool(which: "underwriter" | "competing-lender"): Promise<PoolState> {
  const p = cfg.phase2!.pools[which] as { pool: Hex; guard: Hex; agent: Hex };
  const r = <T,>(address: Hex, abi: typeof poolAbi | typeof guardAbi, functionName: string, args: unknown[] = []) => client.readContract({ address, abi, functionName, args } as never) as Promise<T>;
  const [cash, discountEarned, lateFees, earlyGiven, outstanding, groupCap, reserveBps, ownerThreshold, agentLimit] = await Promise.all([
    r<bigint>(p.pool, poolAbi, "cash"), r<bigint>(p.pool, poolAbi, "totalDiscountEarned"), r<bigint>(p.pool, poolAbi, "totalLateFeesEarned"),
    r<bigint>(p.pool, poolAbi, "totalEarlyDiscountGiven"), r<bigint>(p.guard, guardAbi, "outstanding"), r<bigint>(p.guard, guardAbi, "defaultGroupCap"),
    r<number>(p.guard, guardAbi, "reserveBps"), r<bigint>(p.guard, guardAbi, "ownerThreshold"), r<bigint>(p.guard, guardAbi, "agentLimit", [p.agent]),
  ]);
  return { cash, outstanding, discountEarned, lateFees, earlyGiven, groupCap, reserveBps: Number(reserveBps), ownerThreshold, agentLimit };
}

// Outstanding advance per economic group (PolicyGuard.exposure(orgId)), orgId = keccak256("org:<name>") as in agents/lib/match.ts.
export async function readExposure(orgs: string[]): Promise<Record<string, bigint>> {
  const guard = (cfg.phase2!.pools.underwriter as { guard: Hex }).guard;
  const vals = await Promise.all(orgs.map((o) => client.readContract({ address: guard, abi: guardAbi, functionName: "exposure", args: [keccak256(toHex(`org:${o}`))] } as never) as Promise<bigint>));
  return Object.fromEntries(orgs.map((o, i) => [o, vals[i]]));
}

// ObligationExtensions (standalone module, Hedera testnet; scripts/demo/extensions.ts). Live state only.
import extCfg from "../../config/extensions.hedera.json";
export const extensions = extCfg as { address: Hex; deployTx: Hex; verifier: Hex; runs: { at: string; obligationId: Hex; invoiceNumber: string; steps: { step: string; result: string; tx?: Hex; detail?: string }[] }[] };
const extAbi = parseAbi([
  "function authority(bytes32) view returns (address agent, address payout, bytes32 mandateHash, uint32 version, uint256 capacity, uint64 validUntil, bytes32 sourceBlockHash)",
  "function minMandateVersion(bytes32) view returns (uint32)",
  "function isAuthorized(bytes32,address) view returns (bool)",
  "function committed(bytes32) view returns (uint256)",
  "function available(bytes32) view returns (uint256)",
  "function assignedFace(bytes32) view returns (uint256)",
  "function remainingFace(bytes32) view returns (uint256)",
  "function quoteCount() view returns (uint256)",
  "function frozen(bytes32) view returns (bool)",
  "function settled(bytes32) view returns (bool)",
  "function getAssignments(bytes32) view returns ((address lender, uint256 face, uint256 advance)[])",
]);
export type ExtState = {
  authority: { agent: Hex; payout: Hex; version: number; capacity: bigint; validUntil: bigint; sourceBlockHash: Hex };
  supplierAuthority: { agent: Hex; payout: Hex; version: number };
  minVersion: number; authorized: boolean; committed: bigint; available: bigint;
  assigned: bigint; remaining: bigint; quotes: bigint; frozen: boolean; settled: boolean;
  assignments: { lender: Hex; face: bigint; advance: bigint }[];
};
export async function readExtensions(): Promise<ExtState | undefined> {
  const run = extensions.runs?.at(-1);
  if (!run) return undefined;
  const r = <T,>(functionName: string, args: unknown[] = []) => client.readContract({ address: extensions.address, abi: extAbi, functionName, args } as never) as Promise<T>;
  const org = keccak256(toHex("org:acme-buyer")), sup = keccak256(toHex("org:sunrise-supplier")), id = run.obligationId;
  const [a, s, minVersion, committed, available, assigned, remaining, quotes, frozen, settled, assignments] = await Promise.all([
    r<readonly [Hex, Hex, Hex, number, bigint, bigint, Hex]>("authority", [org]), r<readonly [Hex, Hex, Hex, number, bigint, bigint, Hex]>("authority", [sup]),
    r<number>("minMandateVersion", [org]), r<bigint>("committed", [org]), r<bigint>("available", [org]), r<bigint>("assignedFace", [id]),
    r<bigint>("remainingFace", [id]), r<bigint>("quoteCount"), r<boolean>("frozen", [id]), r<boolean>("settled", [id]),
    r<readonly { lender: Hex; face: bigint; advance: bigint }[]>("getAssignments", [id]),
  ]);
  const authorized = await r<boolean>("isAuthorized", [org, a[0]]);
  return {
    authority: { agent: a[0], payout: a[1], version: Number(a[3]), capacity: a[4], validUntil: a[5], sourceBlockHash: a[6] },
    supplierAuthority: { agent: s[0], payout: s[1], version: Number(s[3]) },
    minVersion: Number(minVersion), authorized, committed, available, assigned, remaining, quotes, frozen, settled, assignments: [...assignments],
  };
}
