// accepted. landing page: explains the product. All claims here match docs/TRUTH.md; no unsourced statistics.
import type { ReactNode } from "react";

export const landingCss = `
.lp{background:#fff;color:#1a1a19;font-family:Inter,ui-sans-serif,-apple-system,"Segoe UI",system-ui,sans-serif;-webkit-font-smoothing:antialiased}
.lp a{color:inherit}
.lp .wrap{max-width:1080px;margin:0 auto;padding:0 24px}
.lp .ribbon{background:#1a1a19;color:#fff;text-align:center;font-size:13.5px;padding:9px 16px}
.lp .ribbon a{color:#fff;text-decoration:underline}
.lp .nav{display:flex;align-items:center;justify-content:space-between;padding:20px 0}
.lp .brand{font-weight:650;font-size:18px;letter-spacing:-.02em;text-decoration:none;display:flex;align-items:center;gap:7px}
.lp .brand i{width:9px;height:9px;border-radius:50%;background:#1d4d3a;display:inline-block}
.lp .nav nav{display:flex;gap:22px;font-size:14.5px;color:#55554f} .lp .nav nav a{text-decoration:none} .lp .nav nav a:hover{color:#1a1a19}
@media(max-width:720px){.lp .nav nav .hide{display:none}}
.lp .pill{display:inline-flex;align-items:center;gap:8px;background:#1a1a19;color:#fff !important;border-radius:999px;padding:12px 22px;font-size:15px;font-weight:560;text-decoration:none;border:1px solid #1a1a19}
.lp .pill.light{background:#fff;color:#1a1a19 !important;border-color:#dedcd6} .lp .pill:hover{opacity:.9}
.lp .hero{text-align:center;padding:90px 0 70px}
.lp .hero h1{font-size:clamp(38px,7vw,68px);line-height:1.08;letter-spacing:-.035em;font-weight:620;margin:0 auto 22px;max-width:900px}
.lp .ico{display:inline-block;width:.78em;height:.78em;vertical-align:-.04em;margin:0 .08em}
.lp .hero p{font-size:18px;color:#55554f;max-width:620px;margin:0 auto 30px;line-height:1.55}
.lp .cta{display:flex;gap:10px;justify-content:center;flex-wrap:wrap}
.lp .powered{margin-top:22px;font-size:13.5px;color:#8a8a83}
.lp section.block{padding:80px 0;border-top:1px solid #efeee9}
.lp .eyebrow{font-size:14px;font-weight:600;margin-bottom:12px;display:flex;align-items:center;gap:8px}
.lp h2{font-size:clamp(28px,4.4vw,40px);line-height:1.12;letter-spacing:-.03em;font-weight:620;margin:0 0 14px;max-width:720px}
.lp .intro{font-size:17px;color:#55554f;max-width:640px;line-height:1.6;margin:0 0 40px}
.lp .feat{display:grid;grid-template-columns:repeat(3,1fr);gap:34px 30px} @media(max-width:820px){.lp .feat{grid-template-columns:1fr 1fr}} @media(max-width:540px){.lp .feat{grid-template-columns:1fr}}
.lp .feat h4{font-size:15.5px;margin:12px 0 6px;font-weight:600;display:flex;align-items:center;gap:8px} .lp .feat p{margin:0;color:#61615a;font-size:14.5px;line-height:1.55}
.lp .fi{width:34px;height:34px;border-radius:9px;display:flex;align-items:center;justify-content:center;background:#f4f3ef}
.lp .soon{font-size:10.5px;font-weight:700;letter-spacing:.04em;background:#f1ecdd;color:#7a5a00;border-radius:5px;padding:2px 6px}
.lp .live{font-size:10.5px;font-weight:700;letter-spacing:.04em;background:#e6efe9;color:#1d4d3a;border-radius:5px;padding:2px 6px}
.lp .steps{display:grid;grid-template-columns:repeat(6,1fr);gap:10px;counter-reset:s} @media(max-width:900px){.lp .steps{grid-template-columns:repeat(3,1fr)}} @media(max-width:540px){.lp .steps{grid-template-columns:1fr 1fr}}
.lp .step{border:1px solid #e9e7e1;border-radius:14px;padding:16px;background:#fcfcfa;counter-increment:s}
.lp .step:before{content:counter(s,decimal-leading-zero);font-size:12px;color:#8a8a83;font-weight:600}
.lp .step b{display:block;margin:6px 0 4px;font-size:15.5px} .lp .step span{font-size:13.5px;color:#61615a;line-height:1.45;display:block}
.lp .step.opt{border-style:dashed;background:#fff}
.lp .bento{display:grid;grid-template-columns:repeat(6,1fr);gap:14px} .lp .bento>div{border:1px solid #e9e7e1;border-radius:18px;padding:22px;background:#fcfcfa}
.lp .b-4{grid-column:span 4}.lp .b-2{grid-column:span 2}.lp .b-3{grid-column:span 3} @media(max-width:820px){.lp .b-4,.lp .b-2,.lp .b-3{grid-column:span 6}}
.lp .bento h4{margin:0 0 6px;font-size:16px;font-weight:600} .lp .bento p{margin:0;color:#61615a;font-size:14.5px;line-height:1.55}
.lp .mock{margin-top:16px;background:#fff;border:1px solid #ecebe6;border-radius:12px;padding:12px 14px;font-size:13px}
.lp .mock .r{display:flex;justify-content:space-between;gap:10px;padding:7px 0;border-bottom:1px solid #f2f1ec} .lp .mock .r:last-child{border:0}
.lp .mock .k{color:#8a8a83} .lp .chip{font-size:11.5px;font-weight:600;border-radius:999px;padding:2px 8px;background:#e6efe9;color:#1d4d3a} .lp .chip.r{background:#f7e6e3;color:#9b2c22} .lp .chip.a{background:#f5edd8;color:#7a5200}
.lp pre.memo{margin:14px 0 0;background:#1a1a19;color:#e8e6df;border-radius:12px;padding:14px;font-size:12.5px;line-height:1.5;white-space:pre-wrap;overflow:auto}
.lp table.rv{width:100%;border-collapse:collapse;font-size:14.5px} .lp table.rv td,.lp table.rv th{padding:11px 10px;border-bottom:1px solid #efeee9;text-align:left;vertical-align:top} .lp table.rv th{font-size:12.5px;color:#8a8a83;font-weight:600;text-transform:uppercase;letter-spacing:.04em}
.lp .final{text-align:center;padding:100px 0;border-top:1px solid #efeee9} .lp .final h2{margin:0 auto 14px} .lp .final p{color:#55554f;font-size:17px;margin:0 auto 28px;max-width:560px}
.lp footer{border-top:1px solid #efeee9;padding:28px 0 40px;font-size:13.5px;color:#8a8a83;display:flex;justify-content:space-between;flex-wrap:wrap;gap:10px}
.lp footer a{text-decoration:none;margin-right:16px} .lp footer a:hover{color:#1a1a19}
`;

