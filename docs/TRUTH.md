# Truth ledger

| Claim | Status (VERIFIED / ASSUMED / FAILED) | Evidence |
|---|---|---|
| Toolchain: Node v26.4.0, npm 11.17.0, git 2.53.0, forge/cast 1.10.1 installed | VERIFIED | `node -v`, `forge --version` output, 2026-12-05 |
| Public Sepolia RPC `https://ethereum-sepolia-rpc.publicnode.com` responds with chain 11155111 | VERIFIED | `cast chain-id` = 11155111, `cast block-number` = 12272579, 2026-12-05 |
| `sepolia.drpc.org`, `rpc.sepolia.org` unusable from here; `1rpc.io/sepolia` rate-limited | FAILED | `cast` returned Cloudflare/NEL headers and "cu limit exceeded", 2026-12-05 |
| Throwaway keys generated locally with `cast wallet new`, stored only in `.env` | VERIFIED | Addresses: deployer 0x7C51250F246705dF49d8dABd6ad142cD2F891FEe, owner 0x401ec8E2FcdDE1E0d06688a6232c7bf02Bf965cF |
