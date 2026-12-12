import { describe, expect, it } from "vite-plus/test";
import { topicsFromChapters } from "./taxonomy.ts";

const ch = (number: number, units: number[] = []) => ({
  number,
  name: `Chapter ${number}`,
  units: units.map((u) => ({ number: u, name: `Unit ${u}` })),
});

describe("topicsFromChapters", () => {
  it("keeps printed numbers while they rise, continues the count when a part restarts at 1", () => {
    const topics = topicsFromChapters("P2", [
      { chapters: [ch(1), ch(12, [1, 2]), ch(1), ch(2), ch(3)] },
    ]);
    expect(topics.map((t) => t.code)).toEqual([
      "P2.C01",
      "P2.C12",
      "P2.C12.1",
      "P2.C12.2",
      "P2.C13",
      "P2.C14",
      "P2.C15",
    ]);
  });
  it("numbers a second section after the first and tags sections", () => {
    const topics = topicsFromChapters("P3", [
      { section: "IT", chapters: [ch(1), ch(2)] },
      { section: "GST", chapters: [ch(1, [1])] },
    ]);
    expect(topics.map((t) => `${t.code}:${t.section}`)).toEqual([
      "P3.C01:IT",
      "P3.C02:IT",
      "P3.C03:GST",
      "P3.C03.1:GST",
    ]);
  });
});