// Small hand-drawn icons (own artwork).
const I = {
  check: (c = "#1d4d3a") => <svg className="ico" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="10" fill={c} /><path d="M7.5 12.5l3 3 6-6.5" stroke="#fff" strokeWidth="2.4" strokeLinecap="round" strokeLinejoin="round" /></svg>,
  coin: (c = "#d08a12") => <svg className="ico" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9.5" stroke={c} strokeWidth="3" /><path d="M12 7v10M9.5 9.5h4a1.6 1.6 0 010 3.2h-3a1.6 1.6 0 000 3.2h4" stroke={c} strokeWidth="2" strokeLinecap="round" /></svg>,
  clock: (c = "#3d6fb6") => <svg className="ico" viewBox="0 0 24 24" fill="none"><circle cx="12" cy="12" r="9.5" stroke={c} strokeWidth="3" /><path d="M12 7v5.5l3.5 2" stroke={c} strokeWidth="2.6" strokeLinecap="round" /></svg>,
};
const Fi = ({ d, c = "#1d4d3a" }: { d: string; c?: string }) => <div className="fi"><svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke={c} strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg></div>;
const P = {
  doc: "M7 3h7l5 5v13H7zM14 3v5h5M10 13h6M10 17h6",
  sign: "M4 19c3-1 4-8 7-8s1 6 4 6 3-3 5-3M4 21h16",
  match: "M4 7h7M4 12h7M4 17h7M15 7l2 2 3-4M15 14l2 2 3-4",
  brain: "M12 4a3 3 0 00-3 3 3 3 0 00-3 3 3 3 0 001 5 3 3 0 005 3V4zM12 4a3 3 0 013 3 3 3 0 013 3 3 3 0 01-1 5 3 3 0 01-5 3",
  shield: "M12 3l8 3v6c0 5-3.5 8-8 9-4.5-1-8-4-8-9V6z M9 12l2 2 4-4",
  scale: "M12 4v16M5 20h14M6 8h12M6 8l-3 6h6zM18 8l-3 6h6z",
  clock: "M12 3a9 9 0 110 18 9 9 0 010-18zM12 7v5l3 2",
  bolt: "M13 2L4 14h7l-1 8 9-12h-7z",
  key: "M15 7a4 4 0 11-4 4M11 11l-8 8M6 16l2 2M8 14l2 2",
  id: "M4 5h16v14H4zM8 10a2 2 0 104 0 2 2 0 00-4 0M7 16c1-2 5-2 6 0M15 9h3M15 13h3",
  link: "M10 14a4 4 0 005.7 0l3-3a4 4 0 00-5.7-5.7l-1 1M14 10a4 4 0 00-5.7 0l-3 3a4 4 0 005.7 5.7l1-1",
  ledger: "M5 4h14v16H5zM9 8h6M9 12h6M9 16h4",
  coin: "M12 3a9 9 0 110 18 9 9 0 010-18zM12 7v10M9.5 9.5h4a1.6 1.6 0 010 3.2h-3a1.6 1.6 0 000 3.2h4",
  eye: "M2 12s4-7 10-7 10 7 10 7-4 7-10 7S2 12 2 12zM12 9a3 3 0 110 6 3 3 0 010-6",
};
const F = ({ d, c, t, tag, children }: { d: string; c?: string; t: string; tag?: "live" | "soon"; children: ReactNode }) => (
  <div><Fi d={d} c={c} /><h4>{t}{tag === "soon" && <span className="soon">PLANNED</span>}{tag === "live" && <span className="live">LIVE</span>}</h4><p>{children}</p></div>
);

