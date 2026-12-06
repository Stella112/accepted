// x402 on Hedera ("exact" scheme, HBAR). Every symbol is from the installed packages
// (node_modules/@x402/core@2.33.0 + @x402/hedera@2.33.0 .d.ts; docs.hedera.com/solutions/ai/x402, docs/SOURCES.md):
//   server: x402ResourceServer + HTTPFacilitatorClient + x402HTTPResourceServer.processHTTPRequest/processSettlement
//   client: x402Client.register("hedera:*", ExactHederaScheme(createClientHederaSigner(...))) + x402HTTPClient
// Facilitator: official public testnet facilitator (pays the network fee, verifies, settles).
import { createServer, type IncomingMessage, type Server } from "node:http";
import { HTTPFacilitatorClient, x402HTTPResourceServer, x402ResourceServer, type HTTPAdapter } from "@x402/core/server";
import { x402Client, x402HTTPClient } from "@x402/core/client";
import { ExactHederaScheme as ServerScheme } from "@x402/hedera/exact/server";
import { ExactHederaScheme as ClientScheme } from "@x402/hedera/exact/client";
import { createClientHederaSigner, PrivateKey } from "@x402/hedera";
import { MIRROR } from "../../scripts/phase0/env.js";

// Facilitators in order of preference (both advertise `exact` on hedera:testnet in GET /supported, checked 2026-12-06):
// the official x402.org facilitator, then Blocky402's testnet facilitator. X402_FACILITATOR_URL, if set, is tried first.
export const FACILITATORS = [process.env.X402_FACILITATOR_URL?.split("#")[0].trim(), "https://x402.org/facilitator", "https://api.testnet.blocky402.com"].filter((u): u is string => !!u);
export const FACILITATOR_URL = FACILITATORS[0];
/** First facilitator whose /supported lists the exact scheme on hedera:testnet (fallback if one is down). */
export async function pickFacilitator(): Promise<string> {
  for (const url of FACILITATORS) {
    try {
      const r = await fetch(`${url}/supported`, { signal: AbortSignal.timeout(10_000) });
      const j = (await r.json()) as { kinds?: { scheme: string; network: string }[] };
      if (r.ok && j.kinds?.some((k) => k.scheme === "exact" && k.network === NETWORK)) return url;
      console.warn(`[x402] facilitator ${url} does not list exact/${NETWORK}; trying the next one`);
    } catch (e) { console.warn(`[x402] facilitator ${url} unreachable (${(e as Error).message}); trying the next one`); }
  }
  throw new Error("no x402 facilitator supports hedera:testnet");
}
export let activeFacilitator = FACILITATOR_URL;
export const NETWORK = "hedera:testnet";
export const HBAR = "0.0.0"; // HBAR_ASSET_ID in @x402/hedera
export const MAX_TINYBARS_PER_PAYMENT = 20_000_000n; // 0.2 HBAR: agents refuse to pay more per call

/** Hedera account ID (0.0.x) for an EVM address, from the mirror node. */
export async function accountIdOf(evm: string): Promise<string> {
  const r = await fetch(`${MIRROR}/accounts/${evm}`);
  if (!r.ok) throw new Error(`mirror: no account for ${evm}`);
  return ((await r.json()) as { account: string }).account;
}

export type PaidRoute = {
  pattern: string; // e.g. "GET /verify/*"
  payTo: string; // Hedera account ID receiving the payment
  tinybars: bigint;
  description: string;
  handler: (path: string) => Promise<{ status: number; body: unknown }>;
};
export type Settlement = { route: string; path: string; payer?: string; transaction: string; amountTinybars: string; payTo: string; facilitator?: string };

