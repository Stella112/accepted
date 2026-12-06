// Accepted: read-only dashboard. Every row comes from signed HCS envelopes on the Hedera testnet mirror
// node (signature re-verified in the browser) and contract state read over JSON-RPC. Nothing is stored here.
import { StrictMode, useEffect, useMemo, useState } from "react";
import { createRoot } from "react-dom/client";
import type { Hex } from "viem";
import { TryIt } from "./try.tsx";
import { cfg, collectionStatus, hashscanContract, hashscanTopic, hashscanTx, mirrorMsg, readAll, topics, tusd, type Entry } from "./data.ts";

type Row = {
  id: string;
  invoice?: Entry;
  review?: Entry;
  memos: Entry[];
  funding: Entry[];
};

const css = `
body{font-family:system-ui,-apple-system,Segoe UI,sans-serif;margin:0;background:#fafafa;color:#1b1b1b}
main{max-width:1200px;margin:0 auto;padding:24px}
h1{font-size:22px;margin:0 0 4px} h2{font-size:17px;margin:28px 0 8px}
.muted{color:#666;font-size:13px} .note{background:#fff8e1;border:1px solid #f0d78c;padding:10px 12px;border-radius:6px;font-size:13px;margin:12px 0}
table{border-collapse:collapse;width:100%;background:#fff;font-size:13px} th,td{border-bottom:1px solid #eee;padding:7px 8px;text-align:left;vertical-align:top}
th{background:#f3f3f3;font-weight:600} a{color:#0b57d0;text-decoration:none} a:hover{text-decoration:underline}
.tag{display:inline-block;padding:1px 7px;border-radius:10px;font-size:12px;font-weight:600}
.ok{background:#e3f4e8;color:#17663a}.bad{background:#fde7e7;color:#a3261f}.mid{background:#fff1d6;color:#8a5800}.grey{background:#eee;color:#555}
details summary{cursor:pointer} pre{white-space:pre-wrap;word-break:break-word;font-size:12px;background:#f6f6f6;padding:8px;border-radius:4px;margin:6px 0}
button{font:inherit;padding:5px 12px;border:1px solid #ccc;background:#fff;border-radius:5px;cursor:pointer}
button:disabled{opacity:.5;cursor:default} button.primary{background:#0b57d0;color:#fff;border-color:#0b57d0;padding:8px 18px}
.try{background:#fff;border:1px solid #dbe4f5;border-radius:8px;padding:4px 18px 14px;margin:18px 0}
.presets{display:flex;flex-wrap:wrap;gap:6px}
.form{display:grid;grid-template-columns:repeat(auto-fill,minmax(210px,1fr));gap:10px 14px;margin:8px 0}
.form label{display:flex;flex-direction:column;font-size:13px;gap:3px} .form .wide{grid-column:1/-1}
.form input,.form select,.form textarea{font:inherit;font-size:16px;padding:6px 8px;border:1px solid #ccc;border-radius:5px} .form textarea{min-height:56px}
.job pre{max-height:260px;overflow:auto}
`;

const Tag = ({ t, kind }: { t: string; kind: "ok" | "bad" | "mid" | "grey" }) => <span className={`tag ${kind}`}>{t}</span>;
const actionKind = (a: string) => (a === "FUND_FULL" ? "ok" : a === "REJECT" ? "bad" : "mid");
const short = (h: string) => `${h.slice(0, 8)}…${h.slice(-4)}`;
const B = (e?: Entry) => (e?.env?.body ?? {}) as Record<string, any>; // eslint-disable-line @typescript-eslint/no-explicit-any -- untyped JSON envelope bodies, rendered only

function MsgLink({ e }: { e: Entry }) {
  return (
    <a href={mirrorMsg(e.topic, e.seq)} target="_blank" rel="noreferrer" title={`${e.kind} topic ${e.topic}`}>
      {e.kind}#{e.seq}
    </a>
  );
}

