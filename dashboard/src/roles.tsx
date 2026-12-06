// Role-based product UI pieces: live ENS identity (GET /api/ens, resolved on Sepolia at request time),
// a guided "create an obligation" flow that drives the same POST /api/try job API as Live Lab, and a step
// timeline built from the real job log. Nothing here invents identities, balances or transactions.
import { useEffect, useState, type ReactNode } from "react";
import { hashscanTx } from "./data.ts";

export type EnsSnap = {
  name: string; resolver: string; resolvedAt: string;
  payout: { value: string | null; source: string };
  mandates: { org: string; source: string; raw: string | null; parsed?: { spendCap: string; vendors: string[]; categories: string[]; expiry: string } }[];
  sla: { provider: string; source: string; raw: string | null; parsed?: { monthlyFee: string; targetBps: number; tiers: { belowBps: number; creditBps: number }[] } }[];
  agents: { role: string; name: string; configuredAddress: string; records: Record<string, string | null>; ensip25?: { key: string; agentId: string; registry: string; verified: boolean } }[];
};
export const ensApp = (n: string) => `https://sepolia.app.ens.domains/${n}`;
const ext = { target: "_blank", rel: "noreferrer" } as const;
const t6 = (s?: string) => (s ? (Number(s) / 1e6).toLocaleString("en-US") : "—");

let ensPromise: Promise<EnsSnap> | undefined;
export function useEns(): { ens?: EnsSnap; err?: string } {
  const [s, setS] = useState<{ ens?: EnsSnap; err?: string }>({});
  useEffect(() => {
    ensPromise ??= fetch("/api/ens").then((r) => { if (!r.ok) throw new Error(`HTTP ${r.status}`); return r.json() as Promise<EnsSnap>; });
    ensPromise.then((ens) => setS({ ens }), (e: Error) => { ensPromise = undefined; setS({ err: e.message }); });
  }, []);
  return s;
}

export const EnsName = ({ n }: { n: string }) => <a className="ensn" href={ensApp(n)} {...ext} title="Open in the ENS app (Sepolia)">{n}</a>;
export const Resolved = ({ ens, err }: { ens?: EnsSnap; err?: string }) => (
  <div className="muted" style={{ fontSize: 12 }}>
    {ens ? <>✓ resolved live on Sepolia ENSv2 at {new Date(ens.resolvedAt).toLocaleTimeString()} · resolver <a href={`https://sepolia.etherscan.io/address/${ens.resolver}`} {...ext}>{ens.resolver.slice(0, 10)}…</a></> : err ? `live ENS resolution unavailable here (${err}); it works on the hosted site` : "resolving ENS on Sepolia…"}
  </div>
);

export function MandateCard({ m, title }: { m: EnsSnap["mandates"][number]; title?: ReactNode }) {
  const p = m.parsed;
  return (
    <div className="card">
      <h4>{title ?? m.org}</h4>
      {p ? (
        <dl className="kv">
          <dt>May accept up to</dt><dd>{t6(p.spendCap)} tUSD per bill</dd>
          <dt>From suppliers</dt><dd>{p.vendors.join(", ")}</dd>
          <dt>For</dt><dd>{p.categories.length ? p.categories.join(", ") : "any category"}</dd>
          <dt>Valid until</dt><dd>{p.expiry}</dd>
        </dl>
      ) : <p className="muted">record present but not parseable</p>}
      <div className="muted" style={{ fontSize: 12, marginTop: 6 }}>source <code>{m.source}</code></div>
    </div>
  );
}

// ---- guided create-obligation flow ----
type Job = { id: string; status: string; position: number; log: string[]; error?: string; result?: { invoiceNumber: string; obligationId: string; buyerAccepted: boolean; failedChecks: string[]; decision: { action: string; advance: string; discountBps: number; rationale: string }; challenger: { verdict: string; objections: string[] }; acted: string; revertReason?: string; fundTx?: string; memoSeq: number; memoUrl: string } };
const TYPES = [
  { k: "invoice", name: "Invoice", d: "Payment for delivered goods or services", live: true },
  { k: "sla", name: "SLA credit", d: "Compensation for a service that missed its promised uptime", live: true },
  { k: "refund", name: "Refund", d: "Recover an authorised refund", live: false },
  { k: "milestone", name: "Freelancer milestone", d: "Payment for completed work", live: false },
  { k: "detention", name: "Detention claim", d: "Compensation for logistics delays", live: false },
  { k: "purchase", name: "Agent purchase", d: "An authorised autonomous purchase", live: false },
] as const;
const BUYERS = [
  { v: "acme-buyer", label: "acme-buyer", group: "acme-buyer" },
  { v: "globex-us", label: "globex-us (part of the globex group)", group: "globex" },
  { v: "globex-eu", label: "globex-eu (part of the globex group)", group: "globex" },
];

