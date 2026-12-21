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
