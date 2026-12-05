// Read-only probe: registry chain for accepted-demo.eth on Sepolia ENSv2.
import { createPublicClient } from "viem";
import { sepolia } from "viem/chains";
import { addEnsContracts } from "@ensdomains/ensjs";
import { getNameRegistries, getNameRegistryAddress } from "@ensdomains/ensjs/public/v2";
import { sepoliaTransport } from "../phase0/env.js";
import ens from "../../config/ens.sepolia.json" with { type: "json" };

const c = createPublicClient({ chain: addEnsContracts(sepolia), transport: sepoliaTransport() });
const regs = await getNameRegistries(c, { name: ens.name } as never);
console.log("registries:", regs);
console.log("contracts:", { ensRegistry: c.chain.contracts.ensRegistry, userImpl: c.chain.contracts.ensUserRegistryImpl, userFactory: c.chain.contracts.ensUserRegistryFactory, vf: c.chain.contracts.ensVerifiableFactory });
const list = regs as unknown as string[];
const eth = list[list.length - 2] ?? list[1];
if (eth) console.log("sub of accepted-demo under", eth, "=", await getNameRegistryAddress(c, { registryAddress: eth as `0x${string}`, label: ens.name.split(".")[0] } as never));
