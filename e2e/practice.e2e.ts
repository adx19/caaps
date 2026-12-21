import type { Page } from "@playwright/test";
import { PRACTICE_PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { option } from "./helpers.ts";

/** Starts a 10-question practice set from the paper page and returns the attempt id. */
const startPractice = async (page: Page, casesOnly = false) => {
  await page.goto(`/papers/${PRACTICE_PAPER}`);
  if (casesOnly) await page.getByRole("checkbox", { name: "Case scenarios only" }).check();
  await page.getByRole("button", { name: "Practise 10 questions" }).click();
  await page.waitForURL(/\/practice\//);
  return page.url().split("/practice/")[1]!;
};

/** Correct or Wrong under the question (the dev server adds its own status indicator elsewhere). */
const outcome = (page: Page) => page.getByRole("article").getByRole("status");

/** The seed number of the question on screen: "Practice question n?" has key (n - 1) % 4. */
const shownNumber = async (page: Page) =>
  Number((await page.locator("#q-stem").textContent())!.match(/Practice question (\d+)\?/)![1]);

test("practice shows the key and explanation only after each answer is saved", async ({
  page,
  db,
  student: _signedIn,
}) => {
  const id = await startPractice(page);
  await expect(page.getByRole("timer")).toHaveText(/^\d\d:\d\d$/);
  await expect(page.getByText("Question 1 of 10")).toBeVisible();
  // Nothing in the page (HTML or data sent with it) holds an explanation before an answer.
  expect(await page.content()).not.toContain("Practice explanation");
  await expect(page.getByRole("table", { name: "Working" })).toHaveCount(0);

  const n = await shownNumber(page);
  await option(page, "A Option one").check();
  await expect(page.getByText(`Practice explanation ${n}.`)).toBeVisible();
  // Right or wrong, the working is under the explanation.
  await expect(
    page
      .getByRole("table", { name: "Working" })
      .getByRole("row", { name: /Total fee/ })
      .getByRole("cell"),
  ).toHaveText(["Fee × Directors", "₹ 15,000"]);
  await expect(outcome(page)).toHaveText((n - 1) % 4 === 0 ? "Correct" : "Wrong");
  await expect(page.locator("label.option.mark-key")).toContainText("Correct");
  await expect(option(page, "B Option two")).toBeDisabled();
  const saved = await db
    .from("attempt_items")
    .select("chosen")
    .eq("attempt_id", id)
    .eq("position", 1)
    .single();
  expect(saved.data?.chosen).toBe(0);

  await page.getByRole("button", { name: "Next", exact: true }).click();
  const m = await shownNumber(page);
  await expect(option(page, "A Option one")).toBeEnabled();
  expect(await page.content()).not.toContain(`Practice explanation ${m}.`);
});

test("a wrong answer marks the key and the choice clearly, not by colour alone", async ({
  page,
  student: _signedIn,
}) => {
  await startPractice(page);
  const key = ((await shownNumber(page)) - 1) % 4;
  const wrong = (key + 1) % 4;
  const row = (i: number) => page.locator("label.option").nth(i);
  await row(wrong).getByRole("radio").check();

  await expect(row(key)).toHaveClass(/mark-key/);
  await expect(row(key).locator(".marks")).toHaveText("Correct");
  await expect(row(key).locator("svg.mark-icon")).toHaveCount(1);
  await expect(row(wrong)).toHaveClass(/mark-wrong/);
  await expect(row(wrong).locator(".marks")).toHaveText("Your answer: wrong");
  await expect(row(wrong).locator("svg.mark-icon")).toHaveCount(1);
  for (const i of [key, wrong]) {
    await expect(row(i)).toHaveCSS("border-top-width", "2px");
    await expect(row(i)).toHaveCSS("border-top-style", "solid");
  }
  // The other two options carry no mark.
  await expect(page.locator("label.option .marks")).toHaveCount(2);
});

test("practice is not counted in results or Your ledger", async ({ page, student: _signedIn }) => {
  const id = await startPractice(page);
  await option(page, "A Option one").check();
  await expect(outcome(page)).toHaveText(/Correct|Wrong/);

  await page.goto("/results");
  await expect(page.getByText("No submitted mocks yet.")).toBeVisible();
  await page.goto("/ledger");
  await expect(page.getByText("No mocks taken yet.")).toBeVisible();
  expect((await page.goto(`/results/${id}`))?.status()).toBe(404);
  await page.goto(`/attempts/${id}`);
  await expect(page).toHaveURL(`/practice/${id}`);
});

test("a reload keeps answered questions open, and a report is sent once", async ({
  page,
  db,
  student,
}) => {
  await startPractice(page);
  const n = await shownNumber(page);
  await option(page, "B Option two").check();
  await expect(page.getByText(`Practice explanation ${n}.`)).toBeVisible();

  // A reload resumes at the first unanswered question; the answered one keeps its key.
  await page.reload();
  await expect(page.getByText("Question 2 of 10")).toBeVisible();
  await page.getByRole("button", { name: "Previous" }).click();
  await expect(page.getByText(`Practice explanation ${n}.`)).toBeVisible();
  await expect(option(page, "B Option two")).toBeChecked();

  await page.getByText("Report this question").click();
  await page.getByRole("radio", { name: "Typo" }).check();
  await page.getByRole("button", { name: "Send report" }).click();
  await expect(page.getByText("You reported this question.")).toBeVisible();
  const reports = await db.from("question_reports").select("reason").eq("user_id", student.id);
  expect(reports.data).toEqual([{ reason: "typo" }]);
});

test("finishing shows answered, correct and time used", async ({ page, student: _signedIn }) => {
  await startPractice(page);
  const n = await shownNumber(page);
  await option(page, "A Option one").check();
  await expect(outcome(page)).toHaveText(/Correct|Wrong/);
  await page.getByRole("button", { name: "Finish practice" }).click();
  await expect(page.getByRole("heading", { name: "Practice set done" })).toBeVisible();
  await expect(
    page.getByText(`Answered 1 of 10. Correct ${(n - 1) % 4 === 0 ? 1 : 0}.`),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: `Back to ${PRACTICE_PAPER}` })).toBeVisible();
});

test("case scenarios only draws the case and nothing else", async ({
  page,
  db,
  student: _signedIn,
}) => {
  const id = await startPractice(page, true);
  await expect(page.getByText("Question 1 of 3")).toBeVisible();
  await expect(page.getByText("Practice case scenario.")).toBeVisible();
  const items = await db.from("attempt_items").select("question_id").eq("attempt_id", id);
  expect(items.data?.map((r) => r.question_id).sort()).toEqual(
    [1, 2, 3].map((n) => `e2e00000-0000-4000-8000-00000000030${n}`),
  );
});
