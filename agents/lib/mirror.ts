// Mirror-node reader: fetches topic messages, reassembles chunked messages, parses envelopes,
// and verifies each envelope's EVM signature. Unsigned/invalid messages are returned flagged, never trusted.
import { verifyMessage, type Hex } from "viem";
import { MIRROR } from "../../scripts/phase0/env.js";
import { envelopeDigest, type Envelope } from "./hcs.js";

type RawMsg = {
  consensus_timestamp: string;
  sequence_number: number;
  message: string;
  payer_account_id: string;
  chunk_info?: { initial_transaction_id: { account_id: string; transaction_valid_start: string; nonce?: number }; number: number; total: number } | null;
};

export type TopicEntry = {
  seq: number; // first chunk's sequence number
  consensusTimestamp: string; // last chunk's (message complete)
  payer: string;
  envelope?: Envelope;
  signatureValid: boolean;
  error?: string;
};

async function getJson<T>(url: string): Promise<T> {
  for (let i = 0; ; i++) {
    const r = await fetch(url);
    if (r.ok) return (await r.json()) as T;
    if (i >= 4) throw new Error(`mirror ${r.status} ${url}`);
    await new Promise((res) => setTimeout(res, 1500 * (i + 1)));
  }
}

export async function readTopic(topicId: string, fromSeq = 1): Promise<TopicEntry[]> {
  const raws: RawMsg[] = [];
  let next: string | null = `/api/v1/topics/${topicId}/messages?limit=100&order=asc&sequencenumber=gte:${fromSeq}`;
  const base = MIRROR.replace(/\/api\/v1$/, "");
  while (next) {
    const page: { messages: RawMsg[]; links: { next: string | null } } = await getJson(base + next);
    raws.push(...page.messages);
    next = page.links.next;
  }
  // reassemble chunks by initial transaction id
  const groups = new Map<string, RawMsg[]>();
  for (const m of raws) {
    const ci = m.chunk_info;
    const key = ci && ci.total > 1 ? `${ci.initial_transaction_id.account_id}@${ci.initial_transaction_id.transaction_valid_start}` : `single:${m.sequence_number}`;
    groups.set(key, [...(groups.get(key) ?? []), m]);
  }
  const out: TopicEntry[] = [];
  for (const parts of groups.values()) {
    parts.sort((a, b) => (a.chunk_info?.number ?? 1) - (b.chunk_info?.number ?? 1));
    const total = parts[0].chunk_info?.total ?? 1;
    const entry: TopicEntry = { seq: parts[0].sequence_number, consensusTimestamp: parts[parts.length - 1].consensus_timestamp, payer: parts[0].payer_account_id, signatureValid: false };
    if (parts.length < total) {
      entry.error = `incomplete: ${parts.length}/${total} chunks`;
      out.push(entry);
      continue;
    }
    try {
      const text = Buffer.concat(parts.map((p) => Buffer.from(p.message, "base64"))).toString("utf8");
      const env = JSON.parse(text) as Envelope;
      entry.envelope = env;
      const { sig, ...unsigned } = env;
      entry.signatureValid = await verifyMessage({ address: env.agent, message: { raw: envelopeDigest(unsigned) }, signature: sig as Hex });
    } catch (e) {
      entry.error = (e as Error).message;
    }
    out.push(entry);
  }
  return out.sort((a, b) => a.seq - b.seq);
}

/** Poll until a message with `seq` is visible on the mirror (HCS -> mirror lag is a few seconds). */
export async function waitForSeq(topicId: string, seq: number, timeoutMs = 60_000): Promise<TopicEntry> {
  const t0 = Date.now();
  while (Date.now() - t0 < timeoutMs) {
    const e = (await readTopic(topicId, seq)).find((x) => x.seq === seq);
    if (e && !e.error) return e;
    await new Promise((r) => setTimeout(r, 3000));
  }
  throw new Error(`seq ${seq} on ${topicId} not on mirror after ${timeoutMs}ms`);
}
