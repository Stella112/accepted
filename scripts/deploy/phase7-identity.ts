// Phase 7: agent identity on ENS (Sepolia, ENSv2 beta). Gives each agent a subname of accepted-demo.eth
// with records a counterparty can read: role, EVM address (same key on Hedera EVM), capabilities, endpoint,
// HCS evidence topics. Also posts an AGENT_DIRECTORY entry to the HCS ledger topic (Hedera).
// Steps use only ensjs v2 actions found in node_modules/@ensdomains/ensjs@5.4.0 (docs/SOURCES.md):
//   deploySubregistry (UserRegistry proxy) -> setSubregistry on the .eth registry -> createSubname x N -> setRecords
// Idempotent: config/ens.sepolia.json keeps the subregistry address. Run: npx tsx scripts/deploy/phase7-identity.ts
import { readFileSync, writeFileSync } from "node:fs";
import { createPublicClient, createWalletClient, parseEventLogs, parseAbi, zeroAddress, type Address, type Hex } from "viem";
import { privateKeyToAccount } from "viem/accounts";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { createSubname, deploySubregistry, setRecords, setSubregistry } from "@ensdomains/ensjs/wallet/v2";
import { getNameRegistries, getNameRegistryAddress } from "@ensdomains/ensjs/public/v2";
import { need, sepoliaTransport } from "../phase0/env.js";
import { AGENTS, agentName } from "../../agents/lib/identity.js";
import { readTopics, signAndPublish, closeHcs } from "../../agents/lib/hcs.js";
import { wallet as hederaWallet } from "./common.js";

const ENS_PATH = new URL("../../config/ens.sepolia.json", import.meta.url);
const ens = JSON.parse(readFileSync(ENS_PATH, "utf8")) as Record<string, string>;
const chain = addEnsContracts(sepolia);
const transport = sepoliaTransport();
const pub = createPublicClient({ chain, transport });
const w = createWalletClient({ chain, transport, account: privateKeyToAccount(need("DEPLOYER_PK") as Hex) });
const label = ens.name.split(".")[0];
const wait = async (h: Hex, what: string) => {
  const r = await pub.waitForTransactionReceipt({ hash: h });
  console.log(`${what}: ${r.status} https://sepolia.etherscan.io/tx/${h}`);
  if (r.status !== "success") throw new Error(`${what} reverted`);
  return r;
};

// 1) where accepted-demo.eth lives: registries = [own subregistry, .eth registry, root]
const regs = (await getNameRegistries(pub, { name: ens.name })) as readonly Address[];
const ethRegistry = regs[1];
let sub = (await getNameRegistryAddress(pub, { registryAddress: ethRegistry, label } as never)) as Address;
console.log(".eth registry", ethRegistry, "| current subregistry of", ens.name, sub);

// 2) deploy + attach a UserRegistry if none
if (sub === zeroAddress) {
  const r = await wait(await deploySubregistry(w, { factoryAddress: chain.contracts.ensVerifiableFactory.address, implAddress: chain.contracts.ensUserRegistryImpl.address }), "deploy UserRegistry proxy");
  const ev = parseEventLogs({ abi: parseAbi(["event ProxyDeployed(address indexed sender, address indexed proxyAddress, uint256 salt, address implementation)"]), logs: r.logs });
  sub = ev[0]!.args.proxyAddress;
  await wait(await setSubregistry(w, { registryAddress: ethRegistry, label, subregistryAddress: sub }), `setSubregistry ${ens.name} -> ${sub}`);
}
ens.subregistry = sub;
writeFileSync(ENS_PATH, JSON.stringify(ens, null, 2) + "\n");

// 3) subnames (expiry inside the parent's 1-year registration)
const topics = readTopics();
const expires = BigInt(Math.floor(Date.now() / 1000) + 300 * 86400);
for (const a of AGENTS) {
  // A name that was never created still resolves through the parent's resolver (same resolver here), so
  // existence is decided by the registry: try to create, and accept only a revert for an already-taken label.
  try {
    await pub.simulateContract({ address: sub, abi: parseAbi(["function register(string,address,address,address,uint256,uint64) returns (uint256)"]), functionName: "register", args: [a.role, w.account.address, zeroAddress, ens.resolver as Address, 0n, expires], account: w.account });
    await wait(await createSubname(w, { registryAddress: sub, label: a.role, owner: w.account.address, subregistryAddress: zeroAddress, resolverAddress: ens.resolver as Address, roleBitmap: 0n, expires }), `createSubname ${agentName(a.role)}`);
  } catch (e) {
    const m = (e as Error).message;
    if (!/NameAlreadyRegistered|AlreadyRegistered|LabelAlreadyRegistered|NotAvailable/i.test(m)) throw e;
    console.log(`${agentName(a.role)} already registered in ${sub}`);
  }
  await wait(
    await setRecords(w, {
      name: agentName(a.role),
      resolverAddress: ens.resolver as Address,
      texts: [
        { key: "description", value: a.description },
        { key: "accepted.role", value: a.role },
        { key: "accepted.evm", value: a.address },
        { key: "accepted.capabilities", value: a.capabilities.join(",") },
        { key: "accepted.endpoint", value: a.endpoint },
        { key: "accepted.hcs", value: JSON.stringify({ network: "hedera:testnet", evidence: topics }) },
        { key: "accepted.owner", value: "builder-owned demo agent" },
      ],
    }),
    `setRecords ${agentName(a.role)}`,
  );
}

// 4) HCS directory entry (signed by the operator key; lists the ENS names)
const op = hederaWallet("HEDERA_OPERATOR_KEY");
const pubd = await signAndPublish(op.account, "directory", "ledger", "AGENT_DIRECTORY", {
  ens: ens.name,
  agents: AGENTS.map((a) => ({ name: agentName(a.role), role: a.role, evm: a.address, capabilities: a.capabilities, endpoint: a.endpoint })),
  note: "all agents builder-owned (demo)",
});
console.log("HCS AGENT_DIRECTORY:", pubd.mirrorUrl);
closeHcs();
