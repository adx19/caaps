import { readFileSync } from "node:fs";
import { describe, expect, it } from "vite-plus/test";

// Both themes must pass WCAG AA: 4.5:1 for text, 3:1 for borders, icons and large text (the brass timer).
// The tokens are read from globals.css: light from :root, dark (Night ledger) from :root[data-theme="dark"].
const css = readFileSync(new URL("../app/globals.css", import.meta.url), "utf8");
const block = (selector: string) => {
  const at = css.indexOf(`${selector} {`);
  if (at < 0) throw new Error(`no ${selector} block in globals.css`);
  return css.slice(at, css.indexOf("}", at));
};
const themes = { light: block(":root"), dark: block(':root[data-theme="dark"]') };
const token = (theme: keyof typeof themes, name: string) => {
  const own = themes[theme].match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, "i"))?.[1];
  const hex = own ?? themes.light.match(new RegExp(`--${name}:\\s*(#[0-9a-f]{6});`, "i"))?.[1];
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

describe.each(["light", "dark"] as const)("%s theme", (theme) => {
  const t = (name: string) => token(theme, `color-${name}`);

  it("body text and links pass AA on the page and on cards", () => {
    for (const ground of [t("paper"), t("surface")]) {
      expect(contrast(t("ink"), ground)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("green"), ground)).toBeGreaterThanOrEqual(4.5);
    }
  });

  it("primary buttons and answered squares: page-coloured words on green pass AA", () => {
    expect(contrast(t("paper"), t("green"))).toBeGreaterThanOrEqual(4.5);
  });

  it("the brass timer and focus outlines stand out 3:1", () => {
    expect(contrast(t("brass"), t("paper"))).toBeGreaterThanOrEqual(3);
    expect(contrast(t("green"), t("surface"))).toBeGreaterThanOrEqual(3);
  });

  it("answer marks: lines 3:1, words AA on their fills", () => {
    for (const [line, fill] of [
      [t("green"), t("key-fill")],
      [t("wrong"), t("wrong-fill")],
    ] as const) {
      expect(contrast(line, t("paper"))).toBeGreaterThanOrEqual(3);
      expect(contrast(line, fill)).toBeGreaterThanOrEqual(4.5);
      expect(contrast(t("ink"), fill)).toBeGreaterThanOrEqual(7);
    }
  });
});

describe("dark theme", () => {
  it("is the Night ledger ground", () => {
    expect(token("dark", "color-paper").toLowerCase()).toBe("#141c2b");
  });

  it("no hard-coded white card is left outside the tokens", () => {
    const outside = css.replace(themes.light, "").replace(themes.dark, "");
    expect(outside).not.toMatch(/#fff\b/i);
  });
});
