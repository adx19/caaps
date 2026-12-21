import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { config } from "./config.ts";
import { checkersFor, writerOf } from "./models.ts";

describe("checkersFor (blind checkers, never the writer)", () => {
  it("checks a Claude batch on flash-lite, plus 3.6-flash and 3.8-flash while their quota lasts", () => {
    expect(checkersFor("claude")).toEqual({
      main: "gemini-3.5-flash-lite",
      extra: ["gemini-3.6-flash", "gemini-3.8-flash"],
    });
  });

  it("leaves the writer out of the checkers for a Gemini batch", () => {
    expect(checkersFor("gemini-3.8-flash")).toEqual({
      main: "gemini-3.5-flash-lite",
      extra: ["gemini-3.6-flash"],
    });
    fc.assert(
      fc.property(
        fc.constantFrom(
          "claude",
          ...Object.values(config.models).filter((m) => m !== config.models.verify),
        ),
        (writer) => {
          const c = checkersFor(writer);
          expect([c.main, ...c.extra]).not.toContain(writer);
        },
      ),
    );
  });

  it("refuses a batch written by the main checker", () => {
    expect(() => checkersFor(config.models.verify)).toThrow(/never the writer/);
  });

  it("knows the real daily limits of the limited models", () => {
    expect(config.rpd["gemini-3.6-flash"]).toBe(7);
    expect(config.rpd["gemini-3.8-flash"]).toBe(9);
  });
});

describe("writerOf", () => {
  it("is claude for a batch written by Claude, else gemini", () => {
    expect(writerOf({ model: "claude" })).toBe("claude");
    expect(writerOf({ model: "gemini-3.8-flash" })).toBe("gemini");
  });
});
