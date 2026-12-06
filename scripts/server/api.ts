// Public "Try it" API + x402 /verify for Accepted (runs on the builder's VPS behind Caddy).
//   POST /api/try       body = TryInput (agents/lib/flow.ts) -> { jobId }    queued, run one at a time
//   GET  /api/jobs/:id  -> { status, position, log[], result?, error? }
//   GET  /api/status    -> queue length, jobs left today, underwriter runway
//   GET  /verify/:id    -> x402-paid (0.1 HBAR to the underwriter); each payment is a signed LEDGER_REVENUE row on HCS,
//                          tagged "external" unless the payer is one of the builder's accounts.
// Limits: one job at a time, queue <= QUEUE_MAX; per-IP and per-day caps are OFF by default (set TRY_PER_IP_HOUR / TRY_PER_DAY to re-enable),
// invoice face <= 30k tUSD, and the agent's own runway SHUTDOWN stops new jobs.
// Run: npx tsx scripts/server/api.ts   (env: API_PORT=8410 VERIFY_PORT=8411 TRY_PER_IP_HOUR=3 TRY_PER_DAY=25)
import { createServer, type IncomingMessage, type ServerResponse } from "node:http";
import { randomBytes } from "node:crypto";
import { format } from "node:util";
import { need } from "../phase0/env.js";
import { wallet } from "../deploy/common.js";
import { parseSlaInput, parseTryInput, runInvoice, runSla, type SlaInput, type TryInput, type TryResult } from "../../agents/lib/flow.js";
import { accountIdOf, startPaidServer, type Settlement } from "../../agents/lib/x402.js";
import { verifyRoute } from "../../agents/underwriter/server.js";
import { recordLedger } from "../../agents/lib/ledger.js";
import { runwayStatus } from "../../agents/lib/runway.js";
import { ensSnapshot } from "../../agents/lib/ens-snapshot.js";
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };

const envInt = (k: string, d: number) => Number((process.env[k] ?? "").split("#")[0].trim() || d);
const API_PORT = envInt("API_PORT", 8410), VERIFY_PORT = envInt("VERIFY_PORT", 8411);
const PER_IP_HOUR = envInt("TRY_PER_IP_HOUR", 1_000_000), PER_DAY = envInt("TRY_PER_DAY", 1_000_000), QUEUE_MAX = 20, LOG_MAX = 200;

type Job = { id: string; status: "queued" | "running" | "done" | "failed"; input: TryInput | SlaInput; log: string[]; result?: TryResult; error?: string; createdAt: number };
const jobs = new Map<string, Job>();
const queue: Job[] = [];
const byIp = new Map<string, number[]>();
let today = new Date().toISOString().slice(0, 10), todayCount = 0;
let running = false;

// The mirror node occasionally fails a lookup; retry so a transient outage can't crash-loop the service.
const retry = async <T,>(f: () => Promise<T>, n = 6): Promise<T> => { for (let i = 1; ; i++) { try { return await f(); } catch (e) { if (i >= n) throw e; await new Promise((r) => setTimeout(r, 2000 * i)); } } };
const uwId = await retry(() => accountIdOf(accounts.underwriter));
const builderIds = new Set<string>([need("HEDERA_OPERATOR_ID"), ...(await Promise.all(Object.entries(accounts).filter(([k]) => !k.startsWith("_")).map(([, a]) => accountIdOf(a).catch(() => ""))))].filter(Boolean));

async function pump() {
  if (running) return;
  const job = queue.shift();
  if (!job) return;
  running = true;
  job.status = "running";
  // agents log with console.log; jobs run one at a time, so capture it into this job's log
  const orig = console.log;
  console.log = (...a: unknown[]) => { orig(...a); const line = format(...a); if (job.log.length < LOG_MAX) job.log.push(line); };
  try {
    job.result = "kind" in job.input ? await runSla(job.input, job.id) : await runInvoice(job.input, job.id);
    job.status = "done";
  } catch (e) {
    job.error = (e as Error).message.split("\n")[0].slice(0, 300);
    job.status = "failed";
    orig(`[job ${job.id}] failed:`, e);
  } finally {
    console.log = orig;
    running = false;
    void pump();
  }
}