export function Landing() {
  return (
    <div className="lp">
      <style>{landingCss}</style>
      <div className="ribbon">Live on Hedera testnet and Sepolia. <a href="#/app/owed">Create an obligation and watch the agents work →</a></div>
      <div className="wrap">
        <div className="nav">
          <a className="brand" href="#/"><i />accepted.</a>
          <nav><a className="hide" href="#how">How it works</a><a className="hide" href="#finance">Finance</a><a className="hide" href="#trust">Trust</a><a href="#/app/overview">Open the app</a></nav>
        </div>

        <div className="hero">
          <h1>Every {I.check()} obligation.<br />Verified, {I.coin()} financed, {I.clock()} settled.</h1>
          <p>The financial trust layer for businesses and autonomous agents. Turn commercial commitments into verifiable obligations, unlock working capital and automate settlement under governed financial authority.</p>
          <div className="cta"><a className="pill" href="#/app/overview">Choose your role</a><a className="pill light" href="#/app/owed">Create an obligation</a></div>
          <div className="powered">Powered by Hedera, ENSv2 and Bloxchain</div>
        </div>
      </div>

      <section className="block"><div className="wrap">
        <div className="eyebrow" style={{ color: "#9b2c22" }}>The problem</div>
        <h2>Money moves on promises nobody can check.</h2>
        <p className="intro">Invoices, service credits and refunds are claims. A lender can't easily tell whether an invoice is real, whether the buyer actually agreed to it, or whether someone else has already financed it. Bank details get swapped. And now software agents are starting to spend and get paid with no clear limits on what they may do.</p>
        <div className="feat">
          <F d={P.doc} c="#9b2c22" t="Unverifiable claims">An invoice is a PDF. Nothing ties it to a purchase order, a delivery, or the buyer's agreement.</F>
          <F d={P.link} c="#9b2c22" t="Double financing">The same receivable can be pledged to several lenders, and each finds out too late.</F>
          <F d={P.key} c="#9b2c22" t="Spoofed payout changes">A single "please pay this new account" message can redirect the money.</F>
        </div>
      </div></section>

      <section className="block" id="how"><div className="wrap">
        <div className="eyebrow" style={{ color: "#1d4d3a" }}>{I.check()} Accepted Verify</div>
        <h2>The counterparty's signature is the trust anchor.</h2>
        <p className="intro">An obligation is a promise to pay with terms, proof of performance and enforcement. Accepted only treats it as real once the party who owes the money has checked it and signed exactly those terms.</p>
        <div className="steps">
          <div className="step"><b>Create</b><span>Terms and evidence hashes are posted to a public Hedera log.</span></div>
          <div className="step"><b>Verify</b><span>Checked against the purchase order, delivery receipt and the buyer's mandate.</span></div>
          <div className="step"><b>Accept</b><span>The counterparty signs the exact terms version (EIP-712).</span></div>
          <div className="step opt"><b>Finance</b><span>Optional: capital is advanced early at a discount.</span></div>
          <div className="step"><b>Collect</b><span>A scheduled on-chain call fires on the due date.</span></div>
          <div className="step"><b>Settle</b><span>The financier is repaid, plus a late fee if late; the rest goes to the payee.</span></div>
        </div>
        <p className="intro" style={{ marginTop: 18, fontSize: 15 }}>Financing is optional. Claims, refunds and other obligations can proceed directly to authorized settlement.</p>
        <div className="feat">
          <F d={P.match} t="Three-way match">Obligation vs purchase order vs signed delivery receipt. Each receipt and PO line can back only one obligation.</F>
          <F d={P.sign} t="Versioned acceptance">The signature covers one terms version. Any change makes a new version and voids the old acceptance.</F>
          <F d={P.eye} t="Hash-only evidence">Documents stay private; only their hashes and a Merkle root of the line items go on-chain.</F>
        </div>
      </div></section>

      <section className="block"><div className="wrap">
        <div className="eyebrow">One registry, many obligations</div>
        <h2>Invoices are the first application, not the whole product.</h2>
        <p className="intro">The same registry, evidence log and settlement engine works for any promise to pay. Two types work on testnet today; the rest are honest next steps.</p>
        <div className="feat">
          <F d={P.doc} t="Invoices" tag="live">Supplier invoices accepted by the buyer's agent, optionally financed, collected on the due date.</F>
          <F d={P.bolt} t="SLA credits" tag="live">A provider-signed uptime record is checked against SLA terms stored in ENS, and the credit owed becomes an obligation.</F>
          <F d={P.clock} t="Detention claims" tag="soon">Same registry and evidence model; a claim-specific verifier is not built yet.</F>
          <F d={P.coin} t="Refunds" tag="soon">Would settle directly without financing.</F>
          <F d={P.brain} t="Agent purchases" tag="soon">Mandate-bound agent spending. Mandates exist today; the purchase flow does not.</F>
          <F d={P.id} t="Freelancer milestones" tag="soon">Milestone acceptance treated as an obligation.</F>
        </div>
      </div></section>

      <section className="block" id="finance"><div className="wrap">
        <div className="eyebrow" style={{ color: "#b07410" }}>{I.coin()} Accepted Finance</div>
        <h2>An underwriter that reasons, and a second agent that argues back.</h2>
        <p className="intro">For each accepted obligation an AI underwriter reads live data, considers its options and writes a decision memo. A Challenger agent tries to refute it. Then a contract checks the decision, and the model cannot override it.</p>
        <div className="bento">
          <div className="b-4">
            <h4>Every decision has a memo</h4>
            <p>Inputs, options, expected loss, price and rationale are hashed and published to Hedera before any money moves. The funding transaction references the memo.</p>
            <pre className="memo">{`action      FUND_PARTIAL   advance 9,000 tUSD @ 210 bps
liquidity   C − A − R − L − P ≥ 0   ✓
exposure    globex group (US + EU entities) near cap
challenger  DISAGREE → "concentration across subnames"
authority   dry-run PASS · owner approval not required`}</pre>
            <p style={{ marginTop: 8, fontSize: 12.5, color: "#8a8a83" }}>Illustrative layout. Real memos are in the dashboard, labelled live LLM or mock replay.</p>
          </div>
          <div className="b-2"><h4>Five possible actions</h4><p>Fund in full, fund partially, counter-offer, request capital, or reject.</p>
            <div className="mock"><div className="r"><span>Clean invoice</span><span className="chip">FUND_FULL</span></div><div className="r"><span>Inflated vs PO</span><span className="chip r">REJECT</span></div><div className="r"><span>Liquidity tight</span><span className="chip a">COUNTER</span></div><div className="r"><span>Group near cap</span><span className="chip a">PARTIAL</span></div></div>
          </div>
          <div className="b-3"><h4>Price of urgency</h4><p>Quote = funding cost + expected loss + operating cost + liquidity premium + margin, never above the maximum discount the seller signed.</p></div>
          <div className="b-3"><h4>Competing lenders</h4><p>A second underwriter with its own pool quotes too. Whoever funds first holds the pledge; a duplicate pledge reverts on-chain.</p></div>
          <div className="b-2"><h4>Unpaid ≠ cash</h4><p>Receivables never count as liquidity. Reserves are sized from expected loss.</p></div>
          <div className="b-2"><h4>Exposure by group</h4><p>Caps apply per organisation, so splitting across subsidiaries doesn't dodge them.</p></div>
          <div className="b-2"><h4>Reflect</h4><p>After settlement, predicted vs actual loss updates the buyer's risk estimate.</p></div>
        </div>
      </div></section>

      <section className="block"><div className="wrap">
        <div className="eyebrow" style={{ color: "#3d6fb6" }}>{I.clock()} Accepted Collect</div>
        <h2>Settlement that runs itself on the due date.</h2>
        <p className="intro">When an obligation is financed, the same transaction schedules its collection with Hedera's native scheduler (HIP-1215). No keeper bot, no reminder emails.</p>
        <div className="feat">
          <F d={P.bolt} c="#3d6fb6" t="Atomic financing">Pledge check, transfer and schedule creation succeed or revert together.</F>
          <F d={P.clock} c="#3d6fb6" t="Late fees and early pay">Late after the grace period means a fee; paying early needs the financier's authorization.</F>
          <F d={P.shield} c="#3d6fb6" t="Payout snapshot">The supplier's payout address is frozen at financing, so it can't be redirected afterwards.</F>
        </div>
      </div></section>

      <section className="block" id="trust"><div className="wrap">
        <div className="eyebrow">Governed authority</div>
        <h2>Agents act. Humans set the limits.</h2>
        <p className="intro">Each layer uses the chain with the right native tool. The link between chains is signed messages and hashes, not a bridge.</p>
        <table className="rv"><thead><tr><th>Layer</th><th>What it does</th><th>Where</th></tr></thead><tbody>
          <tr><td><b>Hedera</b><br /><span style={{ color: "#8a8a83" }}>evidence and settlement</span></td><td>Public consensus log for every message, the obligation registry, finance pools, scheduled settlement, agent identities (ERC-8004).</td><td>Hedera testnet</td></tr>
          <tr><td><b>ENSv2</b><br /><span style={{ color: "#8a8a83" }}>identity and discovery</span></td><td>Spending mandates, payout accounts and SLA terms live in ENS records, and agents read them live. Each agent has a name with endpoint and capability records.</td><td>Sepolia</td></tr>
          <tr><td><b>Bloxchain</b><br /><span style={{ color: "#8a8a83" }}>governed authority</span></td><td>Payout changes go through a Bloxchain account: the agent can only request, the owner approves by signature. A spoofed change is rejected on-chain.</td><td>Sepolia</td></tr>
        </tbody></table>
        <div className="feat" style={{ marginTop: 40 }}>
          <F d={P.shield} t="Financial authority contract">Exposure caps, the liquidity rule, maximum discount, and owner approval above a size threshold.</F>
          <F d={P.key} t="Earned authority">The agent's limit grows only from on-time, unrelated settlements, is capped, and the owner can revoke it.</F>
          <F d={P.ledger} t="Open ledger">Revenue and costs go to a public log, with every payer tagged external or builder-owned.</F>
        </div>
      </div></section>

      <section className="block"><div className="wrap">
        <div className="eyebrow">Honest by default</div>
        <h2>What is real and what is simulated.</h2>
        <table className="rv"><tbody>
          <tr><td><b>Real</b></td><td>Transactions, HCS messages, signatures, contracts, ENS records, Bloxchain actions, LLM decisions — all on public testnets and verifiable on HashScan and Etherscan.</td></tr>
          <tr><td><b>Simulated</b></td><td>Every company, invoice, purchase order, receipt and uptime record is demo data. tUSD is a test token. All agent accounts are run by the builder, and buyer escrow is builder-funded.</td></tr>
          <tr><td><b>Trusted</b></td><td>Organisation IDs are issued by an admin. An acceptance is only as truthful as the buyer's signature.</td></tr>
        </tbody></table>
      </div></section>

      <div className="wrap final">
        <h2>Watch an obligation get verified, financed and settled.</h2>
        <p>Write the terms, try an inflated invoice or a prompt-injection attack, and see what the agents and the contracts do. About two minutes, no wallet needed.</p>
        <div className="cta"><a className="pill" href="#/app/overview">Choose your role</a><a className="pill light" href="#/app/lab">Fraud test lab</a></div>
      </div>

      <div className="wrap"><footer><div><a href="#/app/overview">Dashboard</a><a href="#/app/explorer">Protocol explorer</a><a href="#/app/governance">Governance</a></div><div>accepted. · ETHGlobal Agentic Markets · testnet only</div></footer></div>
    </div>
  );
}
