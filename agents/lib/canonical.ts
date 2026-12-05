// Canonical JSON: object keys sorted recursively, no whitespace, bigints as decimal strings.
// Every hash we publish (memo hash, document hash, terms hash) is keccak256 of this encoding,
// so anyone can recompute it from the off-chain JSON.
import { keccak256, toHex, type Hex } from "viem";

export function canonicalize(value: unknown): string {
  return JSON.stringify(sortDeep(value));
}

function sortDeep(v: unknown): unknown {
  if (typeof v === "bigint") return v.toString();
  if (Array.isArray(v)) return v.map(sortDeep);
  if (v !== null && typeof v === "object") {
    const out: Record<string, unknown> = {};
    for (const k of Object.keys(v as Record<string, unknown>).sort()) {
      const x = (v as Record<string, unknown>)[k];
      if (x !== undefined) out[k] = sortDeep(x);
    }
    return out;
  }
  return v;
}

export function hashJson(value: unknown): Hex {
  return keccak256(toHex(canonicalize(value)));
}
