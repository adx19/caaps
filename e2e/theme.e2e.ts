import type { Page } from "@playwright/test";
import { PRACTICE_PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { option, startMock, submitMock } from "./helpers.ts";

/**
 * Every visible piece of text on the page whose rendered contrast is under WCAG AA (4.5:1, or 3:1 for large
 * text) against the colour behind it, found by walking up to the first opaque background and blending any
 * see-through ones on the way. Colours are read through a canvas, so color-mix() and oklab() count too.
 */
const lowContrast = (page: Page) =>
  page.evaluate(() => {
    const ctx = document.createElement("canvas").getContext("2d", { willReadFrequently: true })!;
    const rgba = (css: string) => {
      ctx.clearRect(0, 0, 1, 1);
      ctx.fillStyle = css;
      ctx.fillRect(0, 0, 1, 1);
      const [r, g, b, a] = ctx.getImageData(0, 0, 1, 1).data;
      return [r!, g!, b!, a! / 255] as const;
    };
    const over = (top: readonly number[], under: readonly number[]) =>
      [0, 1, 2].map((i) => top[i]! * top[3]! + under[i]! * (1 - top[3]!)).concat(1);
    const backdrop = (el: Element | null): number[] => {
      if (!el) return [...rgba(getComputedStyle(document.body).backgroundColor)];
      const bg = rgba(getComputedStyle(el).backgroundColor);
      if (bg[3] === 1) return [...bg];
      const below = backdrop(el.parentElement);
      return bg[3] === 0 ? below : over(bg, below);
    };
    const lum = (c: readonly number[]) => {
      const [r, g, b] = c.slice(0, 3).map((v) => {
        const s = v / 255;
        return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * r! + 0.7152 * g! + 0.0722 * b!;
    };
    const ratio = (a: readonly number[], b: readonly number[]) => {
      const [hi, lo] = [lum(a), lum(b)].sort((x, y) => y - x);
      return (hi! + 0.05) / (lo! + 0.05);
    };
    const bad: string[] = [];
    for (const el of document.body.querySelectorAll("*")) {
      const own = [...el.childNodes].some((n) => n.nodeType === 3 && n.textContent!.trim());
      if (!own || el.closest("[aria-hidden=true], svg, .sr-only, :disabled")) continue;
      const rect = el.getBoundingClientRect();
      const style = getComputedStyle(el);
      if (rect.width < 2 || rect.height < 2 || style.visibility === "hidden") continue;
      const bg = backdrop(el);
      const fg = over(rgba(style.color), bg);
      const size = parseFloat(style.fontSize);
      const large = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700);
      const r = ratio(fg, bg);
      if (r < (large ? 3 : 4.5))
        bad.push(
          `${el.tagName.toLowerCase()}.${el.className} "${el.textContent!.trim().slice(0, 30)}" ${r.toFixed(2)}`,
        );
    }
    return bad;
  });

const shot = (page: Page, project: string, theme: string, name: string) =>
  page.screenshot({ path: `test-results/theme/${project}-${theme}-${name}.png`, fullPage: true });

for (const theme of ["light", "dark"] as const) {
  test.describe(`${theme} theme`, () => {
    test.use({ colorScheme: theme });

    test("follows the system setting and every page passes AA contrast", async ({
      page,
      student: _signedIn,
    }, info) => {
      const check = async (name: string) => {
        await expect(page.locator("html")).toHaveAttribute("data-theme", theme);
        expect(await lowContrast(page), name).toEqual([]);
        await shot(page, info.project.name, theme, name);
      };
      for (const [name, path] of [
        ["home", "/"],
        ["papers", "/papers"],
        ["paper", `/papers/${PRACTICE_PAPER}`],
        ["privacy", "/privacy"],
      ] as const) {
        await page.goto(path);
        await check(name);
      }

      // Mock runner, then results with a right and a wrong answer marked.
      const id = await startMock(page);
      await option(page, "A Option one").check(); // question 1: key A, right
      await check("mock");
      await page.getByRole("button", { name: "Next", exact: true }).click();
      await option(page, "A Option one").check(); // question 2: key B, wrong
      await submitMock(page, id);
      await check("results");

      // Answer writing practice with the model answer open.
      await page.goto(`/papers/${PRACTICE_PAPER}`);
      await page.getByRole("button", { name: "Write answers: Practice topic" }).click();
      await page.waitForURL(/\/write\//);
      await page.getByRole("button", { name: "Show model answer" }).click();
      await expect(page.getByRole("region", { name: "Model answer" })).toBeVisible();
      // Fields take the card colour, never the browser's own dark grey.
      await expect(page.getByRole("textbox", { name: "Your answer (optional)" })).toHaveCSS(
        "background-color",
        theme === "dark" ? "rgb(28, 38, 56)" : "rgb(255, 255, 255)",
      );
      await check("write");

      for (const [name, path] of [
        ["ledger", "/ledger"],
        ["errors", "/errors"],
      ] as const) {
        await page.goto(path);
        await check(name);
      }
    });
  });
}

test.describe("theme toggle", () => {
  test.use({ colorScheme: "light" });

  test("a choice overrides the system setting and is remembered in this browser", async ({
    page,
  }) => {
    await page.goto("/");
    const html = page.locator("html");
    await expect(html).toHaveAttribute("data-theme", "light");
    await page.getByRole("button", { name: "Dark theme" }).click();
    await expect(html).toHaveAttribute("data-theme", "dark");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(20, 28, 43)");

    await page.goto("/papers");
    await expect(html).toHaveAttribute("data-theme", "dark");
    await page.reload();
    await expect(html).toHaveAttribute("data-theme", "dark");

    await page.getByRole("button", { name: "Light theme" }).click();
    await expect(html).toHaveAttribute("data-theme", "light");
    await expect(page.locator("body")).toHaveCSS("background-color", "rgb(246, 248, 245)");
  });

  test("without a choice the page follows a change of the system setting", async ({ page }) => {
    await page.goto("/");
    await expect(page.locator("html")).toHaveAttribute("data-theme", "light");
    await page.emulateMedia({ colorScheme: "dark" });
    await expect(page.locator("html")).toHaveAttribute("data-theme", "dark");
    await expect(page.getByRole("button", { name: "Light theme" })).toBeVisible();
  });
});