const send = (res: ServerResponse, status: number, body: unknown) => {
  res.writeHead(status, { "Content-Type": "application/json", "Cache-Control": "no-store" });
  res.end(JSON.stringify(body, (_k, v) => (typeof v === "bigint" ? v.toString() : v)));
};
const clientIp = (req: IncomingMessage) => String(req.headers["x-forwarded-for"] ?? req.socket.remoteAddress ?? "?").split(",")[0].trim();
const readBody = (req: IncomingMessage) => new Promise<string>((ok, bad) => { let s = ""; req.on("data", (c) => { s += c; if (s.length > 10_000) { bad(new Error("body too large")); req.destroy(); } }); req.on("end", () => ok(s)); });

createServer(async (req, res) => {
  try {
    const url = new URL(req.url ?? "/", "http://x");
    if (req.method === "GET" && url.pathname === "/api/status") {
      const rw = await runwayStatus(uwId).catch(() => undefined);
      return send(res, 200, { queue: queue.length, running, jobsLeftToday: Math.max(0, PER_DAY - todayCount), perIpPerHour: PER_IP_HOUR, runway: rw, verifyPriceHbar: 0.1, underwriterAccount: uwId });
    }
    if (req.method === "GET" && url.pathname === "/api/ens") return send(res, 200, await ensSnapshot()); // live Sepolia ENSv2 resolution, cached 60 s
    if (req.method === "GET" && url.pathname.startsWith("/api/jobs/")) {
      const job = jobs.get(url.pathname.split("/").pop() ?? "");
      if (!job) return send(res, 404, { error: "no such job" });
      return send(res, 200, { id: job.id, status: job.status, position: job.status === "queued" ? queue.indexOf(job) + 1 : 0, input: job.input, log: job.log, result: job.result, error: job.error });
    }
    if (req.method === "POST" && url.pathname === "/api/try") {
      const raw = JSON.parse((await readBody(req)) || "{}") as { kind?: string };
      const input = raw.kind === "sla" ? parseSlaInput(raw) : parseTryInput(raw);
      if (typeof input === "string") return send(res, 400, { error: input });
      const d = new Date().toISOString().slice(0, 10);
      if (d !== today) { today = d; todayCount = 0; }
      if (todayCount >= PER_DAY) return send(res, 429, { error: `daily limit of ${PER_DAY} live runs reached; the dashboard still shows every past run` });
      if (queue.length >= QUEUE_MAX) return send(res, 429, { error: "queue is full, try again in a few minutes" });
      const ip = clientIp(req), hourAgo = Date.now() - 3_600_000;
      const recent = (byIp.get(ip) ?? []).filter((t) => t > hourAgo);
      if (recent.length >= PER_IP_HOUR) return send(res, 429, { error: `limit of ${PER_IP_HOUR} runs per hour per visitor` });
      const rw = await runwayStatus(uwId).catch(() => undefined);
      if (rw?.status === "SHUTDOWN") return send(res, 503, { error: "the underwriter's HBAR runway is in SHUTDOWN: it stops taking new invoices (graceful shutdown)" });
      byIp.set(ip, [...recent, Date.now()]);
      todayCount++;
      const job: Job = { id: randomBytes(4).toString("hex").toUpperCase(), status: "queued", input, log: [], createdAt: Date.now() };
      jobs.set(job.id, job);
      queue.push(job);
      void pump();
      return send(res, 202, { jobId: job.id, position: queue.indexOf(job) + 1 });
    }
    send(res, 404, { error: "not found" });
  } catch (e) {
    send(res, 400, { error: (e as Error).message.slice(0, 200) });
  }
}).listen(API_PORT, "127.0.0.1", () => console.log(`[api] http://127.0.0.1:${API_PORT}  (per IP/hour ${PER_IP_HOUR}, per day ${PER_DAY})`));

// x402: paid verification. Revenue goes to the underwriter's own account; payer tagged external vs builder-owned.
const uw = wallet("AGENT_PK_UNDERWRITER");
await startPaidServer(VERIFY_PORT, [verifyRoute(uwId, 10_000_000n)], async (s: Settlement) => {
  const tag = s.payer && !builderIds.has(s.payer) ? "external" : "builder-owned";
  const p = await recordLedger(uw.account, { kind: "REVENUE", source: "x402:verify", amount: s.amountTinybars, asset: "HBAR(tinybar)", counterparty: s.payer ?? "unknown", counterpartyTag: tag, tx: s.transaction, ref: { path: s.path, facilitator: s.facilitator } });
  console.log(`[x402] /verify paid by ${s.payer} (${tag}) tx ${s.transaction} -> ledger seq ${p.seq}`);
});
console.log(`[x402] verify on 127.0.0.1:${VERIFY_PORT}; builder accounts: ${[...builderIds].join(", ")}`);
