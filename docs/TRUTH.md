# Truth ledger

| Claim | Status (VERIFIED / ASSUMED / FAILED) | Evidence |
|---|---|---|
| Toolchain: Node v26.4.0, npm 11.17.0, git 2.53.0, forge/cast 1.10.1 installed | VERIFIED | `node -v`, `forge --version` output, 2026-12-05 |
| Public Sepolia RPC `https://ethereum-sepolia-rpc.publicnode.com` responds with chain 11155111 | VERIFIED | `cast chain-id` = 11155111, `cast block-number` = 12272579, 2026-12-05 |
| `sepolia.drpc.org`, `rpc.sepolia.org` unusable from here; `1rpc.io/sepolia` rate-limited | FAILED | `cast` returned Cloudflare/NEL headers and "cu limit exceeded", 2026-12-05 |
| Throwaway keys generated locally with `cast wallet new`, stored only in `.env` | VERIFIED | Addresses: deployer 0x7C51250F246705dF49d8dABd6ad142cD2F891FEe, owner 0x401ec8E2FcdDE1E0d06688a6232c7bf02Bf965cF |
| Hedera operator 0.0.10483052 exists, key type ECDSA_SECP256K1, EVM 0xcb7b6dbda298c435b509d1bb9e7a035f727ac337 | VERIFIED | mirror `/accounts/0.0.10483052`, 2026-12-05 |
| Hedera JSON-RPC relay `https://testnet.hashio.io/api` is chain 296 | VERIFIED | `eth_chainId` returned 0x128 |
| `hedera-agent-kit` v4 is published as `@hashgraph/hedera-agent-kit` (latest 4.2.0); unscoped `hedera-agent-kit` tops out at 3.8.2 | VERIFIED | `npm view` dist-tags, 2026-12-05 |
| S1a HCS: topic created, message submitted, read back from mirror node, exact match | VERIFIED | topic 0.0.11737039, tx 0.0.10483052@1796430538.357503000, seq 1 |
| S1b Contract deploy via relay with forge (solc 0.8.24, evm cancun) | VERIFIED | Ping 0x7A581fE79B72C08017bD38C4AA45bC207CC7dE29, deploy tx 0xdf1a71d6…dd8c, ping() tx 0xf8de2d14…0526 (45,153 gas) |
| HIP-1215 system contract is at 0x16b on testnet; `hasScheduleCapacity(uint256,uint256)` (0xdfb4a999) returns true for future second, false for past | VERIFIED | `cast call` 2026-12-05 |
| S2 HIP-1215: contract called `scheduleCall(address,uint256,uint256,uint64,bytes)` (0x6f5bfde8) on 0x16b; rc 22 SUCCESS; scheduled call to itself fired automatically at expiry | VERIFIED | ScheduleSpike 0x7fd41CACE03F60D379b5Dc1C3157A5254d03F9eA, schedule tx 0x369d83e1…9b6e (1,442,178 gas total incl. capacity check), schedule 0.0.11737065, fired() = 1796430814 |
| HIP-1215 payer for `scheduleCall` = the calling contract (mirror `payer_account_id` 0.0.11737061 = spike contract); contract was pre-funded with 5 HBAR | VERIFIED | mirror `/schedules/0.0.11737065` |
| ENSv2 Sepolia live address set = the one bundled in `@ensdomains/ensjs@5.4.0` `addEnsContracts(sepolia)` (matches docs.ens.domains deployments table; contracts-v2 `sepolia.md` set is a different, older deployment) | VERIFIED | ensjs registration succeeded against registrar 0xf633e7fc…a3d3 and resolves via UR 0xeEeE…EeEe |
| PermissionedResolver proxy initialiser is `initialize((address,uint256)[],bytes[])` (0x33cc44a0), not the generic `initialize((address,uint256)[])` | VERIFIED | selector in impl bytecode; default ensjs call reverted, explicit call succeeded |
| S3: `accepted-demo.eth` registered on Sepolia ENSv2 (1 year, 8.000021 MockUSDC), resolver 0x5B1A48196F33516e7C398597964272b2FaA54981 | VERIFIED | register tx 0x1180dbf7…b241; getEnsResolver returns the resolver |
| S3: mandate + payout text records set by owner and read back via viem `getEnsText` | VERIFIED | setRecords tx 0xb3fbe529…ad88 |
| S3: ENS record-write role (ROLE_SET_TEXT, root scope) CAN be granted to a contract, and the contract can write | VERIFIED | grant tx 0x9ba31ff3…64d9 to EnsTextWriter 0x29622ff5ca4f41b957CB2B8dC4a388103B6d3780; write tx 0xec5abedd…d4ff; value read back |
| S3: address without the role is refused (custom error carrying role bitmap 0x10 and caller) | VERIFIED | `cast call setText` from agent 0x491B…fEAA reverted, selector 0x4b27a133 |
| Bloxchain SDK `@bloxchain/sdk@2.0.2` + `@bloxchain/contracts@2.0.0`; official Sepolia BasicFactory 0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8 (BasicAccount impl 0xcD82…7402) | VERIFIED | `getOfficialBasicMint(resolveOfficialNetwork(official, 11155111))` |
| Bloxchain BasicAccount mint costs ~77.3M gas on Sepolia (block gas limit 200M); PublicNode caps eth_call gas so simulation fails there; Tenderly public gateway works | VERIFIED | `cast estimate` = 77,348,480; cloneBlox simulate OK only on Tenderly at 100M gas |
| S4: BasicAccount 0x3E42928aA843b80a9b29498e417B67B132E1e2a0 minted with owner 0x401e…65cF, broadcaster = underwriter agent 0x491B…fEAA, recovery = deployer, timelock 86400s (BasicAccount minimum) | VERIFIED | mint tx 0x3dc6600f…3489 |
| S4: owner-signed guard batch registered `setText(bytes,string,string)` as op `ENS_SET_TEXT` and whitelisted the ENS resolver; owner-signed RBAC batch gave OWNER sign-only and BROADCASTER execute-only on that selector | VERIFIED | guard tx 0xd8401eec…b3b1, rbac tx 0x4330434f…7b4d |
| S4: ENS ROLE_SET_TEXT granted to the Bloxchain account | VERIFIED | tx 0xb0478d4d…aada |
| S4 REJECTED action: agent-signed (spoofed) payout change submitted by the agent reverts on-chain with `SignerNotAuthorized(agent)`; ENS payout record unchanged | VERIFIED | tx 0x9af31e252ecf873ef82f0e62bc2f228b7b3781e93ce78f7357622ecf40658bd8 (status reverted) |
| S4 ALLOWED action: owner EIP-712-signed payout change, broadcast by the agent via `requestAndApproveExecution`, applied with no timelock wait | VERIFIED | tx 0xd965a055a10ad8a7c7e730a0b14563e6bb36e72f79522b154b823b806b794680; record re-read via getEnsText |
| Bloxchain gotcha: SDK gas estimate starves the inner call; outer tx "succeeds" with inner status FAILED. Must pass explicit `gas` (15M used) and assert inner status | VERIFIED | txs 0x30a438b7…, 0xdbea2b35… inner FAILED; `cast run` showed OutOfGas |
| Bloxchain: operation type = keccak256(operationName) | VERIFIED | node_modules/@bloxchain/contracts/core/lib/EngineBlox.sol:1266 |
| BasicAccount uses the audited BasicFactory/BasicAccount path; AccountBlox / 1-second timelock NOT used (not in official catalog) | VERIFIED | official-deployed-addresses.json; SDK README |
| S5: `@hashgraph/hedera-agent-kit` 4.2.0 installed; exports core plugins (account, token, consensus, EVM, + query plugins) and `allCorePlugins` | VERIFIED | node_modules/@hashgraph/hedera-agent-kit/dist/cjs/plugins.d.ts |
| S5: SaucerSwap plugins listed as validated v4: `saucer-swap-plugin`, `hak-saucerswap-plugin` (testnet support not stated) | VERIFIED (listing only) | docs.hedera.com .../hedera-ai-agent-kit/plugins |
| S5: SaucerSwap testnet has liquid WHBAR pools (WHBAR token 0.0.15058; e.g. USDC/HBAR pool 0.0.2661044); V2 SwapRouter 0.0.1414040 | VERIFIED (read-only API; no swap executed) | GET https://test-api.saucerswap.finance/pools (874 pools) ; docs.saucerswap.finance/developers/contracts |
| S5: ERC-8004 identity plugin / registry address on Hedera testnet | FAILED (not found) | not in HAK README, HEDERAPLUGINS.md, docs.hedera.com plugin list, or npm search |
| S6: x402.org facilitator advertises `exact` on `hedera:testnet`, feePayer 0.0.9185802 | VERIFIED | GET https://x402.org/facilitator/supported (2026-12-05) |
| S6: Ax402 testnet facilitator | FAILED | testnet.facilitator.ax402.io returns 503 |
| S6: `@x402/hedera` on npm, latest 2.33.0 | VERIFIED (exists; not installed) | registry.npmjs.org/@x402/hedera |
| S6: end-to-end paid request on Hedera testnet | ASSUMED (deferred to Phase 7 SHOULD) | — |
| P1: test token = plain ERC-20 (TestToken, 6 dp, tUSD) on Hedera EVM, not HTS (decision: no association needed; standard transferFrom) | VERIFIED | deploy tx 0x2a086b887c3e40719c040fbe2e2439dbd1fd2e70c5be6072085e70b486319045 @ 0xb3bdf2718d1071e342687172adbaa6207a450735 |
| P1: ObligationRegistry deployed on Hedera testnet | VERIFIED | tx 0xacbef00a0fe45863c8ca7aa8173c02e8a70bec9060a1567db413dc0a3fdf320d @ 0x0754c8ef8b2b477d89220774cf03448406bd579a |
| P1: forge test (ObligationRegistry + TestToken) 39/39 green incl. every revert path | VERIFIED | `forge test` 2026-12-05 |
| P1 GATE: buyer EIP-712 acceptance relayed by seller; level -> Financeable; PO qty 60 consumed; receipt marked used | VERIFIED | accept tx 0xce5124f24df40247c7c64535715358a37b15247a7a208797c71f536c13177e1a (obligation 0xd0f14df5…02fc) |
| Hedera EVM: OZ 5.6.1 EIP712/ECDSA (ecrecover) works; block.chainid = 296 in the domain | VERIFIED | same accept tx |
| HBAR transfer to EVM alias auto-creates the account and it can then send EVM txs via the relay | VERIFIED | transfer 0.0.10483052@1796470267.664619487; buyer/seller txs above |
| P2: forge test 69/69 green (registry 39 + funding/guard/collection 30 with a 0x16b test double) | VERIFIED | `forge test` 2026-12-05 |
| P2 deployed (v3): Collection 0x727492a86422f704a95827cd72158365e3e07e78; underwriter pool 0xa621f301d3ad4504b44830e86d27b5ba0a5c28d4 guard 0x2a4c19c8b4427cc4eca2a4adb6dc0db0fa7afceb; competing-lender pool 0x73637c127d02a9efefa23c17481154bf29c2c7ab guard 0x193d4dc66356b34587a6d861c2d876ffc07a997b | VERIFIED | config/hedera.json; v1/v2 retired: config/hedera.phase2-retired-*.json |
| Hedera gotcha: block.timestamp = START of the record block, so a HIP-1215 call executed at consensus second `due` saw block.timestamp < due and reverted NotDue. Fix: schedule at due + 5s | VERIFIED | v1 scheduled tx 0x50625d56…9a9a: executed 1796471343.079, block 43961121 starts 1796471341.649, error NotDue |
| Hedera gotcha: a scheduled call that itself calls scheduleCall needs ~1.4M+ gas; 600k ran out (RetryScheduleFailed, 593,154 gas). COLLECT_GAS = 2M; Hedera charges >= 80% of gas limit (~1.1 HBAR at 600k) | VERIFIED | v2 scheduled tx 0xb4919b215eaa1e85defe24e96ba9d39c5e6677f9cbf12b5724154f96afa9d5db (RetryScheduleFailed); v3 retry path used 1,479,977 gas |
| T1 PASS: buyer-accepted invoice funded by underwriter in ONE tx (guard + pledge + pay supplier 9,850 tUSD + HIP-1215 arm); network executed collect() with no keeper; level Settled; pool earned 150 tUSD discount | VERIFIED | fund 0xe4ffeadbe530eebe72479e6c804f3c4639b71dd286ce57b9aa5c087385368e64; schedule 0.0.11745055 executed -> 0x6d630dd0e1b1e5520ea720e6a37f0f32d8050550204f9700ab7044580d4eb875 (SUCCESS) |
| T6 PASS: competing lender's fund() on the same obligation reverts on-chain with AlreadyPledged(0x77fc…06dd, 0xa621…28d4 = underwriter pool) | VERIFIED | 0x8b867660ea3b419581cda6aa08d79b37fd848c7f2f8100a8d64f9f8fe07e7095 (decoded with cast decode-error) |
| T9 PASS: scheduled collect fired at due with empty escrow -> CollectionShort + re-armed itself via HIP-1215 (+120s); retry fired after grace and collected face + 2% late fee (200 tUSD) | VERIFIED | first run 0xf8548feef305d2df5b402c70b9916a2c77fb341edf68b70b9a58c32383cebd29; retry schedule 0.0.11745102 -> 0x5899b8cb51e1de7e5e8cbd33fb3f039d6eb735243280deb83260aed9e86ad1ec; totalLateFeesEarned 200000000 |
| Late fee via permissionless keeper path (C5) also works | VERIFIED | v2 collect 0x434815752eb4fb2fc170bda5251067e5147c54239e9f2e13d90ae1a9cecd35f9 (lateFee 200000000) |
| Scheduling payer = Collection contract (pre-funded 60 HBAR, builder-owned) | VERIFIED | mirror schedules payer 0.0.11745018 |