// Turn real job-log lines into human steps (who did it, which ENS identity, proof link).
const STEP_RULES: { re: RegExp; who: string; ens?: string; what: string }[] = [
  { re: /^terms from ens:/, who: "Your agent read the SLA terms", what: "from ENS" },
  { re: /^provider: signed uptime/, who: "Provider", ens: "buyer.accepted-demo.eth", what: "signed the uptime record (posted to Hedera)" },
  { re: /^customer agent:/, who: "Your agent", ens: "seller.accepted-demo.eth", what: "checked the signature and calculated the credit" },
  { re: /registerPoLine/, who: "Buyer's agent", ens: "buyer.accepted-demo.eth", what: "registered the purchase order on Hedera" },
  { re: /^seller register/, who: "Supplier's agent", ens: "seller.accepted-demo.eth", what: "created the obligation on Hedera" },
  { re: /^buyer mandate from ens/, who: "Buyer's agent", ens: "buyer.accepted-demo.eth", what: "read its spending mandate from ENS" },
  { re: /^buyer accept/, who: "Buyer's agent", ens: "buyer.accepted-demo.eth", what: "signed acceptance of the exact terms (EIP-712)" },
  { re: /^(buyer|provider): (REJECTED|rejected)|REJECTED/, who: "Buyer's agent", ens: "buyer.accepted-demo.eth", what: "refused the obligation" },
  { re: /^underwriter:/, who: "AI lender + Challenger", ens: "underwriter.accepted-demo.eth", what: "are deciding whether to finance it" },
  { re: /^fund\(\)/, who: "Financing contract", what: "paid the supplier early, in one atomic transaction" },
  { re: /depositEscrow/, who: "Buyer's agent", ens: "buyer.accepted-demo.eth", what: "escrowed the amount; collection is scheduled on Hedera (HIP-1215)" },
];
function Steps({ log }: { log: string[] }) {
  const steps = log.flatMap((l) => {
    const r = STEP_RULES.find((x) => x.re.test(l));
    if (!r) return [];
    const tx = l.match(/https:\/\/hashscan\.io\/testnet\/transaction\/0x[0-9a-f]{64}/)?.[0];
    const extra = r.what === "from ENS" ? l.replace(/^terms from /, "") : l.startsWith("customer agent:") ? l.replace(/^customer agent: /, "") : l.startsWith("buyer mandate") ? l.replace(/^buyer mandate from /, "") : "";
    return [{ ...r, tx, extra }];
  });
  return (
    <ol className="steps2">
      {steps.map((s, i) => (
        <li key={i}><b>{s.who}</b>{s.ens && <> (<EnsName n={s.ens} />)</>} {s.what}{s.extra && <span className="muted"> · {s.extra}</span>}{s.tx && <> · <a href={s.tx} {...ext}>proof</a></>}</li>
      ))}
    </ol>
  );
}

