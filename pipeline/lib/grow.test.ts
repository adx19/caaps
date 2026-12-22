import { describe, expect, test } from "vite-plus/test";
import { dStats, growOrder } from "./grow.ts";

const s = (paper: string, live: number, max_seen: number) => ({ paper, live, max_seen });

describe("growOrder", () => {
  test("grows papers whose unseen pool for the most active student is below the threshold, lowest first", () => {
    const stats = [s("P1", 100, 30), s("P2", 60, 40), s("P3", 50, 45), s("P4", 0, 0)];
    expect(growOrder(stats, 46, new Set()).map((x) => x.paper)).toEqual(["P4", "P3", "P2"]);
  });

  test("skips a paper already grown today, so a second run the same day redoes nothing", () => {
    expect(growOrder([s("P2", 60, 40), s("P3", 50, 45)], 46, new Set(["P3"]))).toEqual([
      { paper: "P2", live: 60, max_seen: 40, unseen: 20 },
    ]);
  });

  test("descriptive growth reads the descriptive counts with its own threshold", () => {
    const stats = [{ paper: "P1", live: 200, max_seen: 0, dlive: 40, dmax_seen: 20 }];
    expect(growOrder(stats, 46, new Set()).map((x) => x.paper)).toEqual([]);
    expect(growOrder(dStats(stats), 30, new Set()).map((x) => x.unseen)).toEqual([20]);
  });

  test("ignores papers that are not P1 to P6", () => {
    expect(growOrder([s("X5", 0, 0)], 46, new Set())).toEqual([]);
  });
});
