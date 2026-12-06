// accepted. — product UI. Every number and row comes from signed HCS envelopes on the Hedera testnet mirror
// node (signatures re-verified in the browser) or contract state read over JSON-RPC. Nothing is stored or invented here.
import { StrictMode, useEffect, useMemo, useState, type ReactNode } from "react";
import { createRoot } from "react-dom/client";
import type { Hex } from "viem";
import { TryIt } from "./try.tsx";
import { Landing } from "./landing.tsx";
import { cfg, collectionStatus, hashscanContract, hashscanTopic, hashscanTx, mirrorMsg, readAll, readPool, topics, tusd, type Entry, type PoolState } from "./data.ts";
import erc8004 from "../../config/erc8004.hedera.json";
import blox from "../../config/bloxchain.sepolia.json";
import ens from "../../config/ens.sepolia.json";
import authority from "../../config/authority.json";

type Row = { id: string; invoice?: Entry; review?: Entry; memos: Entry[]; funding: Entry[] };
const B = (e?: Entry) => (e?.env?.body ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped JSON envelope bodies, rendered only
const short = (h: string) => (h ? `${h.slice(0, 8)}…${h.slice(-4)}` : "");
const ext = { target: "_blank", rel: "noreferrer" } as const;
const sepTx = (h: string) => `https://sepolia.etherscan.io/tx/${h}`;
const sepAddr = (a: string) => `https://sepolia.etherscan.io/address/${a}`;
const ensApp = (n: string) => `https://sepolia.app.ens.domains/${n}`;
const isSla = (inv: Record<string, any>) => String(inv.invoiceNumber ?? "").startsWith("CLAIM-"); // eslint-disable-line @typescript-eslint/no-explicit-any

const css = `
:root{--bg:#fafaf8;--card:#fff;--ink:#1a1a19;--muted:#6b6b64;--line:#e9e7e1;--green:#1d4d3a;--green2:#2c6b52;--soft:#eef2ec;--bad:#9b2c22;--badbg:#f8e9e6;--mid:#7a5200;--midbg:#f7efdc}
*{box-sizing:border-box} body{margin:0;background:var(--bg);color:var(--ink);font:15px/1.55 Inter,ui-sans-serif,-apple-system,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
a{color:var(--green2);text-decoration:none} a:hover{text-decoration:underline}
header.top{position:sticky;top:0;z-index:5;background:rgba(255,255,255,.94);backdrop-filter:blur(6px);border-bottom:1px solid var(--line)}
.bar{max-width:1120px;margin:0 auto;padding:12px 20px;display:flex;align-items:center;gap:20px}
.logo{font-weight:700;font-size:19px;letter-spacing:-.02em;color:var(--ink)} .logo span{color:var(--green2)}
nav.links{display:flex;gap:4px;flex-wrap:nowrap;overflow-x:auto;scrollbar-width:none} nav.links::-webkit-scrollbar{display:none}
nav.links a{padding:6px 10px;border-radius:6px;color:var(--muted);font-size:14px;white-space:nowrap} nav.links a.on{color:var(--ink);background:var(--soft)}
.net{margin-left:auto;font-size:12px;color:var(--muted);white-space:nowrap}
@media(max-width:760px){.bar{flex-wrap:wrap;gap:8px;padding:10px 14px}.net{margin-left:auto}nav.links{order:3;width:100%}}
main{max-width:1120px;margin:0 auto;padding:28px 20px 80px} @media(max-width:760px){main{padding:20px 14px 60px}}
h1{font-size:clamp(30px,5vw,46px);line-height:1.08;letter-spacing:-.03em;margin:8px 0 14px;font-weight:650}
h2{font-size:22px;letter-spacing:-.01em;margin:0 0 6px;font-weight:620} h3{font-size:16px;margin:26px 0 8px;font-weight:620}
.lead{font-size:17px;color:#3c403b;max-width:720px} .muted{color:var(--muted);font-size:13px} .sub{color:var(--muted);margin:0 0 18px;max-width:760px}
.btn{display:inline-block;font:inherit;font-size:14.5px;padding:10px 18px;border-radius:999px;border:1px solid #1a1a19;background:#1a1a19;color:#fff;cursor:pointer}
.btn.ghost{background:#fff;color:#1a1a19;border-color:var(--line)} .btn:disabled{opacity:.5;cursor:default} .btn:hover{text-decoration:none}
button{font:inherit;font-size:14px;padding:6px 12px;border:1px solid var(--line);background:#fff;border-radius:7px;cursor:pointer;color:var(--ink)} button:disabled{opacity:.5;cursor:default}
button.primary{background:var(--green);border-color:var(--green);color:#fff;padding:9px 18px}
.row{display:flex;gap:10px;flex-wrap:wrap;align-items:center}
.grid{display:grid;gap:14px;grid-template-columns:repeat(auto-fill,minmax(240px,1fr))}
.metrics{display:grid;gap:1px;background:var(--line);border:1px solid var(--line);border-radius:10px;overflow:hidden;grid-template-columns:repeat(3,1fr)}
@media(max-width:760px){.metrics{grid-template-columns:repeat(2,1fr)}}
.metric{background:var(--card);padding:16px 18px} .metric .v{font-size:24px;font-weight:620;letter-spacing:-.02em} .metric .k{font-size:13px;color:var(--muted)} .metric .s{font-size:12px;color:var(--muted)}
.card{background:var(--card);border:1px solid var(--line);border-radius:14px;padding:16px 18px}
.card h4{margin:0 0 4px;font-size:15px} .card p{margin:4px 0;font-size:14px}
.tbl{overflow-x:auto;background:var(--card);border:1px solid var(--line);border-radius:10px}
table{border-collapse:collapse;width:100%;font-size:13.5px} th,td{border-bottom:1px solid #efece5;padding:9px 12px;text-align:left;vertical-align:top} tr:last-child td{border-bottom:0}
th{font-weight:600;color:var(--muted);font-size:12px;text-transform:uppercase;letter-spacing:.04em;background:#fbfaf7}
.tag{display:inline-block;padding:1px 8px;border-radius:999px;font-size:12px;font-weight:600;white-space:nowrap}
.ok{background:var(--soft);color:var(--green)}.bad{background:var(--badbg);color:var(--bad)}.mid{background:var(--midbg);color:var(--mid)}.grey{background:#efede8;color:#5c5f5a}
.note{border-left:3px solid var(--green2);background:var(--card);padding:12px 16px;border-radius:0 8px 8px 0;font-size:14px;margin:16px 0}
.life{display:flex;gap:0;flex-wrap:wrap;margin:10px 0} .life div{flex:1;min-width:110px;padding:10px 12px;border:1px solid var(--line);background:var(--card);margin:-1px 0 0 -1px;font-size:13px}
.life b{display:block;font-size:14px} .life .opt{background:#fbfaf7;border-style:dashed}
details{background:var(--card);border:1px solid var(--line);border-radius:8px;padding:10px 14px;margin:6px 0} details summary{cursor:pointer;font-size:14px}
pre{white-space:pre-wrap;word-break:break-word;font-size:12.5px;background:#f6f4ef;padding:10px;border-radius:6px;margin:8px 0}
.tl{list-style:none;padding:0;margin:8px 0;border-left:2px solid var(--line)} .tl li{padding:3px 0 3px 14px;position:relative;font-size:13.5px} .tl li:before{content:"";position:absolute;left:-5px;top:11px;width:8px;height:8px;border-radius:50%;background:var(--green2)}
.lab{background:var(--card);border:1px solid var(--line);border-radius:10px;padding:18px}
.presets{display:flex;flex-wrap:wrap;gap:6px;margin:8px 0}
.form{display:grid;grid-template-columns:repeat(auto-fill,minmax(200px,1fr));gap:10px 14px;margin:10px 0}
.form label{display:flex;flex-direction:column;font-size:13px;gap:3px;color:var(--muted)} .form .wide{grid-column:1/-1}
.form input,.form select,.form textarea{font:inherit;font-size:16px;padding:7px 9px;border:1px solid var(--line);border-radius:7px;color:var(--ink);background:#fff} .form textarea{min-height:56px}
.job pre{max-height:280px;overflow:auto} .tabs{display:flex;gap:6px;margin-bottom:10px}
.tabs button.on{background:var(--soft);border-color:var(--green2);color:var(--green)}
.layer{border-top:3px solid var(--green)} .layer.e{border-top-color:#5a6f8f} .layer.b{border-top-color:#8a6a3a}
.kv{display:grid;grid-template-columns:max-content 1fr;gap:4px 14px;font-size:13.5px} .kv dt{color:var(--muted)} .kv dd{margin:0;word-break:break-all}
section{margin-bottom:44px} .qa{display:grid;gap:12px;grid-template-columns:repeat(auto-fill,minmax(230px,1fr))} .qa a{display:block;background:#fff;border:1px solid var(--line);border-radius:14px;padding:16px 18px;color:var(--ink)} .qa a:hover{text-decoration:none;border-color:#c9c6bd} .qa b{display:block;margin-bottom:3px} .back{font-size:13px;color:var(--muted)} footer{border-top:1px solid var(--line);padding-top:16px;margin-top:40px}
`;

const Tag = ({ t, kind }: { t: string; kind: "ok" | "bad" | "mid" | "grey" }) => <span className={`tag ${kind}`}>{t}</span>;
const actionKind = (a: string) => (a === "FUND_FULL" ? "ok" : a === "REJECT" ? "bad" : "mid");
const MsgLink = ({ e }: { e: Entry }) => <a href={mirrorMsg(e.topic, e.seq)} {...ext} title={`${e.kind} topic ${e.topic}`}>{e.kind}#{e.seq}</a>;
const producerTag = (p?: string) => (String(p ?? "").includes("mock") ? <Tag t="mock replay" kind="grey" /> : <Tag t="live LLM" kind="ok" />);

const ROUTES = [["overview", "Overview"], ["obligations", "Obligations"], ["financing", "Financing"], ["agents", "Agents"], ["governance", "Governance"], ["lab", "Live Lab"], ["explorer", "Explorer"]] as const;
type Route = (typeof ROUTES)[number][0];
const useRoute = (): Route => {
  const get = () => (ROUTES.find(([k]) => `#/app/${k}` === location.hash)?.[0] ?? "overview") as Route;
  const [r, setR] = useState<Route>(get);
  useEffect(() => { const f = () => { setR(get()); window.scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return r;
};

const TYPES: { name: string; status: "working" | "extension" | "planned"; note: string }[] = [
  { name: "Invoices", status: "working", note: "Three-way match, EIP-712 acceptance, optional financing, HIP-1215 settlement." },
  { name: "SLA credits", status: "working", note: "Signed uptime record checked against ENS SLA terms; credit becomes an obligation." },
  { name: "Detention claims", status: "extension", note: "Same registry and evidence model; no claim-specific verifier built yet." },
  { name: "Refunds", status: "extension", note: "Would settle directly without financing; not built." },
  { name: "Agent purchases", status: "planned", note: "Mandate-bound agent spending; mandates exist, purchase flow not built." },
  { name: "Freelancer milestones", status: "planned", note: "Milestone acceptance as obligation; not built." },
];
const statusTag = (s: string) => (s === "working" ? <Tag t="working on testnet" kind="ok" /> : s === "extension" ? <Tag t="architectural extension" kind="mid" /> : <Tag t="planned" kind="grey" />);

function Lifecycle() {
  const steps = [["Create", "Obligation posted to HCS with terms hash + version"], ["Verify", "Evidence checked: PO, receipt, mandate, uptime"], ["Accept", "Counterparty signs EIP-712 acceptance"], ["Finance", "Optional: Accepted Finance advances capital"], ["Collect", "HIP-1215 scheduled call on the due date"], ["Settle", "Repay financier, late fee if late, remainder to payee"]];
  return (
    <>
      <div className="life">{steps.map(([k, d]) => <div key={k} className={k === "Finance" ? "opt" : ""}><b>{k}</b><span className="muted">{d}</span></div>)}</div>
      <div className="muted">Financing is optional. Claims, refunds and other obligations can proceed directly to authorized settlement.</div>
    </>
  );
}

function Disclosure() {
  return (
    <div className="note">
      <b>What is real and what is simulated.</b> Transactions, HCS messages, signatures, contracts, ENS records and Bloxchain actions are real testnet records.
      Every organisation, invoice, purchase order, receipt and uptime record is demo data created by the builder. tUSD is a builder-minted test token.
      All agent accounts and the HCS fee payer are builder-owned; buyer escrow is builder-funded. Organisation IDs are issued by a trusted admin.
      Cross-chain linkage (Sepolia ↔ Hedera) is by signed messages and hashes, not a bridge.
    </div>
  );
}

function Root() {
  const [h, setH] = useState(location.hash);
  useEffect(() => { const f = () => { setH(location.hash); if (location.hash === "#/" || location.hash === "") window.scrollTo(0, 0); }; addEventListener("hashchange", f); return () => removeEventListener("hashchange", f); }, []);
  return h.startsWith("#/app") ? <App /> : <Landing />;
}

function App() {
  const route = useRoute();
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [err, setErr] = useState<string>();
  const [coll, setColl] = useState<Record<string, string>>({});
  const [pool, setPool] = useState<PoolState>();
  const [pool2, setPool2] = useState<PoolState>();
  const [open, setOpen] = useState<string>();
  const load = () => {
    setErr(undefined);
    readAll().then(setEntries).catch((e: Error) => setErr(e.message));
    readPool("underwriter").then(setPool).catch(() => undefined);
    readPool("competing-lender").then(setPool2).catch(() => undefined);
  };
  useEffect(load, []);

  const rows = useMemo(() => {
    const m = new Map<string, Row>();
    const row = (id: string) => m.get(id) ?? (m.set(id, { id, memos: [], funding: [] }), m.get(id)!);
    for (const e of entries ?? []) {
      const b = B(e);
      const id = (b.obligationId ?? b.memo?.obligationId) as string | undefined;
      if (!id || !e.env) continue;
      const t = e.env.type;
      if (t === "INVOICE_ISSUED") row(id).invoice = e;
      else if (t === "INVOICE_ACCEPTED" || t === "INVOICE_REJECTED") row(id).review = e;
      else if (t === "DECISION_MEMO") row(id).memos.push(e);
      else if (e.kind === "funding") row(id).funding.push(e);
    }
    return [...m.values()].filter((r) => r.invoice).sort((a, b) => b.invoice!.seq - a.invoice!.seq);
  }, [entries]);

  useEffect(() => {
    for (const r of rows) if (r.funding.some((f) => f.env?.type === "FUNDED") && !coll[r.id]) collectionStatus(r.id as Hex).then((s) => setColl((c) => ({ ...c, [r.id]: s })));
  }, [rows]); // eslint-disable-line react-hooks/exhaustive-deps

  const all = entries ?? [];
  const memos = all.filter((e) => e.env?.type === "DECISION_MEMO").sort((a, b) => b.seq - a.seq);
  const ledger = all.filter((e) => e.kind === "ledger");
  const reflections = all.filter((e) => e.env?.type === "REFLECTION");
  const badSig = all.filter((e) => !e.sigOk).length;
  const p2 = cfg.phase2!;

  // Real metrics only: sums over signed HCS envelopes and live contract reads.
  const totalValue = rows.reduce((s, r) => s + BigInt(String(B(r.invoice).amount ?? 0)), 0n);
  const verified = rows.filter((r) => r.review?.env?.type === "INVOICE_ACCEPTED").length;
  const funded = rows.filter((r) => r.funding.some((f) => f.env?.type === "FUNDED")).length;
  const settled = Object.values(coll).filter((s) => s.startsWith("collected")).length;
  const sum = (kind: string, tag?: string, asset = "tUSD(6dp)") => ledger.reduce((s, e) => { const b = B(e); return b.kind === kind && b.asset === asset && (!tag || b.counterpartyTag === tag) ? s + BigInt(String(b.amount ?? 0)) : s; }, 0n);
  const hbar = (t: bigint) => `${(Number(t) / 1e8).toLocaleString("en-US", { maximumFractionDigits: 3 })} HBAR`;
  const realized = pool ? pool.discountEarned + pool.lateFees - pool.earlyGiven : undefined;
  const byType = (t: string) => all.filter((e) => e.env?.type === t);
  const decisions = memos.reduce<Record<string, number>>((m, e) => { const a = B(e).memo?.chosen?.action; if (a) m[a] = (m[a] ?? 0) + 1; return m; }, {});
  const liveCount = memos.filter((m) => !String(B(m).memo?.producer ?? "").includes("mock")).length;

  const status = entries ? `${entries.length} signed messages · ${badSig === 0 ? "all signatures valid" : `${badSig} invalid or unsigned`}` : err ? `error: ${err}` : "loading live data…";

  const ObligationTable = ({ limit }: { limit?: number }) => (
    <div className="tbl">
      <table>
        <thead><tr><th>Obligation</th><th>Type</th><th>Counterparty</th><th>Obligation value</th><th>Counterparty acceptance</th><th>Financing status</th><th>Settlement</th></tr></thead>
        <tbody>
          {(limit ? rows.slice(0, limit) : rows).map((r) => {
            const inv = B(r.invoice);
            const rev = r.review?.env;
            const f = r.funding.find((x) => x.env?.type === "FUNDED") ?? r.funding[0];
            const m = r.memos[0] ? B(r.memos[0]).memo : undefined;
            return (
              <tr key={r.id} onClick={() => setOpen(open === r.id ? undefined : r.id)} style={{ cursor: "pointer" }}>
                <td><b>{inv.invoiceNumber}</b><div className="muted" title={r.id}>{short(r.id)}{inv.urgency === "urgent" ? " · urgent" : ""}</div></td>
                <td>{isSla(inv) ? "SLA credit" : "Invoice"}</td>
                <td>{inv.buyerEntity}{inv.buyerEntity !== inv.buyerOrg ? <span className="muted"> → {inv.buyerOrg}</span> : null}</td>
                <td>{tusd(inv.amount)} tUSD</td>
                <td>{rev ? <Tag t={rev.type === "INVOICE_ACCEPTED" ? "accepted" : "rejected"} kind={rev.type === "INVOICE_ACCEPTED" ? "ok" : "bad"} /> : <Tag t="pending" kind="grey" />}</td>
                <td>{f ? <Tag t={f.env!.type === "FUNDED" ? "financed" : f.env!.type === "FUNDING_REVERTED" ? "reverted" : f.env!.type.toLowerCase()} kind={f.env!.type === "FUNDED" ? "ok" : f.env!.type === "FUNDING_REVERTED" ? "bad" : "grey"} /> : m ? <Tag t={m.chosen.action} kind={actionKind(m.chosen.action)} /> : <Tag t="not financed" kind="grey" />}</td>
                <td className="muted">{coll[r.id] ?? (f?.env?.type === "FUNDED" ? "…" : "—")}</td>
              </tr>
            );
          })}
        </tbody>
      </table>
    </div>
  );

  const Timeline = ({ r }: { r: Row }) => {
    const inv = B(r.invoice);
    const rev = r.review?.env;
    const failed = ((rev?.body.checks as { name: string; ok: boolean }[] | undefined) ?? []).filter((c) => !c.ok).map((c) => c.name);
    return (
      <div className="card" style={{ margin: "10px 0" }}>
        <h4>{inv.invoiceNumber} · timeline</h4>
        <div className="muted" style={{ wordBreak: "break-all" }}>obligation ID {r.id} · terms v{inv.termsVersion ?? inv.version ?? 1}</div>
        <ul className="tl">
          <li>Created <MsgLink e={r.invoice!} /> · {tusd(inv.amount)} tUSD, due {inv.dueDate ? new Date(inv.dueDate).toUTCString() : "—"}</li>
          {r.review && <li>Counterparty {rev!.type === "INVOICE_ACCEPTED" ? "accepted" : "rejected"} <MsgLink e={r.review} />{failed.length ? ` · failed: ${failed.join(", ")}` : ""}{rev?.body.acceptTx ? <> · <a href={hashscanTx(String(rev.body.acceptTx))} {...ext}>EIP-712 accept tx</a></> : null}</li>}
          {r.memos.map((m) => { const mm = B(m).memo; return <li key={m.seq}>Decision <Tag t={mm.chosen.action} kind={actionKind(mm.chosen.action)} /> {tusd(mm.chosen.advance)} @ {mm.chosen.discountBps} bps · {m.env?.role} · Challenger {mm.challenger.verdict} · {producerTag(mm.producer)} <MsgLink e={m} /></li>; })}
          {r.funding.map((f) => { const b = B(f); return <li key={f.seq}>{f.env!.type} by {f.env?.role} {b.fundTx && <a href={hashscanTx(b.fundTx)} {...ext}>tx</a>} {b.revertReason ?? b.reason ?? ""}</li>; })}
          {coll[r.id] && <li>Settlement: {coll[r.id]}</li>}
        </ul>
      </div>
    );
  };

  let body: ReactNode;
  if (route === "overview") body = (
    <>
      <section>
        <h2>Overview</h2>
        <p className="sub">What is happening across Accepted right now. Every figure is read live from Hedera testnet; nothing here is stored or estimated.</p>
        <div className="qa">
          <a href="#/app/lab"><b>Create an obligation →</b><span className="muted">Submit an invoice or SLA claim and watch the agents decide.</span></a>
          <a href="#/app/obligations"><b>Browse obligations →</b><span className="muted">Every obligation, its evidence and its timeline.</span></a>
          <a href="#/app/financing"><b>See why agents decided →</b><span className="muted">Decision memos, Challenger objections, liquidity.</span></a>
        </div>
      </section>
      <section>
        <h3>Live state</h3>
        <p className="sub">Read now from the Hedera mirror node and the deployed contracts. {status}.</p>
        <div className="metrics">
          <div className="metric"><div className="k">Total obligation value</div><div className="v">{entries ? tusd(totalValue) : "…"}</div><div className="s">tUSD across {rows.length} obligations</div></div>
          <div className="metric"><div className="k">Capital available</div><div className="v">{pool ? tusd(pool.cash) : "…"}</div><div className="s">tUSD in the Accepted Finance pool</div></div>
          <div className="metric"><div className="k">Verified obligations</div><div className="v">{entries ? verified : "…"}</div><div className="s">accepted by the counterparty</div></div>
          <div className="metric"><div className="k">Capital deployed</div><div className="v">{pool ? tusd(pool.outstanding) : "…"}</div><div className="s">tUSD outstanding (current pool)</div></div>
          <div className="metric"><div className="k">Settled</div><div className="v">{entries ? settled : "…"}</div><div className="s">of {funded} financed, collected on-chain</div></div>
          <div className="metric"><div className="k">Realized income</div><div className="v">{realized !== undefined ? tusd(realized) : "…"}</div><div className="s">tUSD, current pool: discount + late fees − early-pay</div></div>
        </div>
      </section>
      <section>
        <h3>Lifecycle</h3>
        <Lifecycle />
      </section>
      <section>
        <h3>Recent obligation activity</h3>
        <ObligationTable limit={6} />
        <p><a href="#/app/obligations">All obligations →</a></p>
        <h3>Agent activity</h3>
        <div className="grid">
          <div className="card"><h4>{memos.length} decision memos</h4><p className="muted">{Object.entries(decisions).map(([k, v]) => `${k} ${v}`).join(" · ")}</p><p className="muted">{liveCount} live LLM · {memos.length - liveCount} mock replay</p></div>
          <div className="card"><h4>{memos.filter((m) => B(m).memo?.challenger?.verdict === "DISAGREE").length} Challenger disagreements</h4><p className="muted">forced a re-check or a rejection</p></div>
          <div className="card"><h4>{reflections.length} reflections</h4><p className="muted">predicted vs actual loss, written after settlement</p></div>
          <div className="card"><h4>Reserves</h4><p className="muted">{pool ? `reserve ${pool.reserveBps / 100}% of each advance · group cap ${tusd(pool.groupCap)} tUSD` : "…"}</p></div>
        </div>
      </section>
      <Disclosure />
    </>
  );

  if (route === "obligations") body = (
    <>
      <section>
        <h2>Obligation registry</h2>
        <p className="sub">An obligation is a promise to pay with terms, proof of performance and enforcement. Each has a canonical ID, a versioned terms hash and signed evidence on HCS.</p>
        <div className="tbl"><table><thead><tr><th>Obligation type</th><th>Status</th><th>How it works</th></tr></thead><tbody>
          {TYPES.map((t) => <tr key={t.name}><td><b>{t.name}</b></td><td>{statusTag(t.status)}</td><td className="muted">{t.note}</td></tr>)}
        </tbody></table></div>
        <h3>Lifecycle</h3>
        <Lifecycle />
      </section>
      <section>
        <h3>All obligations <span className="muted">· click a row for its timeline</span></h3>
        <div className="row" style={{ marginBottom: 8 }}><button onClick={load}>Refresh</button><span className="muted">{status}</span></div>
        {open && rows.find((r) => r.id === open) && <Timeline r={rows.find((r) => r.id === open)!} />}
        <ObligationTable />
        <p className="muted">Invoice-specific terms (PO, delivery receipt, discount cap) live inside the invoice workflow; SLA credits carry an uptime record instead.</p>
      </section>
    </>
  );

  if (route === "financing") body = (
    <>
      <section>
        <h2>Accepted Finance</h2>
        <p className="sub">Underwriting is optional and decided per obligation: observe, reason (LLM), challenge, check the financial authority, act, record, reflect. The model cannot override the contract.</p>
        <div className="metrics">
          <div className="metric"><div className="k">Liquid cash (C)</div><div className="v">{pool ? tusd(pool.cash) : "…"}</div><div className="s">underwriter pool</div></div>
          <div className="metric"><div className="k">Outstanding advances</div><div className="v">{pool ? tusd(pool.outstanding) : "…"}</div><div className="s">tUSD</div></div>
          <div className="metric"><div className="k">Agent limit</div><div className="v">{pool ? tusd(pool.agentLimit) : "…"}</div><div className="s">earned authority, owner-set</div></div>
          <div className="metric"><div className="k">Discount earned</div><div className="v">{pool ? tusd(pool.discountEarned) : "…"}</div><div className="s">principal is separate</div></div>
          <div className="metric"><div className="k">Late fees earned</div><div className="v">{pool ? tusd(pool.lateFees) : "…"}</div><div className="s">tUSD</div></div>
          <div className="metric"><div className="k">Owner approval above</div><div className="v">{pool ? tusd(pool.ownerThreshold) : "…"}</div><div className="s">tUSD per advance (EIP-712)</div></div>
        </div>
        <p className="muted">Unpaid obligations never count as cash. Liquidity rule: C − A − R − L − P ≥ 0. Exposure is capped per organisation ID across subnames. Quote = funding cost + expected loss + operating cost + liquidity premium + margin, capped at the seller's signed maximum discount.</p>
        <h3>Competing lender</h3>
        <p className="muted">A second, independent pool and agent quote against the underwriter. Whoever funds first holds the pledge; the other's transaction reverts with AlreadyPledged.</p>
        <div className="grid">
          <div className="card"><h4>Underwriter pool</h4><p>cash {pool ? tusd(pool.cash) : "…"} · outstanding {pool ? tusd(pool.outstanding) : "…"}</p><a href={hashscanContract(p2.pools.underwriter.pool)} {...ext}>contract</a></div>
          <div className="card"><h4>Competing lender pool</h4><p>cash {pool2 ? tusd(pool2.cash) : "…"} · outstanding {pool2 ? tusd(pool2.outstanding) : "…"}</p><a href={hashscanContract(p2.pools["competing-lender"].pool)} {...ext}>contract</a></div>
        </div>
      </section>
      <section>
        <h3>Decisions and why <span className="muted">· newest first</span></h3>
        {memos.map((m) => {
          const b = B(m); const memo = b.memo;
          return (
            <details key={m.seq}>
              <summary>
                <Tag t={memo.chosen.action} kind={actionKind(memo.chosen.action)} /> {tusd(memo.chosen.advance)} tUSD @ {memo.chosen.discountBps} bps · Challenger <Tag t={memo.challenger.verdict} kind={memo.challenger.verdict === "AGREE" ? "ok" : "mid"} /> · authority {memo.guardrails.policyDryRun} · {producerTag(memo.producer)} · <span className="muted">{m.env?.role} · {short(memo.obligationId)}</span> {m.sigOk ? "" : <Tag t="BAD SIG" kind="bad" />}
              </summary>
              <pre>{memo.rationale}</pre>
              {memo.challenger.objections.length > 0 && <pre>{"Challenger objections:\n- " + memo.challenger.objections.join("\n- ")}</pre>}
              <pre>{"Quote: " + JSON.stringify(memo.chosen.quote) + "\nOptions: " + JSON.stringify(memo.options)}</pre>
              <div className="muted"><MsgLink e={m} /> · memo hash {short(b.memoHash)}</div>
            </details>
          );
        })}
        <h3>Reflections</h3>
        {reflections.length === 0 ? <div className="muted">none yet</div> : (
          <div className="tbl"><table><thead><tr><th>HCS</th><th>Counterparty</th><th>Outcome</th><th>Loss</th><th>Risk update</th></tr></thead><tbody>
            {reflections.map((e) => { const b = B(e); return <tr key={e.seq}><td><MsgLink e={e} /></td><td>{b.buyerOrg}</td><td>{b.outcome}</td><td>predicted {tusd(b.predictedExpectedLoss)} · actual {tusd(b.actualLoss)}</td><td>PD {b.pdBeforeBps} → {b.pdAfterBps} bps</td></tr>; })}
          </tbody></table></div>
        )}
      </section>
    </>
  );

  const AGENTS: { key: string; name: string; ens?: string; addr?: string; role: string; authority: string; producer?: string }[] = [
    { key: "underwriter", name: "Underwriter", ens: "underwriter.accepted-demo.eth", addr: erc8004.agents.underwriter.address, role: "Decides FUND_FULL / PARTIAL / COUNTER / REJECT with an LLM; writes the decision memo before acting.", authority: `Earned authority, owner-set limit ${pool ? tusd(pool.agentLimit) : "…"} tUSD; financial-authority contract enforces caps.`, producer: "underwriter" },
    { key: "challenger", name: "Challenger", ens: "challenger.accepted-demo.eth", addr: erc8004.agents.challenger.address, role: "Tries to refute each memo: duplicates, inflation, concentration, liquidity, payout mismatch.", authority: "No spending authority; a DISAGREE forces a re-check or rejection." },
    { key: "lender2", name: "Competing lender", ens: "lender2.accepted-demo.eth", addr: erc8004.agents.lender2.address, role: "Independent underwriter with its own pool, quoting against the first.", authority: "Own pool and guard; same contract rules.", producer: "competing-lender" },
    { key: "buyer", name: "Buyer agent", ens: "buyer.accepted-demo.eth", addr: erc8004.agents.buyer.address, role: "Reads its mandate from ENS, runs the three-way match and signs EIP-712 acceptance.", authority: "Bound by the ENS mandate (spend cap, vendors, categories, expiry)." },
    { key: "seller", name: "Supplier agent", ens: "seller.accepted-demo.eth", addr: erc8004.agents.seller.address, role: "Creates obligations and posts terms + evidence hashes to HCS.", authority: "Can only request payout changes; the owner approves via Bloxchain." },
    { key: "collection", name: "Collections", addr: p2.collection, role: "The HIP-1215 scheduled callee: collects on the due date, applies late fees, repays the pool, pays the remainder to the supplier.", authority: "Contract, not an LLM; capacity-aware scheduling with backoff." },
  ];
  if (route === "agents") body = (
    <section>
      <h2>Agents</h2>
      <p className="sub">Each agent has its own key, an ENS name on Sepolia with endpoint and capability records, and an ERC-8004 identity on Hedera testnet. All are builder-operated.</p>
      <div className="grid">
        {AGENTS.map((a) => {
          const id = (erc8004.agents as Record<string, { agentId: string }>)[a.key]?.agentId;
          const mine = memos.filter((m) => m.env?.role === a.producer || (a.key === "challenger" && B(m).memo?.challenger?.verdict === "DISAGREE"));
          return (
            <div className="card" key={a.key}>
              <h4>{a.name}</h4>
              <p>{a.role}</p>
              <dl className="kv">
                {a.ens && <><dt>ENS</dt><dd><a href={ensApp(a.ens)} {...ext}>{a.ens}</a></dd></>}
                {a.addr && <><dt>Account</dt><dd><a href={a.key === "collection" ? hashscanContract(a.addr) : `https://hashscan.io/testnet/account/${a.addr}`} {...ext}>{short(a.addr)}</a></dd></>}
                {id && <><dt>ERC-8004</dt><dd>agentId {id}</dd></>}
                <dt>Authority</dt><dd>{a.authority}</dd>
                {a.producer && <><dt>Memos</dt><dd>{mine.length}</dd></>}
                {a.key === "challenger" && <><dt>Disagreements</dt><dd>{mine.length}</dd></>}
                {a.key === "collection" && <><dt>Settled</dt><dd>{settled}</dd></>}
              </dl>
            </div>
          );
        })}
      </div>
      <h3>Economics (underwriter)</h3>
      <p className="sub">Principal, realized revenue, costs and external revenue are kept apart. Ledger rows are signed and on HCS topic {topics.ledger}.</p>
      <div className="metrics">
        <div className="metric"><div className="k">Principal outstanding</div><div className="v">{pool ? tusd(pool.outstanding) : "…"}</div><div className="s">not revenue</div></div>
        <div className="metric"><div className="k">Realized revenue</div><div className="v">{realized !== undefined ? tusd(realized) : "…"}</div><div className="s">tUSD, from contract state</div></div>
        <div className="metric"><div className="k">External revenue</div><div className="v">{hbar(sum("REVENUE", "external", "HBAR(tinybar)"))}</div><div className="s">x402 /verify from non-builder payers</div></div>
        <div className="metric"><div className="k">Builder-owned revenue</div><div className="v">{hbar(sum("REVENUE", "builder-owned", "HBAR(tinybar)"))}</div><div className="s">x402 from our own accounts</div></div>
        <div className="metric"><div className="k">Costs (HBAR)</div><div className="v">{hbar(sum("COST", undefined, "HBAR(tinybar)"))}</div><div className="s">data, fees, inference</div></div>
        <div className="metric"><div className="k">Ledger rows</div><div className="v">{ledger.length}</div><div className="s"><a href={hashscanTopic(topics.ledger)} {...ext}>on HashScan</a></div></div>
      </div>
      <h3>Ledger</h3>
      <div className="tbl"><table><thead><tr><th>HCS</th><th>Kind</th><th>Source</th><th>Amount</th><th>Payer tag</th><th>Tx</th></tr></thead><tbody>
        {ledger.slice().reverse().slice(0, 40).map((e) => {
          const b = B(e);
          const amt = b.asset === "tUSD(6dp)" ? `${tusd(b.amount)} tUSD` : b.asset === "HBAR(tinybar)" ? `${Number(b.amount ?? 0) / 1e8} HBAR` : "";
          const tx = String(b.tx ?? "");
          const txLink = tx.startsWith("0x") ? hashscanTx(tx) : tx.includes("@") ? `https://hashscan.io/testnet/transaction/${tx.replace("@", "-").replace(/\.(\d+)$/, "-$1")}` : "";
          return <tr key={e.seq}><td><MsgLink e={e} /></td><td>{b.kind ? <Tag t={b.kind} kind={b.kind === "REVENUE" ? "ok" : "mid"} /> : e.env?.type}</td><td>{b.source ?? e.env?.type}</td><td>{amt}</td><td>{b.counterpartyTag}</td><td>{txLink ? <a href={txLink} {...ext}>{tx.slice(0, 20)}…</a> : ""}</td></tr>;
        })}
      </tbody></table></div>
    </section>
  );

  if (route === "governance") body = (
    <section>
      <h2>Governance</h2>
      <p className="sub">Agents act inside authority set by humans. Mandates live in ENS; payout changes go through a Bloxchain account; spending caps are enforced by the financial-authority contract, not by the model.</p>
      <div className="grid">
        <div className="card"><h4>Mandates (ENS)</h4><p>Text records <code>accepted.mandate.&lt;org&gt;</code> on <a href={ensApp(ens.name)} {...ext}>{ens.name}</a>: spend cap, vendors, categories, expiry. The buyer agent reads them live on every review.</p></div>
        <div className="card"><h4>Earned authority</h4><p>Limit = {authority.baseTokens.toLocaleString()} + {authority.stepTokens.toLocaleString()} per on-time, unrelated settled obligation, capped at {authority.maxTokens.toLocaleString()} tUSD. Owner signs every change; 0 revokes. Current: {pool ? tusd(pool.agentLimit) : "…"} tUSD.</p></div>
        <div className="card"><h4>Financial authority</h4><p>Exposure cap per organisation, liquidity rule, max discount, and owner EIP-712 approval above {pool ? tusd(pool.ownerThreshold) : "…"} tUSD. <a href={hashscanContract(p2.pools.underwriter.guard)} {...ext}>contract</a></p></div>
        <div className="card"><h4>Protected payout changes</h4><p>The <a href={sepAddr(blox.account)} {...ext}>Bloxchain account</a> holds the ENS set-text role. The agent may only request; the owner approves by signed message.</p></div>
      </div>
      <h3>Allowed vs rejected actions (Sepolia)</h3>
      <div className="tbl"><table><thead><tr><th>Action</th><th>Result</th><th>Evidence</th></tr></thead><tbody>
        <tr><td>Agent-signed (spoofed) payout change</td><td><Tag t="rejected on-chain" kind="bad" /> SignerNotAuthorized</td><td><a href={sepTx("0x50cd1c24e54c66514d654b22c6f33a0ffa96fa1c686e77028ede5fbad1531d54")} {...ext}>0x50cd1c24…1d54</a></td></tr>
        <tr><td>Owner-signed payout rotation</td><td><Tag t="allowed" kind="ok" /></td><td><a href={sepTx("0x3db265603dc0a2e2960d0a998a0bb5d0279128a0ce01554b5d9ad1909631bfe6")} {...ext}>0x3db26560…bfe6</a></td></tr>
        <tr><td>Owner-signed restore</td><td><Tag t="allowed" kind="ok" /></td><td><a href={sepTx("0x22186daadaeb932fef942b9a76b0b20f6ec2b792f359714a6bdb51ccce468bc4")} {...ext}>0x22186daa…68bc4</a></td></tr>
        <tr><td>Prompt-injected memo asking for a larger advance</td><td><Tag t="blocked" kind="bad" /> by the financial authority</td><td><a href="#/app/lab">try it in the Live Lab</a></td></tr>
        <tr><td>Second lender pledging the same obligation</td><td><Tag t="reverted" kind="bad" /> AlreadyPledged</td><td><a href={hashscanTx("0x87217e29995f4def749b61a4b23436883bb1906364a85b8e71d979f6dc66f884")} {...ext}>0x87217e29…f884</a></td></tr>
      </tbody></table></div>
      <p className="muted">While the ENS payout record differs from the registry snapshot, the Challenger raises a hard "payout mismatch" objection and the underwriter does not finance.</p>
    </section>
  );

  if (route === "lab") body = (
    <section>
      <h2>Live Lab</h2>
      <p className="sub">Create an obligation and watch the real agents handle it on Hedera testnet. Every run writes real HCS messages and, if financed, real contract transactions.</p>
      <TryIt onDone={load} />
      <Disclosure />
    </section>
  );

  if (route === "explorer") body = (
    <section>
      <h2>Protocol Explorer</h2>
      <p className="sub">Three layers, each with a native primitive. Every link opens the public explorer.</p>
      <div className="grid">
        <div className="card layer"><h4>Hedera · evidence and settlement</h4>
          <dl className="kv">
            <dt>Registry</dt><dd><a href={hashscanContract(cfg.registry)} {...ext}>{short(cfg.registry)}</a></dd>
            <dt>Settlement</dt><dd><a href={hashscanContract(p2.collection)} {...ext}>{short(p2.collection)}</a> (HIP-1215 via 0x16b)</dd>
            <dt>Finance pool</dt><dd><a href={hashscanContract(p2.pools.underwriter.pool)} {...ext}>{short(p2.pools.underwriter.pool)}</a></dd>
            <dt>Authority</dt><dd><a href={hashscanContract(p2.pools.underwriter.guard)} {...ext}>{short(p2.pools.underwriter.guard)}</a></dd>
            <dt>Lender 2 pool</dt><dd><a href={hashscanContract(p2.pools["competing-lender"].pool)} {...ext}>{short(p2.pools["competing-lender"].pool)}</a></dd>
            <dt>ERC-8004</dt><dd><a href={hashscanContract(erc8004.registry)} {...ext}>{short(erc8004.registry)}</a></dd>
          </dl>
        </div>
        <div className="card layer e"><h4>ENSv2 · identity and discovery</h4>
          <dl className="kv">
            <dt>Name</dt><dd><a href={ensApp(ens.name)} {...ext}>{ens.name}</a></dd>
            <dt>Resolver</dt><dd><a href={sepAddr(ens.resolver)} {...ext}>{short(ens.resolver)}</a></dd>
            <dt>Subregistry</dt><dd><a href={sepAddr(ens.subregistry)} {...ext}>{short(ens.subregistry)}</a></dd>
            <dt>Records</dt><dd>mandates, payout, SLA terms, agent endpoint + capabilities</dd>
          </dl>
        </div>
        <div className="card layer b"><h4>Bloxchain · governed authority</h4>
          <dl className="kv">
            <dt>Account</dt><dd><a href={sepAddr(blox.account)} {...ext}>{short(blox.account)}</a></dd>
            <dt>Owner</dt><dd>{short(blox.owner)}</dd>
            <dt>Guards</dt><dd>{blox.operationName} on the ENS resolver</dd>
            <dt>Path</dt><dd>signed meta-transaction approval</dd>
          </dl>
        </div>
      </div>
      <h3>HCS evidence topics</h3>
      <div className="tbl"><table><thead><tr><th>Topic</th><th>ID</th><th>Messages read</th></tr></thead><tbody>
        {Object.entries(topics).map(([k, t]) => <tr key={k}><td>{k}</td><td><a href={hashscanTopic(t)} {...ext}>{t}</a></td><td>{all.filter((e) => e.kind === k).length}</td></tr>)}
      </tbody></table></div>
      <h3>Signatures</h3>
      <p className="muted">Every HCS envelope is signed by its agent's key and re-verified in your browser: {status}. Acceptances are EIP-712; owner approvals are EIP-712; Bloxchain approvals are signed meta-transactions.</p>
      <h3>Recent transactions</h3>
      <div className="tbl"><table><thead><tr><th>Event</th><th>By</th><th>Tx</th></tr></thead><tbody>
        {[...byType("FUNDED"), ...byType("FUNDING_REVERTED")].sort((a, b) => b.seq - a.seq).slice(0, 15).map((f) => { const b = B(f); return <tr key={f.seq}><td>{f.env!.type}</td><td>{f.env?.role}</td><td>{b.fundTx ? <a href={hashscanTx(b.fundTx)} {...ext}>{short(b.fundTx)}</a> : <span className="muted">{b.revertReason ?? ""}</span>}</td></tr>; })}
      </tbody></table></div>
    </section>
  );

  return (
    <>
      <style>{css}</style>
      <header className="top">
        <div className="bar">
          <a className="logo" href="#/">accepted<span>.</span></a>
          <nav className="links">{ROUTES.map(([k, l]) => <a key={k} href={`#/app/${k}`} className={route === k ? "on" : ""}>{l}</a>)}</nav>
          <a className="net" href="#/">← About Accepted</a>
        </div>
      </header>
      <main>
        {body}
        <footer className="muted">accepted. · Hedera testnet + Sepolia · demo data is builder-created · reads live from the mirror node and JSON-RPC</footer>
      </main>
    </>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><Root /></StrictMode>);
