import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { nearestDuplicate, similarity } from "./dup.ts";
import { balancedKeys, keyImbalance } from "./keys.ts";
import { rng } from "./rng.ts";

describe("balancedKeys", () => {
  it("gives n letters whose counts differ by at most one", () => {
    fc.assert(
      fc.property(fc.integer({ min: 0, max: 60 }), fc.integer(), (n, seed) => {
        const keys = balancedKeys(n, rng(seed));
        expect(keys).toHaveLength(n);
        const counts = ["A", "B", "C", "D"].map((l) => keys.filter((k) => k === l).length);
        expect(Math.max(...counts) - Math.min(...counts)).toBeLessThanOrEqual(1);
      }),
    );
  });
  it("is not always the same order", () => {
    const seen = new Set([1, 2, 3, 4, 5, 6].map((s) => balancedKeys(8, rng(s)).join("")));
    expect(seen.size).toBeGreaterThan(1);
  });
});

describe("keyImbalance", () => {
  it("flags a batch where one letter dominates", () => {
    expect(keyImbalance([0, 0, 0, 0, 1, 2])).toBe(true);
    expect(keyImbalance([0, 1, 2, 3, 0, 1])).toBe(false);
    expect(keyImbalance([2])).toBe(false);
  });
});

describe("near-duplicate scorer", () => {
  it("scores identical text 1 and unrelated text near 0", () => {
    expect(
      similarity("Minimum directors of a public company", "Minimum directors of a public company"),
    ).toBe(1);
    expect(
      similarity("Minimum directors of a public company", "GST on inter-state supply of goods"),
    ).toBeLessThan(0.2);
  });
  it("ignores case, spacing and punctuation", () => {
    expect(similarity("Rs. 1,000 paid  to X!", "rs 1000 paid to x")).toBe(1);
  });
  it("is symmetric and between 0 and 1", () => {
    fc.assert(
      fc.property(fc.string(), fc.string(), (a, b) => {
        const s = similarity(a, b);
        expect(s).toBeGreaterThanOrEqual(0);
        expect(s).toBeLessThanOrEqual(1);
        expect(similarity(b, a)).toBeCloseTo(s, 12);
      }),
    );
  });
  it("finds the closest earlier question", () => {
    const pool = [
      { id: "a", text: "Which company needs three directors at least?" },
      { id: "b", text: "Time limit for filing GSTR-3B" },
    ];
    const hit = nearestDuplicate("Which company needs at least three directors?", pool);
    expect(hit?.id).toBe("a");
    expect(nearestDuplicate("anything", [])).toBeNull();
  });
});
