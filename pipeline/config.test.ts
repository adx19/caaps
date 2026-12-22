import { describe, expect, it } from "vite-plus/test";
import { PaperCode } from "../src/lib/schema/index.ts";
import { config, groupOf, paperConfig } from "./config.ts";

describe("papers", () => {
  it("puts P1-P3 in Group I and P4-P6 in Group II", () => {
    expect(PaperCode.options.map(groupOf)).toEqual([1, 1, 1, 2, 2, 2]);
  });
  it("sets up every paper, P6 with its FM and SM initial pages", () => {
    for (const p of PaperCode.options) {
      expect(paperConfig(p).dir).toMatch(/^P\d-/);
      expect(paperConfig(p).name.length).toBeGreaterThan(5);
    }
    expect(paperConfig("P6").sectionFiles?.map((f) => f.section)).toEqual(["FM", "FM", "SM"]);
    expect(paperConfig("P5").rtpCorrigendum).toBe("RTP-Jan-2027-corrigendum.pdf");
  });
  it("splits P6's 23 MCQs into FM and SM of 15 marks each", () => {
    const s = config.pattern.sections.P6!;
    expect(s.map((x) => x.name)).toEqual(["FM", "SM"]);
    expect(s.reduce((n, x) => n + x.questions, 0)).toBe(23);
    expect(s.map((x) => x.marks)).toEqual([15, 15]);
  });
  it("tags the Group I model test papers only for Group I", () => {
    expect(config.mtps.every((m) => m.group === 1)).toBe(true);
  });
});

describe("P3 applicability for the January 2027 examination", () => {
  const a = paperConfig("P3").applicability;
  it("uses the RTP cut-off of 30.6.2026 for income-tax and GST", () => {
    const block = a.split("Current law facts")[0]!;
    expect(block.match(/up to 30\.6\.2026/g)?.length).toBe(2);
    expect(a).not.toMatch(/amendments up to 31\.10\.2025|effective up to 31\.10\.2025/);
  });
  it("gives the checkers the approved current law facts sheet, with its sources", () => {
    expect(a).toContain("Current law facts");
    expect(a).toContain(
      "Default regime (s.115BAC) slabs: up to ₹ 4 lakh nil; 4-8 lakh 5%; 8-12 lakh 10%; 12-16 lakh 15%; 16-20 lakh 20%; 20-24 lakh 25%; above ₹ 24 lakh 30%. [RTP p22]",
    );
    expect(a).toContain("[SU-GST p6-8]");
    expect(paperConfig("P2").applicability).not.toContain("Current law facts");
  });
});
