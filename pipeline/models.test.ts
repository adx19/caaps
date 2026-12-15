import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { config } from "./config.ts";
import { modelsFor } from "./models.ts";

describe("modelsFor (G1 and the primary V1)", () => {
  it("generates and verifies on gemini-3.8-flash for every batch (V1 is a fresh, blind call)", () => {
    fc.assert(
      fc.property(fc.constantFrom("P1", "P2", "P3"), fc.integer({ min: 1, max: 999 }), (p, n) => {
        expect(modelsFor(`${p}-B${String(n).padStart(3, "0")}`)).toEqual({
          generate: "gemini-3.8-flash",
          verify: "gemini-3.8-flash",
        });
      }),
    );
  });

  it("has a second blind verifier on a different model and a third on gemini-3.6-flash with 7 calls a day", () => {
    expect(config.models.verify2).toBe("gemini-3.5-flash-lite");
    expect(config.models.verify2).not.toBe(config.models.verify);
    expect(config.models.verify3).toBe("gemini-3.6-flash");
    expect(config.rpd["gemini-3.6-flash"]).toBe(7);
  });
});
