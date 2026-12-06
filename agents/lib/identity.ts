// Agent identity: ENS subnames of accepted-demo.eth (Sepolia) with role, EVM address, capabilities and
// endpoint records, written by scripts/deploy/phase7-identity.ts. Counterparties resolve these; the
// agents' own code reads addresses from config/accounts.sepolia.json (same keys on Hedera EVM).
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };
import ens from "../../config/ens.sepolia.json" with { type: "json" };

export const agentName = (role: string) => `${role}.${ens.name}`;
const acct = accounts as unknown as Record<string, string>;

export type AgentIdentity = { role: string; address: string; description: string; capabilities: string[]; endpoint: string };
export const AGENTS: AgentIdentity[] = [
  { role: "underwriter", address: acct.underwriter, description: "Accepted underwriting agent: funds buyer-accepted invoices at a discount (Hedera testnet)", capabilities: ["underwrite", "fund", "verify-invoice:x402", "reflect"], endpoint: "https://accepted.38-49-209-149.sslip.io/verify/{obligationId} (x402, 0.1 HBAR, Hedera testnet)" },
  { role: "challenger", address: acct.challenger, description: "Accepted challenger agent: tries to refute underwriting decisions", capabilities: ["challenge"], endpoint: "in-process (no network endpoint)" },
  { role: "buyer", address: acct.buyer, description: "Accepted buyer agent: three-way match vs ENS mandate, EIP-712 acceptance", capabilities: ["accept-invoice", "register-po", "sign-receipt"], endpoint: "in-process (no network endpoint)" },
  { role: "seller", address: acct.seller, description: "Accepted seller agent: issues invoices, answers counter-offers", capabilities: ["issue-invoice", "sign-discount-cap"], endpoint: "in-process (no network endpoint)" },
  { role: "lender2", address: acct.competingLender, description: "Competing lender agent (builder-run second underwriter)", capabilities: ["underwrite", "fund"], endpoint: "in-process (no network endpoint)" },
];

// ENSIP-25 (draft, docs.ens.domains/ensip/25): text key `agent-registration[<ERC-7930 registry>][<agentId>]`, value "1".
// ERC-7930 interoperable address for an EVM contract: version 0x0001 | chain type 0x0000 (eip155) | chain-ref length |
// chain-ref (big-endian chain ID) | address length 0x14 | address. Checked against the ENSIP-25 mainnet example
// (chain 1 -> 0x0001 0000 01 01 14 <addr>).
export function erc7930(chainId: number, address: string): string {
  let ref = chainId.toString(16);
  if (ref.length % 2) ref = `0${ref}`;
  const len = (ref.length / 2).toString(16).padStart(2, "0");
  return `0x00010000${len}${ref}14${address.slice(2).toLowerCase()}`;
}
export const ensip25Key = (registry: string, chainId: number, agentId: string) => `agent-registration[${erc7930(chainId, registry)}][${agentId}]`;
// ENSIP-26 (draft, docs.ens.domains/ensip/26): `agent-context` and `agent-endpoint[<protocol>]` (mcp | a2a | web).
export const PUBLIC_SITE = "https://accepted.38-49-209-149.sslip.io";