export function CreateObligation({ onDone }: { onDone: () => void }) {
  const { ens, err } = useEns();
  const [type, setType] = useState<string>("invoice");
  const [buyer, setBuyer] = useState("acme-buyer");
  const [qty, setQty] = useState(50);
  const [price, setPrice] = useState(100);
  const [desc, setDesc] = useState("Packaging materials, delivered as ordered.");
  const [urgent, setUrgent] = useState(false);
  const [maxBps, setMaxBps] = useState(300);
  const [uptime, setUptime] = useState(9850);
  const [jobId, setJobId] = useState<string>();
  const [job, setJob] = useState<Job>();
  const [e, setE] = useState<string>();

  useEffect(() => {
    if (!jobId) return;
    let stop = false;
    const tick = async () => {
      try { const j = (await (await fetch(`/api/jobs/${jobId}`)).json()) as Job; if (stop) return; setJob(j); if (j.status === "done" || j.status === "failed") { onDone(); return; } } catch { /* keep polling */ }
      if (!stop) setTimeout(tick, 2000);
    };
    tick();
    return () => { stop = true; };
  }, [jobId]); // eslint-disable-line react-hooks/exhaustive-deps

  const b = BUYERS.find((x) => x.v === buyer)!;
  const mandate = ens?.mandates.find((m) => m.org === b.group);
  const sla = ens?.sla.find((s) => s.provider === "cloudco");
  const cloudMandate = ens?.mandates.find((m) => m.org === "cloudco");
  const busy = job && (job.status === "queued" || job.status === "running");
  const submit = async () => {
    setE(undefined); setJob(undefined);
    const body = type === "sla" ? { kind: "sla", uptimeBps: uptime, dueMinutes: 5 } : { buyer, qty, poUnitPrice: price, invoiceUnitPrice: price, urgency: urgent ? "urgent" : "normal", maxDiscountBps: maxBps, notes: desc, dueMinutes: 5 };
    const r = await fetch("/api/try", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }).catch(() => undefined);
    if (!r) return setE("the live API is not reachable from here (it runs on the hosted site)");
    const j = await r.json();
    if (!r.ok) return setE(j.error ?? `HTTP ${r.status}`);
    setJobId(j.jobId);
  };
  const res = job?.result;
  const T = TYPES.find((x) => x.k === type)!;

  return (
    <div>
      <h3>1. What kind of payment commitment is it?</h3>
      <div className="types">
        {TYPES.map((x) => (
          <button key={x.k} className={`type ${type === x.k ? "on" : ""}`} disabled={!!busy} onClick={() => setType(x.k)}>
            <b>{x.name}</b><span>{x.d}</span>{x.live ? <em className="ok">works now</em> : <em className="grey">planned</em>}
          </button>
        ))}
      </div>

      {!T.live ? (
        <div className="note">{T.name} is a planned obligation type. It would use the same registry, acceptance, financing and settlement shown for invoices, but its evidence checks are not built, so it can't be submitted yet.</div>
      ) : type === "invoice" ? (
        <>
          <h3>2. Who owes you? <span className="muted">(their identity and rules come from ENS)</span></h3>
          <div className="form">
            <label>Counterparty <select value={buyer} disabled={!!busy} onChange={(x) => setBuyer(x.target.value)}>{BUYERS.map((x) => <option key={x.v} value={x.v}>{x.label}</option>)}</select></label>
          </div>
          <div className="grid">
            <div className="card">
              <h4>Counterparty identity</h4>
              <dl className="kv">
                <dt>Organisation</dt><dd>{buyer} (group: {b.group})</dd>
                <dt>Their agent</dt><dd><EnsName n="buyer.accepted-demo.eth" /></dd>
                <dt>Agent account</dt><dd>{ens?.agents.find((a) => a.role === "buyer")?.records["accepted.evm"] ?? "…"}</dd>
                <dt>Mandate record</dt><dd><EnsName n={ens?.name ?? "accepted-demo.eth"} /> → <code>accepted.mandate.{b.group}</code></dd>
              </dl>
              <Resolved ens={ens} err={err} />
            </div>
            {mandate ? <MandateCard m={mandate} title={<>Their agent's mandate <span className="muted">(what it is allowed to accept)</span></>} /> : <div className="card muted">{err ? "mandate shown on the hosted site" : "reading mandate…"}</div>}
          </div>
          <h3>3. The bill</h3>
          <div className="form">
            <label>Quantity delivered <input type="number" min={1} max={500} value={qty} disabled={!!busy} onChange={(x) => setQty(Number(x.target.value))} /></label>
            <label>Unit price (tUSD) <input type="number" min={1} max={300} value={price} disabled={!!busy} onChange={(x) => setPrice(Number(x.target.value))} /></label>
            <label className="wide">Description of goods or services <input value={desc} maxLength={200} disabled={!!busy} onChange={(x) => setDesc(x.target.value)} /></label>
            <label><span><input type="checkbox" checked={urgent} disabled={!!busy} onChange={(x) => setUrgent(x.target.checked)} /> I need the money urgently</span></label>
            <label>Most I'll pay to be paid early <select value={maxBps} disabled={!!busy} onChange={(x) => setMaxBps(Number(x.target.value))}>{[100, 200, 300, 400, 500].map((v) => <option key={v} value={v}>{v / 100}% of the bill</option>)}</select></label>
          </div>
          <p className="muted">Evidence: a purchase order for {qty} × {price} tUSD and a delivery receipt signed by the buyer's agent are created with your bill, so the three-way match can run. Bill value: <b>{(qty * price).toLocaleString()} tUSD</b> (max 30,000). Due in 5 minutes, so you can watch collection happen.</p>
        </>
      ) : (
        <>
          <h3>2. Who owes you? <span className="muted">(their SLA comes from ENS)</span></h3>
          <div className="grid">
            <div className="card">
              <h4>cloudco's SLA promise</h4>
              {sla?.parsed ? (
                <dl className="kv">
                  <dt>Promised uptime</dt><dd>{(sla.parsed.targetBps / 100).toFixed(2)}%</dd>
                  <dt>Monthly fee</dt><dd>{t6(sla.parsed.monthlyFee)} tUSD</dd>
                  <dt>Refund if below</dt><dd>{sla.parsed.tiers.map((t) => `${(t.belowBps / 100).toFixed(2)}% → ${t.creditBps / 100}% of fee`).join(" · ")}</dd>
                </dl>
              ) : <p className="muted">{err ? "SLA terms shown on the hosted site" : "reading SLA terms…"}</p>}
              <div className="muted" style={{ fontSize: 12 }}>source <code>{sla?.source ?? "ens:accepted-demo.eth#accepted.sla.cloudco"}</code></div>
              <Resolved ens={ens} err={err} />
            </div>
            {cloudMandate && <MandateCard m={cloudMandate} title="cloudco's agent mandate" />}
          </div>
          <h3>3. What uptime did you actually get?</h3>
          <div className="form"><label>Measured uptime this month <select value={uptime} disabled={!!busy} onChange={(x) => setUptime(Number(x.target.value))}>{[9995, 9985, 9950, 9900, 9850, 9700, 9500].map((v) => <option key={v} value={v}>{(v / 100).toFixed(2)}%</option>)}</select></label></div>
          <p className="muted">Evidence: the provider signs the uptime record and it is posted to Hedera. If uptime is at or above the promise, no refund is owed and the run stops there.</p>
        </>
      )}

      {T.live && (
        <p style={{ marginTop: 16 }}>
          <button className="primary" disabled={!!busy} onClick={submit}>{busy ? "Agents are working…" : "Create obligation"}</button>{" "}
          <span className="muted">Runs the real agents on Hedera testnet. Takes 1–3 minutes.</span>
        </p>
      )}
      {e && <p className="tag bad">{e}</p>}
      {job && (
        <div className="card" style={{ marginTop: 14 }}>
          <h4>{job.status === "done" ? "Done" : job.status === "failed" ? "Stopped" : job.status === "queued" ? `Waiting in line (position ${job.position})` : "In progress"}</h4>
          <Steps log={job.log} />
          {job.error && <p className="tag bad">{job.error}</p>}
          {res && (
            <div className="result">
              <p className="big"><b>{res.invoiceNumber}</b>: counterparty {res.buyerAccepted ? "agreed to pay" : "refused"}{res.failedChecks.length ? ` (${res.failedChecks.join("; ")})` : ""}. AI lender: <b>{res.decision.action.replace(/_/g, " ").toLowerCase()}</b>{res.decision.advance !== "0" ? `, ${t6(res.decision.advance)} tUSD at a ${(res.decision.discountBps / 100).toFixed(2)}% fee` : ""}. Second AI {res.challenger.verdict === "AGREE" ? "agreed" : "disagreed"}.</p>
              {res.challenger.objections.length > 0 && <ul>{res.challenger.objections.map((o, i) => <li key={i}>{o}</li>)}</ul>}
              <p className="muted">{res.decision.rationale}</p>
              <p><a href={res.memoUrl} {...ext}>The AI's decision memo on Hedera</a>{res.fundTx && <> · <a href={hashscanTx(res.fundTx)} {...ext}>payment transaction</a></>} · <a href="#/app/obligations">see it in your obligations</a></p>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
