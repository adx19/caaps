import type { Page } from "@playwright/test";
import { PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { option, startMock, submitMock } from "./helpers.ts";

const reviewOf = (page: Page, n: number) =>
  page.getByRole("article").filter({ hasText: `Test question ${n}?` });

test("after submit the student sees score, topic accuracy and every answer with its key", async ({
  page,
  db,
  student: _signedIn,
}) => {
  const id = await startMock(page);
  await option(page, "A Option one").check(); // question 1: key A, right
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await option(page, "A Option one").check(); // question 2: key B, wrong
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .not("chosen", "is", null)
        ).data?.length,
    )
    .toBe(2);
  await submitMock(page, id);

  await expect(page.getByText("1 / 30 (3%)")).toBeVisible();
  await expect(page.getByText(/Time used: \d+ of 23 min/)).toBeVisible();
  const topic = page.getByRole("row", { name: /Test topic/ });
  await expect(topic.getByRole("rowheader")).toHaveText("Test topic");
  await expect(topic.getByRole("cell")).toHaveText(["1", "2", "50%"]);

  await expect(reviewOf(page, 1)).toContainText("Correct");
  await expect(reviewOf(page, 1)).toContainText("Test explanation 1.");
  // Question 1 is a calculation question: its working is under the explanation; question 2 has none.
  const working = reviewOf(page, 1).getByRole("table", { name: "Working" });
  await expect(working.getByRole("row", { name: /Total fee/ }).getByRole("cell")).toHaveText([
    "Fee × Directors",
    "₹ 15,000",
  ]);
  await expect(reviewOf(page, 2).getByRole("table", { name: "Working" })).toHaveCount(0);
  // Marked options: icon and words on each, a 2px border, nothing on the rest.
  const optionRow = (n: number, text: string) =>
    reviewOf(page, n).locator(".review-options li").filter({ hasText: text });
  await expect(optionRow(1, "Option one").locator(".marks")).toHaveText(/^Correct\s*Your answer$/);
  await expect(reviewOf(page, 2)).toContainText("Wrong");
  await expect(optionRow(2, "Option one")).toHaveClass(/mark-wrong/);
  await expect(optionRow(2, "Option one").locator(".marks")).toHaveText("Your answer: wrong");
  await expect(optionRow(2, "Option two")).toHaveClass(/mark-key/);
  await expect(optionRow(2, "Option two").locator(".marks")).toHaveText("Correct");
  for (const text of ["Option one", "Option two"]) {
    await expect(optionRow(2, text).locator("svg.mark-icon")).toHaveCount(1);
    await expect(optionRow(2, text)).toHaveCSS("border-top-width", "2px");
  }
  await expect(reviewOf(page, 2).locator(".marks")).toHaveCount(2);
  await expect(reviewOf(page, 3)).toContainText("Not answered");
  await expect(reviewOf(page, 3)).toContainText("Unreviewed");
});

test("a report is sent once and pauses the mock for new attempts", async ({
  page,
  db,
  browser,
  student,
  signInStudent,
}) => {
  // Student one takes mock 1, then "Take mock" serves mock 2 (its questions are its own); they report question 24.
  await submitMock(page, await startMock(page));
  const id = await startMock(page);
  await submitMock(page, id);
  const q = reviewOf(page, 24);
  await q.getByText("Report this question").click();
  await q.getByRole("radio", { name: "Wrong key" }).check();
  await q.getByRole("textbox", { name: "Note (optional)" }).fill("The key looks wrong.");
  await q.getByRole("button", { name: "Send report" }).click();
  await expect(q.getByText("You reported this question.")).toBeVisible();
  await page.reload();
  await expect(reviewOf(page, 24).getByText("You reported this question.")).toBeVisible();
  await expect(reviewOf(page, 24).getByText("Report this question")).toHaveCount(0);
  const { data } = await db
    .from("question_reports")
    .select("reason, note")
    .eq("user_id", student.id);
  expect(data).toEqual([{ reason: "wrong_key", note: "The key looks wrong." }]);

  // Student two: "Take mock" serves mock 1, skips the paused mock 2, then builds their own mock on the
  // server, without the hidden question 24: their second mock, so their Mock 2.
  const other = await browser.newContext();
  await signInStudent(other);
  const page2 = await other.newPage();
  await page2.goto(`/papers/${PAPER}`);
  await expect(page2.getByText("Next: X5 Mock 1")).toBeVisible();
  const id2 = await startMock(page2);
  await submitMock(page2, id2);
  await page2.goto(`/papers/${PAPER}`);
  await expect(page2.getByText("Next: a new mock")).toBeVisible();
  const id3 = await startMock(page2);
  const { data: own } = await db
    .from("attempts")
    .select("mock_id, mocks(title, owner)")
    .eq("id", id3)
    .single();
  expect(own?.mocks).toMatchObject({ title: "X5 Mock 2", owner: expect.any(String) });
  const { data: items } = await db
    .from("attempt_items")
    .select("question_id")
    .eq("attempt_id", id3);
  expect(items).toHaveLength(23);
  expect(items?.some((i) => i.question_id.endsWith("000000000024"))).toBe(false);
  await other.close();
});
