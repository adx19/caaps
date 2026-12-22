import fc from "fast-check";
import { describe, expect, test } from "vite-plus/test";
import { istDay, toPrune } from "./backup.ts";

describe("istDay", () => {
  test("uses the India date, which turns at 18:30 UTC", () => {
    expect(istDay(new Date("2026-12-22T18:29:00Z"))).toBe("2026-12-22");
    expect(istDay(new Date("2026-12-22T18:30:00Z"))).toBe("2026-12-23");
  });
});

describe("toPrune", () => {
  const days = (n: number) =>
    Array.from({ length: n }, (_, i) => `2026-11-${String(i + 1).padStart(2, "0")}`);

  test("keeps the newest 14 dump folders and lists the rest, oldest first", () => {
    expect(toPrune(days(16), 14)).toEqual(["2026-11-01", "2026-11-02"]);
    expect(toPrune(days(14), 14)).toEqual([]);
  });

  test("ignores names that are not dump folders", () => {
    expect(toPrune([...days(15), "README.md", "2026-11-01.tmp"], 14)).toEqual(["2026-11-01"]);
  });

  test("never prunes a newer folder than one it keeps", () => {
    fc.assert(
      fc.property(
        fc.uniqueArray(fc.integer({ min: 0, max: 3000 })),
        fc.nat(20),
        (offsets, keep) => {
          const names = offsets.map((o) =>
            new Date(Date.UTC(2026, 0, 1) + o * 86_400_000).toISOString().slice(0, 10),
          );
          const pruned = toPrune(names, keep);
          const kept = names.filter((n) => !pruned.includes(n));
          expect(pruned.length).toBe(Math.max(0, names.length - keep));
          for (const p of pruned) for (const k of kept) expect(p < k).toBe(true);
        },
      ),
    );
  });
});
