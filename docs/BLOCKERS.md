# BLOCKERS

- **ERC-8004 on Hedera testnet (SHOULD #2):** no plugin or registry address found in official HAK/Hedera docs. Fallback: agent identity via HCS directory entry + ENS records only; do not claim ERC-8004 unless a verified registry is found in Phase 7.
- **Ax402 facilitator:** 503. Use x402.org facilitator (verified live for hedera:testnet).
- **Anthropic API key invalid (Phase 4):** `ANTHROPIC_API_KEY` in .env has prefix `sk-ft-v1-` and the API returns `401 invalid x-api-key` (req_011ChiacsfY3WoApN9aeQusG). Anthropic keys start `sk-ant-`. No `ant` CLI profile on this machine. Need a valid key from Maris. Underwriter/Challenger code is built and tested without the live call meanwhile.
