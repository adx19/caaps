import fc from "fast-check";
import { describe, expect, it } from "vite-plus/test";
import { safeNext } from "./safe-next.ts";

describe("safeNext", () => {
  it("keeps a path on this site", () => {
    expect(safeNext("/papers")).toBe("/papers");
  });

  it.each([null, "", "https://evil.example", "//evil.example", "/\\evil.example", "papers"])(
    "sends %s to /papers",
    (v: string | null) => {
      expect(safeNext(v)).toBe("/papers");
    },
  );

  it("never returns anything that leaves the site", () => {
    fc.assert(
      fc.property(fc.string(), (s) => {
        const out = safeNext(s);
        expect(new URL(out, "https://caaps.test").origin).toBe("https://caaps.test");
      }),
    );
  });
});
