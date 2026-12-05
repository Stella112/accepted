// Browser-side readers. HCS: mirror node REST (chunk reassembly + envelope signature check, same rules as
// agents/lib/mirror.ts). Chain: Collection.arms(id) via the Hedera JSON-RPC relay.
import { createPublicClient, http, parseAbi, verifyMessage, type Hex } from "viem";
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
