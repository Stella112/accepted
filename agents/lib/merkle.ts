// Hash-only evidence with Merkle roots (spec 2.4, SHOULD 6).
// Leaves are keccak256 of canonical JSON; pairs are hashed sorted (OpenZeppelin MerkleProof convention), so a
// proof can be checked on-chain with MerkleProof.verify. Documents stay off-chain; only roots go to HCS.
import { concat, keccak256, toHex, type Hex } from "viem";
import { canonicalize } from "./canonical.js";
import type { Invoice } from "./match.js";

export const leaf = (x: unknown): Hex => keccak256(toHex(canonicalize(x)));
const pair = (a: Hex, b: Hex): Hex => keccak256(a.toLowerCase() < b.toLowerCase() ? concat([a, b]) : concat([b, a]));

/** Root of the given leaves (odd node is carried up). Empty -> zero hash. */
export function merkleRoot(leaves: Hex[]): Hex {
  if (leaves.length === 0) return `0x${"00".repeat(32)}`;
  let level = [...leaves];
  while (level.length > 1) {
    const next: Hex[] = [];
    for (let i = 0; i < level.length; i += 2) next.push(i + 1 < level.length ? pair(level[i], level[i + 1]) : level[i]);
    level = next;
  }
  return level[0];
}

export function merkleProof(leaves: Hex[], index: number): Hex[] {
  const proof: Hex[] = [];
  let level = [...leaves];
  let i = index;
  while (level.length > 1) {
    const sib = i ^ 1;
    if (sib < level.length) proof.push(level[sib]);
    const next: Hex[] = [];
    for (let k = 0; k < level.length; k += 2) next.push(k + 1 < level.length ? pair(level[k], level[k + 1]) : level[k]);
    level = next;
    i = Math.floor(i / 2);
  }
  return proof;
}

export const verifyProof = (root: Hex, l: Hex, proof: Hex[]): boolean => proof.reduce((h, p) => pair(h, p), l).toLowerCase() === root.toLowerCase();

/** Line-item root of an invoice: a lender can be shown one line + proof without seeing the rest. */
export const lineItemsRoot = (inv: Invoice): Hex => merkleRoot(inv.lines.map((l) => leaf({ invoiceNumber: inv.invoiceNumber, ...l })));
