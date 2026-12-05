// Agent identity: ENS subnames of accepted-demo.eth (Sepolia) with role, EVM address, capabilities and
// endpoint records, written by scripts/deploy/phase7-identity.ts. Counterparties resolve these; the
// agents' own code reads addresses from config/accounts.sepolia.json (same keys on Hedera EVM).
import accounts from "../../config/accounts.sepolia.json" with { type: "json" };
import ens from "../../config/ens.sepolia.json" with { type: "json" };

export const agentName = (role: string) => `${role}.${ens.name}`;
const acct = accounts as unknown as Record<string, string>;

export type AgentIdentity = { role: string; address: string; description: string; capabilities: string[]; endpoint: string };
export const AGENTS: AgentIdentity[] = [
  { role: "underwriter", address: acct.underwriter, description: "Accepted underwriting agent: funds buyer-accepted invoices at a discount (Hedera testnet)", capabilities: ["underwrite", "fund", "verify-invoice:x402", "reflect"], endpoint: "http://localhost:8402/verify/{obligationId} (local demo, x402)" },
  { role: "challenger", address: acct.challenger, description: "Accepted challenger agent: tries to refute underwriting decisions", capabilities: ["challenge"], endpoint: "in-process (no network endpoint)" },
  { role: "buyer", address: acct.buyer, description: "Accepted buyer agent: three-way match vs ENS mandate, EIP-712 acceptance", capabilities: ["accept-invoice", "register-po", "sign-receipt"], endpoint: "in-process (no network endpoint)" },
  { role: "seller", address: acct.seller, description: "Accepted seller agent: issues invoices, answers counter-offers", capabilities: ["issue-invoice", "sign-discount-cap"], endpoint: "in-process (no network endpoint)" },
  { role: "lender2", address: acct.competingLender, description: "Competing lender agent (builder-run second underwriter)", capabilities: ["underwrite", "fund"], endpoint: "in-process (no network endpoint)" },
];
