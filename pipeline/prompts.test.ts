import { describe, expect, it } from "vite-plus/test";
import { loadPrompt } from "./prompts.ts";

describe("gen prompt", () => {
  it("lists every operator a calculation step may use, square root included", () => {
    const { version, text } = loadPrompt("gen");
    expect(version).toBe("gen-v5");
    expect(text).toContain("(+ - * / min max round sqrt only)");
  });
});
