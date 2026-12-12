import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { groupCalls } from "./gen.ts";

const range = (from: number, n: number) => Array.from({ length: n }, (_, i) => from + i);

describe("groupCalls (G1 batching)", () => {
  it("puts up to 2 case sets or up to 10 standalone questions in one call", () => {
    const cases = [range(0, 4), range(4, 3), range(7, 5)];
    const groups = groupCalls(() => undefined, range(12, 23), cases);
    expect(groups.map((g) => [g.cases.length, g.standalone.length])).toEqual([
      [2, 0],
      [1, 0],
      [0, 10],
      [0, 10],
      [0, 3],
    ]);
  });

  it("covers every slot once and never mixes sections in a call", () => {
    fc.assert(
      fc.property(
        fc.array(fc.constantFrom("IT", "GST"), { minLength: 1, maxLength: 40 }),
        fc.integer({ min: 0, max: 4 }),
        (sections, nCases) => {
          // the first nCases * 3 slots form cases of 3 (one section each), the rest are standalone
          const nc = Math.min(nCases, Math.floor(sections.length / 3));
          const cases = range(0, nc).map((c) => range(c * 3, 3));
          const sectionOf = (i: number) => sections[nc ? Math.floor(i / 3) * 3 : i];
          const singles = range(nc * 3, sections.length - nc * 3);
          const groups = groupCalls(
            (i) => (i < nc * 3 ? sectionOf(i) : sections[i]),
            singles,
            cases,
          );
          const seen = groups
            .flatMap((g) => [...g.cases.flat(), ...g.standalone])
            .sort((a, b) => a - b);
          expect(seen).toEqual(range(0, sections.length));
          for (const g of groups) {
            expect(g.cases.length <= 2 && g.standalone.length <= 10).toBe(true);
            expect(g.cases.length > 0 && g.standalone.length > 0).toBe(false);
            const secs = new Set(
              [...g.cases.flat(), ...g.standalone].map((i) =>
                i < nc * 3 ? sectionOf(i) : sections[i],
              ),
            );
            expect(secs.size).toBe(1);
          }
        },
      ),
    );
  });
});
