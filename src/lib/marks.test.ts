import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

// The answer marks (key and wrong choice) must read in bright light: WCAG 1.4.11 asks 3:1 for
// borders and icons, 1.4.3 asks 4.5:1 for text. The tokens are read from globals.css itself.
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const token = (name: string) => {
  const hex = css.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, "i"))?.[1];
  if (!hex) throw new Error(`--${name} is not a hex colour in globals.css`);
  return hex;
};

const luminance = (hex: string) => {
  const [r, g, b] = [1, 3, 5].map((i) => {
    const c = parseInt(hex.slice(i, i + 2), 16) / 255;
    return c <= 0.04045 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
};
const contrast = (a: string, b: string) => {
  const [hi, lo] = [luminance(a), luminance(b)].sort((x, y) => y - x);
  return (hi! + 0.05) / (lo! + 0.05);
};

describe("answer marks", () => {
  const paper = token("color-paper");
  const ink = token("color-ink");
  const green = token("color-green");
  const greenFill = token("color-key-fill");
  const coral = token("color-wrong");
  const coralFill = token("color-wrong-fill");

  it("borders and icons stand out 3:1 from the page and from their own fill", () => {
    for (const [line, fill] of [
      [green, greenFill],
      [coral, coralFill],
    ] as const) {
      expect(contrast(line, paper)).toBeGreaterThanOrEqual(3);
      expect(contrast(line, fill)).toBeGreaterThanOrEqual(3);
    }
  });

  it("the words on each marked option pass AA, with room for sunlight", () => {
    expect(contrast(green, greenFill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(coral, coralFill)).toBeGreaterThanOrEqual(4.5);
    expect(contrast(ink, greenFill)).toBeGreaterThanOrEqual(7);
    expect(contrast(ink, coralFill)).toBeGreaterThanOrEqual(7);
  });

  it("the wrong mark stays coral, never alarm red: red does not dominate as it would in #c00", () => {
    const [r, g, b] = [1, 3, 5].map((i) => parseInt(coral.slice(i, i + 2), 16));
    expect(g! / r!).toBeGreaterThan(0.4);
    expect(b! / r!).toBeGreaterThan(0.3);
  });
});
