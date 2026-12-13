import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { config } from "./config.ts";
import { modelsFor } from "./models.ts";

describe("modelsFor (G1 and V1 alternate per batch)", () => {
  it("odd batches generate on the generator model and verify on the verifier model", () => {
    expect(modelsFor("P2-B003")).toEqual({
      generate: config.models.generate,
      verify: config.models.verify,
    });
  });

  it("even batches swap them", () => {
    expect(modelsFor("P2-B004")).toEqual({
      generate: config.models.verify,
      verify: config.models.generate,
    });
  });

  it("never uses the same model for G1 and V1 of a batch", () => {
    fc.assert(
      fc.property(fc.constantFrom("P1", "P2", "P3"), fc.integer({ min: 1, max: 999 }), (p, n) => {
        const m = modelsFor(`${p}-B${String(n).padStart(3, "0")}`);
        expect(m.generate).not.toBe(m.verify);
        expect([config.models.generate, config.models.verify]).toContain(m.generate);
      }),
    );
  });
});