function App() {
  const [entries, setEntries] = useState<Entry[] | null>(null);
  const [err, setErr] = useState<string>();
  const [coll, setColl] = useState<Record<string, string>>({});
  const load = () => {
    setErr(undefined);
    readAll().then(setEntries).catch((e: Error) => setErr(e.message));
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

  const memos = (entries ?? []).filter((e) => e.env?.type === "DECISION_MEMO").sort((a, b) => b.seq - a.seq);
  const ledger = (entries ?? []).filter((e) => e.kind === "ledger");
  const reflections = (entries ?? []).filter((e) => e.env?.type === "REFLECTION");
  const badSig = (entries ?? []).filter((e) => !e.sigOk).length;
  const p2 = cfg.phase2!;

  return (
    <main>
      <style>{css}</style>
      <h1>Accepted: invoice acceptance, underwriting and collection</h1>
      <div className="muted">Hedera testnet (money + evidence) and Sepolia (ENS + Bloxchain). Tables read live from the mirror node and JSON-RPC; "Try it" runs the real agents on your invoice.</div>
      <div className="note">
        <b>Real vs simulated.</b> Transactions, HCS messages and signatures are real testnet records. Every organisation, invoice,
        purchase order and delivery receipt is demo data created by the builder. tUSD is a builder-minted test token. All agent
        accounts (buyer, seller, underwriter, competing lender) and the HCS fee payer are builder-owned. Buyer escrow is builder-funded.
      </div>
      <div className="muted">
        Contracts: <a href={hashscanContract(cfg.registry)} target="_blank" rel="noreferrer">ObligationRegistry</a> ·{" "}
        <a href={hashscanContract(p2.collection)} target="_blank" rel="noreferrer">Collection (HIP-1215)</a> ·{" "}
        <a href={hashscanContract(p2.pools.underwriter.pool)} target="_blank" rel="noreferrer">Underwriter pool</a> ·{" "}
        <a href={hashscanContract(p2.pools.underwriter.guard)} target="_blank" rel="noreferrer">PolicyGuard</a> ·{" "}
        <a href={hashscanContract(p2.pools["competing-lender"].pool)} target="_blank" rel="noreferrer">Competing lender pool</a>
        <br />
        HCS topics:{" "}
        {Object.entries(topics).map(([k, t]) => (
          <span key={k}>
            <a href={hashscanTopic(t)} target="_blank" rel="noreferrer">{k} {t}</a>{" "}
          </span>
        ))}
      </div>
      <p>
        <button onClick={load}>Refresh</button>{" "}
        {entries ? <span className="muted">{entries.length} signed messages read; {badSig === 0 ? "all signatures valid" : `${badSig} invalid or unsigned (shown flagged)`}</span> : err ? <span className="tag bad">{err}</span> : <span className="muted">loading…</span>}
      </p>

      <TryIt onDone={load} />

      <h2>Invoices</h2>
      <table>
        <thead>
          <tr><th>Invoice</th><th>Buyer (entity → group)</th><th>Face tUSD</th><th>Buyer review</th><th>Decision</th><th>Funding</th><th>Collection</th></tr>
        </thead>
        <tbody>
          {rows.map((r) => {
            const inv = B(r.invoice);
            const rev = r.review?.env;
            const failed = ((rev?.body.checks as { name: string; ok: boolean }[] | undefined) ?? []).filter((c) => !c.ok).map((c) => c.name);
            return (
              <tr key={r.id}>
                <td>
                  <b>{inv.invoiceNumber}</b> <MsgLink e={r.invoice!} />
                  <div className="muted" title={r.id}>{short(r.id)}{inv.urgency === "urgent" ? " · urgent" : ""}</div>
                </td>
                <td>{inv.buyerEntity} → {inv.buyerOrg}</td>
                <td>{tusd(inv.amount)}</td>
                <td>
                  {rev ? <Tag t={rev.type === "INVOICE_ACCEPTED" ? "accepted" : "rejected"} kind={rev.type === "INVOICE_ACCEPTED" ? "ok" : "bad"} /> : <Tag t="none" kind="grey" />}{" "}
                  {r.review && <MsgLink e={r.review} />}
                  {failed.length > 0 && <div className="muted">{failed.join(", ")}</div>}
                  {rev?.body.acceptTx ? <div><a href={hashscanTx(String(rev.body.acceptTx))} target="_blank" rel="noreferrer">EIP-712 accept tx</a></div> : null}
                </td>
                <td>
                  {r.memos.map((m) => {
                    const memo = B(m).memo;
                    return (
                      <div key={m.seq}>
                        <Tag t={memo.chosen.action} kind={actionKind(memo.chosen.action)} /> {tusd(memo.chosen.advance)} @ {memo.chosen.discountBps} bps <MsgLink e={m} />
                        <div className="muted">{m.env?.role} · challenger {memo.challenger.verdict} · {memo.producer}</div>
                      </div>
                    );
                  })}
                </td>
                <td>
                  {r.funding.map((f) => {
                    const b = B(f);
                    const t = f.env!.type;
                    return (
                      <div key={f.seq}>
                        <Tag t={t} kind={t === "FUNDED" ? "ok" : t === "FUNDING_REVERTED" ? "bad" : "grey"} /> <span className="muted">{f.env?.role}</span>{" "}
                        {b.fundTx && <a href={hashscanTx(b.fundTx)} target="_blank" rel="noreferrer">tx</a>}
                        {b.revertReason && <div className="muted">{b.revertReason}</div>}
                        {b.reason && <div className="muted">{b.reason}</div>}
                      </div>
                    );
                  })}
                </td>
                <td>{coll[r.id] ?? ""}</td>
              </tr>
            );
          })}
        </tbody>
      </table>

      <h2>Decision memos (newest first)</h2>
      {memos.map((m) => {
        const b = B(m);
        const memo = b.memo;
        return (
          <details key={m.seq}>
            <summary>
              <MsgLink e={m} /> <Tag t={memo.chosen.action} kind={actionKind(memo.chosen.action)} /> {tusd(memo.chosen.advance)} tUSD @ {memo.chosen.discountBps} bps · challenger{" "}
              <Tag t={memo.challenger.verdict} kind={memo.challenger.verdict === "AGREE" ? "ok" : "mid"} /> · policy dry-run {memo.guardrails.policyDryRun} · {memo.producer} ·{" "}
              <span className="muted">{short(memo.obligationId)} · hash {short(b.memoHash)}</span> {m.sigOk ? "" : <Tag t="BAD SIG" kind="bad" />}
            </summary>
            <pre>{memo.rationale}</pre>
            {memo.challenger.objections.length > 0 && <pre>{"Challenger objections:\n- " + memo.challenger.objections.join("\n- ")}</pre>}
            <pre>{"Quote: " + JSON.stringify(memo.chosen.quote) + "\nOptions: " + JSON.stringify(memo.options)}</pre>
          </details>
        );
      })}

      <h2>Reflections (predicted vs actual loss)</h2>
      {reflections.length === 0 ? <div className="muted">none yet</div> : (
        <table><tbody>{reflections.map((e) => { const b = B(e); return <tr key={e.seq}><td><MsgLink e={e} /></td><td>{b.buyerOrg}</td><td>{b.outcome}</td><td>predicted EL {tusd(b.predictedExpectedLoss)} · actual {tusd(b.actualLoss)}</td><td>PD {b.pdBeforeBps} → {b.pdAfterBps} bps</td></tr>; })}</tbody></table>
      )}

      <h2>Revenue and cost ledger</h2>
      {ledger.length === 0 ? <div className="muted">no ledger entries on topic {topics.ledger} yet</div> : (
        <>
          <div className="muted">Every counterparty in this demo is builder-owned (tag shown per row). No external revenue is claimed.</div>
          <table>
            <thead><tr><th>HCS</th><th>Kind</th><th>Source</th><th>Amount</th><th>Counterparty</th><th>Tag</th><th>Tx / detail</th></tr></thead>
            <tbody>
              {ledger.map((e) => {
                const b = B(e);
                const amt = b.asset === "tUSD(6dp)" ? `${tusd(b.amount)} tUSD` : b.asset === "HBAR(tinybar)" ? `${Number(b.amount ?? 0) / 1e8} HBAR` : "";
                const tx = String(b.tx ?? "");
                const txLink = tx.startsWith("0x") ? hashscanTx(tx) : tx.includes("@") ? `https://hashscan.io/testnet/transaction/${tx.replace("@", "-").replace(/\.(\d+)$/, "-$1")}` : "";
                return (
                  <tr key={e.seq}>
                    <td><MsgLink e={e} /></td>
                    <td>{b.kind ? <Tag t={b.kind} kind={b.kind === "REVENUE" ? "ok" : "mid"} /> : e.env?.type}</td>
                    <td>{b.source ?? e.env?.type}</td>
                    <td>{amt}</td>
                    <td>{b.counterparty}</td>
                    <td>{b.counterpartyTag}</td>
                    <td>{txLink ? <a href={txLink} target="_blank" rel="noreferrer">{tx.slice(0, 24)}</a> : <span className="muted">{b.source === "runway-snapshot" ? JSON.stringify(b.ref) : ""}</span>}</td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </>
      )}
    </main>
  );
}

createRoot(document.getElementById("root")!).render(<StrictMode><App /></StrictMode>);
