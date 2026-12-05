import { describe, expect, it } from "vitest";
import { leaf, merkleProof, merkleRoot, verifyProof } from "./merkle.js";

describe("merkle", () => {
  const leaves = [1, 2, 3, 4, 5].map((n) => leaf({ n }));
  it("every leaf proves against the root, odd count included", () => {
    const root = merkleRoot(leaves);
    leaves.forEach((l, i) => expect(verifyProof(root, l, merkleProof(leaves, i))).toBe(true));
  });
  it("a tampered leaf fails", () => {
    const root = merkleRoot(leaves);
    expect(verifyProof(root, leaf({ n: 99 }), merkleProof(leaves, 0))).toBe(false);
  });
  it("single leaf root is the leaf", () => expect(merkleRoot([leaves[0]])).toBe(leaves[0]));
});
