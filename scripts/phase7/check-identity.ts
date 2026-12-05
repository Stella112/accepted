// Read-only: each agent subname is registered in accepted-demo.eth's UserRegistry and its records resolve.
import { createPublicClient } from "viem";
import { sepolia } from "viem/chains";
import { normalize } from "viem/ens";
import { addEnsContracts } from "@ensdomains/ensjs";
import { getNameRegistries } from "@ensdomains/ensjs/public/v2";
import { sepoliaTransport } from "../phase0/env.js";
import { AGENTS, agentName } from "../../agents/lib/identity.js";

const c = createPublicClient({ chain: addEnsContracts(sepolia), transport: sepoliaTransport() });
for (const a of AGENTS) {
  const n = agentName(a.role);
  const regs = await getNameRegistries(c, { name: n });
  const [role, evm, caps, endpoint] = await Promise.all(["accepted.role", "accepted.evm", "accepted.capabilities", "accepted.endpoint"].map((key) => c.getEnsText({ name: normalize(n), key })));
  console.log(`${n} | registries ${regs.join(" > ")} | role=${role} evm=${evm} caps=${caps} endpoint=${endpoint}`);
}
