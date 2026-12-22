import type { Locator, Page } from "@playwright/test";
import { PAPER } from "./global-setup.ts";

const TIMER = {
  "23": "23 min (exam pace)",
  "180": "180 min (relaxed)",
  full: "Full paper: 180 min",
};

/** "Take mock" on the paper page with a timer; returns the attempt id of the mock it served. */
export const startMock = async (page: Page, timer: keyof typeof TIMER = "23") => {
  await page.goto(`/papers/${PAPER}`);
  await page.getByRole("radio", { name: TIMER[timer] }).check();
  await page.getByRole("button", { name: "Take mock" }).click();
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