/** Start an HTTP server whose routes require an x402 payment, settled BEFORE the response is released. */
export async function startPaidServer(port: number, routes: PaidRoute[], onSettled: (s: Settlement) => Promise<void> | void): Promise<Server> {
  activeFacilitator = await pickFacilitator();
  console.log(`[x402] facilitator: ${activeFacilitator}`);
  const rs = new x402ResourceServer(new HTTPFacilitatorClient({ url: activeFacilitator })).register(NETWORK, new ServerScheme());
  const config = Object.fromEntries(
    routes.map((r) => [r.pattern, { accepts: { scheme: "exact", network: NETWORK, payTo: r.payTo, price: { asset: HBAR, amount: r.tinybars.toString() }, maxTimeoutSeconds: 180 }, description: r.description, mimeType: "application/json" }]),
  );
  const http = new x402HTTPResourceServer(rs, config as never);
  await http.initialize();
  const server = createServer(async (req: IncomingMessage, res) => {
    try {
      const url = new URL(req.url ?? "/", `http://localhost:${port}`);
      const adapter: HTTPAdapter = {
        getHeader: (n) => {
          const v = req.headers[n.toLowerCase()];
          return Array.isArray(v) ? v[0] : v;
        },
        getMethod: () => req.method ?? "GET",
        getPath: () => url.pathname,
        getUrl: () => url.toString(),
        getAcceptHeader: () => String(req.headers.accept ?? "application/json"),
        getUserAgent: () => String(req.headers["user-agent"] ?? ""),
      };
      const route = routes.find((r) => url.pathname.startsWith(r.pattern.split(" ")[1].replace("/*", "/")));
      const result = await http.processHTTPRequest({ adapter, path: url.pathname, method: req.method ?? "GET" });
      if (result.type === "payment-error") {
        res.writeHead(result.response.status, { "content-type": "application/json", ...result.response.headers });
        res.end(typeof result.response.body === "string" ? result.response.body : JSON.stringify(result.response.body ?? {}));
        return;
      }
      if (result.type === "no-payment-required" || !route) {
        res.writeHead(404, { "content-type": "application/json" });
        res.end(JSON.stringify({ error: "not found" }));
        return;
      }
      const out = await route.handler(url.pathname);
      const settle = await http.processSettlement(result.paymentPayload, result.paymentRequirements, result.declaredExtensions);
      if (!settle.success) {
        res.writeHead(settle.response.status, { "content-type": "application/json", ...settle.headers, ...settle.response.headers });
        res.end(JSON.stringify(settle.response.body ?? { error: settle.errorReason }));
        return;
      }
      await onSettled({ route: route.pattern, path: url.pathname, payer: settle.payer, transaction: settle.transaction, amountTinybars: route.tinybars.toString(), payTo: route.payTo, facilitator: activeFacilitator });
      res.writeHead(out.status, { "content-type": "application/json", ...settle.headers });
      res.end(JSON.stringify(out.body));
    } catch (e) {
      res.writeHead(500, { "content-type": "application/json" });
      res.end(JSON.stringify({ error: (e as Error).message }));
    }
  });
  await new Promise<void>((ok) => server.listen(port, ok));
  return server;
}

/** fetch that pays an x402 402 response from a Hedera account (ECDSA key, hex). */
export function payingFetch(accountId: string, ecdsaKeyHex: string) {
  const signer = createClientHederaSigner(accountId, PrivateKey.fromStringECDSA(ecdsaKeyHex.replace(/^0x/, "")), { network: NETWORK });
  // Spend control: HBAR is not a default x402 asset, so allow it explicitly with a hard per-payment cap.
  const client = new x402Client().register("hedera:*", new ClientScheme(signer)).setSpendControls({ allowedAssets: [{ network: NETWORK, asset: HBAR, maxAmountPerPayment: MAX_TINYBARS_PER_PAYMENT.toString() }] });
  const http = new x402HTTPClient(client);
  return async (url: string): Promise<{ status: number; body: unknown; settlement?: { transaction: string; payer?: string; success: boolean } }> => {
    const first = await fetch(url);
    if (first.status !== 402) return { status: first.status, body: await first.json().catch(() => null) };
    const body1 = await first.json().catch(() => undefined);
    const required = http.getPaymentRequiredResponse((h) => first.headers.get(h), body1);
    const payload = await http.createPaymentPayload(required);
    const second = await fetch(url, { headers: http.encodePaymentSignatureHeader(payload) });
    const body = await second.json().catch(() => null);
    let settlement: { transaction: string; payer?: string; success: boolean } | undefined;
    try {
      const s = http.getPaymentSettleResponse((h) => second.headers.get(h));
      settlement = { transaction: s.transaction, payer: s.payer, success: s.success };
    } catch {
      /* no settlement header (payment failed) */
    }
    return { status: second.status, body, settlement };
  };
}
