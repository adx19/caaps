import type { Page } from "@playwright/test";
import { PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { mockRow, option, startMock, submitMock } from "./helpers.ts";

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
  await expect(page.getByText(/Time used: \d+ min/)).toBeVisible();
  const topic = page.getByRole("row", { name: /Test topic/ });
  await expect(topic.getByRole("rowheader")).toHaveText("Test topic");
  await expect(topic.getByRole("cell")).toHaveText(["1", "2", "50%"]);

  await expect(reviewOf(page, 1)).toContainText("Correct");
  await expect(reviewOf(page, 1)).toContainText("Test explanation 1.");
  await expect(reviewOf(page, 2)).toContainText("Wrong");
  await expect(reviewOf(page, 2).getByText("Your answer")).toBeVisible();
  await expect(reviewOf(page, 2).getByText("Key", { exact: true })).toBeVisible();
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
  // Student one takes mock 2 (its questions are its own) and reports question 24.
  const id = await startMock(page, "P5 Mock 2");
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

  // Student two cannot start the paused mock; random mock skips it.
  const other = await browser.newContext();
  await signInStudent(other);
  const page2 = await other.newPage();
  await page2.goto(`/papers/${PAPER}`);
  await expect(mockRow(page2, "P5 Mock 2")).toContainText("Paused");
  await expect(mockRow(page2, "P5 Mock 2").getByRole("button", { name: "Start" })).toHaveCount(0);
  const id2 = await startMock(page2, "P5 Mock 1");
  await submitMock(page2, id2);
  await page2.goto(`/papers/${PAPER}`);
  await page2.getByRole("button", { name: "Start a random mock" }).click();
  await page2.waitForURL(/random=paused/);
  await expect(page2.getByRole("main").getByRole("status")).toContainText("paused");
  await other.close();
});
