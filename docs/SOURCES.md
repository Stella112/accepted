# Sources

Every sponsor primitive must have an entry here before code depends on it.

| Item | Source (URL or file path) | Fetched (Lagos time) | Notes |
|---|---|---|---|
| Sepolia public RPC | https://ethereum-sepolia-rpc.publicnode.com (tested via cast) | 2026-12-05 | Chosen after testing 4 endpoints |
| HIP-1215 spec | https://github.com/hiero-ledger/hiero-improvement-proposals/blob/main/HIP/hip-1215.md (hips.hedera.com returned 403) | 2026-12-05 | Status Final; address 0x16b NOT in HIP, verified by live call |
| Hedera mirror REST | https://testnet.mirrornode.hedera.com/api/v1 (live calls) | 2026-12-05 | |
| Hedera JSON-RPC relay | https://testnet.hashio.io/api (live eth_chainId) | 2026-12-05 | |
| @hashgraph/sdk 2.81.0 | node_modules/@hashgraph/sdk/lib/*.d.ts | 2026-12-05 | Client.forTestnet, PrivateKey.fromStringECDSA, TopicCreate/MessageSubmit |
| ENSv2 docs | https://docs.ens.domains/learn/deployments, /ensv2/eth-registrar, /ensv2/permissioned-resolver, /ensv2/enhanced-access-control | 2026-12-05 | Two Sepolia address sets (docs vs contracts-v2 sepolia.md); both have code |
| Bloxchain | https://github.com/PracticalParticle/Bloxchain-Protocol (README, official-deployed-addresses.json, docs/meta-transactions.md, docs/getting-started.md); https://docs.bloxchain.app | 2026-12-05 | @bloxchain/sdk 2.0.2 per repo; BasicFactory Sepolia 0xd0B7fb73518a6F02A06213c909EcB9F410C48Da8 (has code) |
| Hedera x402 | https://docs.hedera.com/solutions/ai/x402 (+ how-it-works, exact-scheme, merchant-integration, pay-with-x402, facilitators); https://x402.org/facilitator/supported | 2026-12-05 | Ax402 NOT in current facilitator list; listed: x402.org, testnet.facilitator.launa.dev, api.testnet.blocky402.com |
| @ensdomains/ensjs 5.4.0 (+ @ensdomains/ensjs-abi) | node_modules/@ensdomains/ensjs/dist/actions/wallet/{registrar,v2}/*.d.ts | 2026-12-05 | commitName, registerName, deployVerifiableProxy, setRecords, grantResolverRoles |
| Bloxchain SDK 2.0.2 | node_modules/@bloxchain/sdk/dist/**/*.d.ts, README.md; node_modules/@bloxchain/contracts/**/*.sol; raw.githubusercontent.com/PracticalParticle/Bloxchain-Protocol/main/docs/{getting-started,guard-controller,runtime-rbac,meta-transactions}.md | 2026-12-05 | docs' signMessage example is wrong (EIP-191); use signMetaTransactionWithWallet |
| Sepolia RPC (primary) | https://sepolia.gateway.tenderly.co (live calls incl. 100M-gas eth_call) | 2026-12-05 | PublicNode now fallback |
| Hedera Agent Kit 4.2.0 | node_modules/@hashgraph/hedera-agent-kit/dist/cjs/plugins.d.ts; https://github.com/hashgraph/hedera-agent-kit-js (+docs/HEDERAPLUGINS.md); https://docs.hedera.com/hedera/open-source-solutions/ai-studio-on-hedera/hedera-ai-agent-kit/plugins | 2026-12-05 | no ERC-8004 plugin listed |
| SaucerSwap testnet | https://docs.saucerswap.finance/developers/contracts; https://docs.saucerswap.finance/api-reference/overview.md; https://test-api.saucerswap.finance/pools | 2026-12-05 | no API key needed |
| Fortytwo API (LLM provider, Maris's choice 2026-12-05) | https://docs.fortytwo.network/docs/api-usage ; /docs/api-chat-completions ; /docs/api-models ; /docs/limits ; live GET https://api.fortytwo.network/v1/models | 2026-12-05 | OpenAI-compatible; Bearer auth; response_format json_schema strict:true; models qwen/qwen3.8-27b, deepseek/deepseek-v4.1-flash-1017(:free), nvidia/nemotron-3.5-super-vl; Core tier 30 rpm |
| x402 on Hedera: @x402/core 2.33.0 + @x402/hedera 2.33.0 | https://docs.hedera.com/solutions/ai/x402 (+ /merchant-integration, /pay-with-x402, /exact-scheme, /facilitators, /how-it-works); node_modules/@x402/core/dist/cjs/{server,client,http}/index.d.ts, x402Client-*.d.ts; node_modules/@x402/hedera/dist/cjs/**/*.d.ts | 2026-12-05 | x402ResourceServer, HTTPFacilitatorClient, x402HTTPResourceServer.processHTTPRequest/processSettlement, x402HTTPClient, createClientHederaSigner, ExactHederaScheme; HBAR asset "0.0.0"; client spendControls.allowedAssets required for HBAR |
| ENSv2 subnames | node_modules/@ensdomains/ensjs/dist/actions/wallet/v2/{verifiableFactory/deploySubregistry,registry/setSubregistry,registry/createSubname}.d.ts; public/v2/universalResolver/getNameRegistries.d.ts | 2026-12-05 | UserRegistry impl + VerifiableFactory from addEnsContracts(sepolia) |
| ERC-8004 Identity Registry | https://eips.ethereum.org/EIPS/eip-8004 ; on-chain: eth_getCode / name() / getVersion() at 0x8004A818BFB912233c491871b3d84c89A494BD9e via testnet.hashio.io | 2026-12-05 | register(string agentURI) returns agentId; Registered(uint256,string,address); registration-v1 JSON |
| ENSIP-25 (draft) agent-registration[<ERC-7930 registry>][<agentId>] | https://docs.ens.domains/ensip/25 | 2026-12-06 |
| ENSIP-26 (draft) agent-context, agent-endpoint[<protocol>] | https://docs.ens.domains/ensip/26 | 2026-12-06 |
| Blocky402 testnet facilitator (exact on hedera:testnet, feePayer 0.0.7162784) | GET https://api.testnet.blocky402.com/supported | 2026-12-06 |
