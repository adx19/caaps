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
  it("merges a chapter that a later file of the same section lists again (module files repeat the contents)", () => {
    const topics = topicsFromChapters("P6", [
      { section: "FM", chapters: [ch(1), ch(2)] },
      { section: "FM", chapters: [ch(1), ch(2, [1, 2])] },
      { section: "SM", chapters: [ch(1)] },
    ]);
    expect(topics.map((t) => `${t.code}:${t.section}`)).toEqual([
      "P6.C01:FM",
      "P6.C02:FM",
      "P6.C02.1:FM",
      "P6.C02.2:FM",
      "P6.C03:SM",
    ]);
    expect(
      topicsFromChapters("P4", [{ chapters: [ch(1)] }, { chapters: [ch(1, [1])] }]).map(
        (t) => t.code,
      ),
    ).toEqual(["P4.C01", "P4.C01.1"]);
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

  it("continues a section split over two files (GST Module 2 numbered 8 onward)", () => {
    const n = (from: number, to: number) =>
      Array.from({ length: to - from + 1 }, (_, i) => ch(from + i));
    const topics = topicsFromChapters("P3", [
      { section: "IT", chapters: n(1, 9) },
      { section: "GST", chapters: n(1, 7) },
      { section: "GST", chapters: n(8, 15) },
    ]);
    expect(topics.map((t) => t.code).slice(-9)).toEqual(
      Array.from({ length: 9 }, (_, i) => `P3.C${16 + i}`),
    );
    expect(topics.filter((t) => t.section === "GST")).toHaveLength(15);
  });
});
