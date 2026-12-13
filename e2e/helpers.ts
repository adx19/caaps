import type { Page } from "@playwright/test";
import { PAPER } from "./global-setup.ts";

/** A named mock's row on the paper page. */
export const mockRow = (page: Page, title = "P5 Mock 1") =>
  page.getByRole("listitem").filter({ hasText: title });

/** Starts a named mock from the paper page and returns the attempt id. */
export const startMock = async (page: Page, title = "P5 Mock 1") => {
  await page.goto(`/papers/${PAPER}`);
  await mockRow(page, title).getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForURL(/\/attempts\//);
  return page.url().split("/attempts/")[1]!;
};

export const option = (page: Page, text: string) => page.getByRole("radio", { name: text });

/** Submits from the navigator's button and waits for the results page. */
export const submitMock = async (page: Page, attemptId: string) => {
  await page
    .getByRole("navigation", { name: "Question navigator" })
    .getByRole("button", { name: "Submit mock" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).click();
  await page.waitForURL(`/results/${attemptId}`);
};
