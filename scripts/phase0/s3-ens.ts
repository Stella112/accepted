// S3: ENSv2 on Sepolia. Register a .eth name, deploy a PermissionedResolver, set mandate text records,
// grant ROLE_SET_TEXT to a CONTRACT, have the contract write a record, read everything back via the Universal Resolver.
// All ENS calls go through @ensdomains/ensjs 5.4.0 (addresses from addEnsContracts(sepolia)).
import { createPublicClient, createWalletClient, http, parseAbi, toHex, keccak256, type Hex, type Address, parseEventLogs } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { normalize, packetToBytes } from "viem/ens";
import { addEnsContracts } from "@ensdomains/ensjs";
import { commitName, registerName } from "@ensdomains/ensjs/wallet";
import { deployVerifiableProxy, setRecords, grantResolverRoles } from "@ensdomains/ensjs/wallet/v2";
import { need } from "./env.js";
import { permissionedResolverInitializeSnippet } from "@ensdomains/ensjs-abi/v2/permissionedResolver";
import { encodeFunctionData } from "viem";

const LABEL = process.env.ENS_LABEL ?? "accepted-demo";
const NAME = `${LABEL}.eth`;
const chain = addEnsContracts(sepolia);
const transport = http(need("SEPOLIA_RPC_URL"));
const account = privateKeyToAccount(need("DEPLOYER_PK") as Hex);
const pub = createPublicClient({ chain, transport });
const wallet = createWalletClient({ chain, transport, account });
const C = chain.contracts;
const wait = async (hash: Hex, what: string) => { const r = await pub.waitForTransactionReceipt({ hash }); console.log(what, r.status, hash); if (r.status !== "success") throw new Error(what); return r; };
const erc20 = parseAbi(["function mint(address,uint256)", "function approve(address,uint256) returns (bool)", "function balanceOf(address) view returns (uint256)"]);
const registrarAbi = parseAbi(["function isAvailable(string) view returns (bool)", "function getRegisterPrice(string,uint64,address) view returns (uint256,uint256)"]);
const duration = 365 * 86400;

// 1. Resolver: deploy a PermissionedResolver proxy owned by the deployer (or reuse one passed in env).
let resolver = process.env.S3_RESOLVER as Address | undefined;
if (!resolver) {
  const h = await deployVerifiableProxy(wallet, { factoryAddress: C.ensVerifiableFactory.address, implAddress: C.ensPermissionedResolverImpl.address,
    // PermissionedResolver.initialize((address,uint256)[] grants, bytes[] calls) from @ensdomains/ensjs-abi; selector checked in impl bytecode.
    callData: encodeFunctionData({ abi: permissionedResolverInitializeSnippet, functionName: "initialize", args: [[{ account: account.address, roleBitmap: BigInt("0x" + "1".repeat(64)) }], []] }) });
  const r = await wait(h, "deploy resolver proxy:");
  const ev = parseEventLogs({ abi: parseAbi(["event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)"]), logs: r.logs });
  resolver = (ev[0]?.args.proxyAddress ?? (`0x${r.logs.find((l) => l.address.toLowerCase() === C.ensVerifiableFactory.address.toLowerCase())!.topics[2]!.slice(26)}`)) as Address;
}
console.log("resolver:", resolver);

// 2. Register the name if available.
const available = await pub.readContract({ address: C.ensEthRegistrar.address, abi: registrarAbi, functionName: "isAvailable", args: [LABEL] });
if (available) {
  const [base, premium] = await pub.readContract({ address: C.ensEthRegistrar.address, abi: registrarAbi, functionName: "getRegisterPrice", args: [LABEL, BigInt(duration), C.usdc.address] });
  console.log("price (MockUSDC units):", (base + premium).toString());
  await wait(await wallet.writeContract({ address: C.usdc.address, abi: erc20, functionName: "mint", args: [account.address, (base + premium) * 2n] }), "mint MockUSDC:");
  await wait(await wallet.writeContract({ address: C.usdc.address, abi: erc20, functionName: "approve", args: [C.ensEthRegistrar.address, (base + premium) * 2n] }), "approve:");
  const secret = keccak256(toHex(`accepted-${Date.now()}`));
  const params = { label: LABEL, owner: account.address, duration, secret, resolverAddress: resolver };
  await wait(await commitName(wallet, params), "commit:");
  console.log("waiting 75s for MIN_COMMITMENT_AGE (60s on-chain)...");
  await new Promise((r) => setTimeout(r, 75_000));
  await wait(await registerName(wallet, params), "register:");
} else console.log(NAME, "already registered (not available)");

// 3. Mandate + payout text records written by the owner (deployer stands in for Maris here; OWNER_PK used later).
const mandate = { spendCapUsd: "50000", categories: "logistics,packaging", vendors: "seller-agent", expiry: "2026-12-31" };
await wait(await setRecords(wallet, { name: NAME, resolverAddress: resolver, texts: [
  { key: "accepted.mandate", value: JSON.stringify(mandate) },
  { key: "accepted.payout", value: "0x7d29FDb5B6333785827Fa6c5A7b8bCd9fc44F6B3" },
] }), "setRecords (owner):");

// 4. Grant ROLE_SET_TEXT on root to a CONTRACT and have it write.
const writer = need("S3_WRITER") as Address;
await wait(await grantResolverRoles(wallet, { resolverAddress: resolver, targetAccount: writer, scope: "root", roles: ["ROLE_SET_TEXT"] }), "grantRootRoles(ROLE_SET_TEXT -> contract):");
const dns = toHex(packetToBytes(normalize(NAME)));
const writerAbi = parseAbi(["function write(address,bytes,string,string)"]);
await wait(await wallet.writeContract({ address: writer, abi: writerAbi, functionName: "write", args: [resolver, dns, "accepted.written-by-contract", `ok ${new Date().toISOString()}`] }), "contract setText:");

// 5. Read back through the Universal Resolver (plain viem, no hard-coded resolver).
const plain = createPublicClient({ chain: sepolia, transport });
for (const key of ["accepted.mandate", "accepted.payout", "accepted.written-by-contract"]) {
  console.log(`getEnsText(${NAME}, ${key}) =`, await plain.getEnsText({ name: normalize(NAME), key }));
}
console.log("getEnsResolver:", await plain.getEnsResolver({ name: normalize(NAME) }));
