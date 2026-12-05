# BLOCKERS

- **ERC-8004 on Hedera testnet (SHOULD #2):** no plugin or registry address found in official HAK/Hedera docs. Fallback: agent identity via HCS directory entry + ENS records only; do not claim ERC-8004 unless a verified registry is found in Phase 7.
- **Ax402 facilitator:** 503. Use x402.org facilitator (verified live for hedera:testnet).
- ~~**Anthropic API key invalid (Phase 4)**~~ RESOLVED 2026-12-05: the key is a Fortytwo key (Maris intended Fortytwo). llm.ts now calls api.fortytwo.network; model qwen/qwen3.8-27b (claude-sonnet-5-5 is not offered by Fortytwo).
- ~~**ERC-8004 on Hedera testnet**~~ RESOLVED 2026-12-05: registry found at the shared CREATE2 testnet address and checked on-chain; agents registered.
- **SaucerSwap (SHOULD 5):** dropped. Our tUSD is a plain ERC-20, so no pool exists; per spec, no swap.
- **Not built (need Maris):** mainnet revenue (stop condition), a public /verify host, Bloxchain time-lock path (1-day minimum ends after the deadline), revoking the ENS admin's payout-write role (irreversible), buyer early-payment discount (contract change + redeploy).
- Early-payment discount and Bloxchain time-lock path: BUILT 2026-12-05 (see TRUTH P10). Still not built: mainnet, public /verify host (needs a tunnel binary download; Maris to approve), ENS admin payout-role revocation (irreversible; Maris to approve).
