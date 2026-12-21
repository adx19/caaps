import type { Locator, Page } from "@playwright/test";
import { PAPER } from "./global-setup.ts";

/** A named mock's row on the paper page. */
export const mockRow = (page: Page, title = "X5 Mock 1") =>
  page.getByRole("listitem").filter({ hasText: title });

/** Starts a named mock from the paper page (23 or 180 minutes) and returns the attempt id. */
export const startMock = async (page: Page, title = "X5 Mock 1", minutes: 23 | 180 = 23) => {
  await page.goto(`/papers/${PAPER}`);
  await mockRow(page, title)
    .getByRole("button", { name: `Start: ${minutes} min` })
    .click();
  await page.waitForURL(/\/attempts\//);
  return page.url().split("/attempts/")[1]!;
};

export const option = (page: Page, text: string) => page.getByRole("radio", { name: text });

/** The question navigator, opened first on a phone (where it is a bottom sheet). */
export const navigator = async (page: Page) => {
  const toggle = page.getByRole("button", { name: "Questions" });
  if ((await toggle.isVisible()) && (await toggle.getAttribute("aria-expanded")) !== "true")
    await toggle.click();
  return page.getByRole("navigation", { name: "Question navigator" });
};

/** A navigator cell by its question number. */
export const cell = (nav: Locator, position: number) =>
  nav.getByRole("button", { name: new RegExp(`^Question ${position},`) });

/** Submits from the navigator's button and waits for the results page. */
export const submitMock = async (page: Page, attemptId: string) => {
  await (await navigator(page)).getByRole("button", { name: "Submit mock" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).click();
  await page.waitForURL(`/results/${attemptId}`);
};
