import { describe, expect, it } from "vite-plus/test";
import { loadPrompt } from "./prompts.ts";

describe("dgen prompt", () => {
  it("is the approved dgen-v1 with the length and self-check rules", () => {
    const { version, text } = loadPrompt("dgen");
    expect(version).toBe("dgen-v1");
    expect(text).toContain("13. Length: model answers as long as ICAI suggested answers");
    expect(text).toContain("14. Before returning, check that every part's points add up");
    expect(text).toContain("(+ - * / min max round sqrt only)");
  });
});

describe("gen prompt", () => {
  it("lists every operator a calculation step may use, square root included", () => {
    const { version, text } = loadPrompt("gen");
    expect(version).toBe("gen-v5");
    expect(text).toContain("(+ - * / min max round sqrt only)");
  });
});
