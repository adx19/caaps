import { PAPER, PRACTICE_PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { mockRow, option, submitMock } from "./helpers.ts";

test("answer writing practice: write, show the model answer, tick the points earned", async ({
  page,
  student: _signedIn,
}) => {
  await page.goto(`/papers/${PRACTICE_PAPER}`);
  await page.getByRole("button", { name: "Write answers: Practice topic" }).click();
  await page.waitForURL(/\/write\//);
  await expect(page.getByText("Question 1 of 2")).toBeVisible();
  await expect(page.getByRole("table").first()).toContainText("Fee");
  await expect(page.getByText("State the rule.")).toBeVisible();
  // No model answer in the page before Show model answer.
  expect(await page.content()).not.toContain("directly attributable");

  const doc = page.locator(".doc");
  const size = async () =>
    Number.parseFloat(await doc.evaluate((e) => getComputedStyle(e).fontSize));
  const before = await size();
  await page.getByRole("button", { name: "Zoom in" }).click();
  expect(await size()).toBeGreaterThan(before);
  await page.getByRole("button", { name: "Zoom out" }).click();
  expect(await size()).toBe(before);

  await page.getByRole("textbox", { name: "Your answer (optional)" }).fill("My typed answer");
  await page.getByRole("button", { name: "Show model answer" }).click();
  const answer = page.getByRole("region", { name: "Model answer" });
  await expect(answer.locator("u", { hasText: "asset is recognised" })).toBeVisible();
  await expect(answer).toContainText("Marking key: Recognition at cost");
  await expect(answer.getByRole("table", { name: "Working" })).toBeVisible();
  await expect(page.getByRole("textbox", { name: "Your answer (optional)" })).toHaveValue(
    "My typed answer",
  );

  await answer.getByRole("checkbox", { name: /asset is recognised/ }).check();
  await answer.getByRole("button", { name: "Save my marks" }).click();
  await expect(answer.getByRole("status")).toHaveText("You gave yourself 2 of 5 marks.");

  await page.getByRole("button", { name: "Next question" }).click();
  await expect(page.getByText("Question 2 of 2")).toBeVisible();

  // The two points not ticked are in the error log.
  await page.getByRole("link", { name: "My error log" }).click();
  await expect(page.getByRole("heading", { level: 1, name: "My error log" })).toBeVisible();
  const entries = page.getByRole("article");
  await expect(entries).toHaveCount(2);
  await expect(entries.first()).toContainText("Marking key:");
  await entries.first().getByRole("button", { name: "Mark revised" }).click();
  await expect(entries.first().getByRole("button", { name: "Mark not revised" })).toBeVisible();
});

test("AI feedback (beta): consent before the first upload, a photo only, never in a test run's Gemini", async ({
  page,
  student: _signedIn,
}) => {
  await page.goto(`/papers/${PRACTICE_PAPER}`);
  await page.getByRole("button", { name: "Write answers: Practice topic" }).click();
  await page.waitForURL(/\/write\//);
  const panel = page.getByRole("region", { name: "AI feedback (beta)" });
  await expect(panel).toContainText("It can be wrong: it is feedback, not marks.");
  await expect(panel.getByRole("status")).toHaveText("Uploads left today: 5 of 5.");
  const send = panel.getByRole("button", { name: "Get AI feedback" });
  await expect(send).toBeDisabled();

  // A 1x1 PNG stands in for the photo of a handwritten answer.
  const png = Buffer.from(
    "iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=",
    "base64",
  );
  await panel.getByLabel("Photo of your answer").setInputFiles({
    name: "answer.png",
    mimeType: "image/png",
    buffer: png,
  });
  await expect(send).toBeDisabled();
  await panel.getByRole("checkbox", { name: /Google may use my uploads/ }).check();
  await send.click();
  // The test server has no Gemini key: nothing is sent and no upload is used, but the consent is saved.
  await expect(panel.getByRole("alert")).toHaveText("AI feedback is not available yet.");
  await expect(panel.getByRole("status")).toHaveText("Uploads left today: 5 of 5.");
  await page.reload();
  await expect(
    page.getByRole("region", { name: "AI feedback (beta)" }).getByRole("checkbox"),
  ).toHaveCount(0);
});

test("full-paper mock: Part I and Part II on one timer, Part II self-marked, total out of the paper", async ({
  page,
  db,
  student: _signedIn,
}) => {
  await page.goto(`/papers/${PAPER}`);
  await mockRow(page).getByRole("button", { name: "Full paper: 180 min, X5 Mock 1" }).click();
  await page.waitForURL(/\/attempts\//);
  const id = page.url().split("/attempts/")[1]!;
  const { data } = await db
    .from("attempts")
    .select("deadline_at, started_at, part2")
    .eq("id", id)
    .single();
  expect(Date.parse(data!.deadline_at) - Date.parse(data!.started_at)).toBe(180 * 60_000);

  await page.getByRole("link", { name: "Part II: write answers" }).click();
  await page.waitForURL(`/write/${id}`);
  // AI feedback is for answer writing practice only, never in a mock.
  await expect(page.getByRole("region", { name: "AI feedback (beta)" })).toHaveCount(0);
  await expect(page.getByRole("timer")).toBeVisible();
  await expect(page.getByRole("heading", { level: 1 })).toHaveText(/^Question 1 \(a\)/);
  await expect(page.getByRole("button", { name: "Show model answer" })).toHaveCount(0);
  await page.getByRole("textbox", { name: "Your answer (optional)" }).fill("Part II typed");
  await page.getByRole("link", { name: "Part I: MCQs" }).click();
  await page.waitForURL(`/attempts/${id}`);

  // Question 1's key is A: answer B, a wrong answer for the error log.
  await option(page, "B Option two").check();
  await expect(page.getByText("Saving…")).toHaveCount(0);
  await submitMock(page, id);
  // The typed answer was saved on leaving Part II, not lost to the submit.
  const { data: typed } = await db
    .from("attempt_ditems")
    .select("typed")
    .eq("attempt_id", id)
    .eq("position", 1)
    .single();
  expect(typed!.typed).toBe("Part II typed");

  await expect(page.getByText("Part I: 0 / 30")).toBeVisible();
  await expect(page.getByText(/Part II: 0 \/ 10 \(2 questions not marked yet\)/)).toBeVisible();
  await page.getByRole("link", { name: "Mark Part II" }).click();
  await page.waitForURL(`/write/${id}`);
  const answer = page.getByRole("region", { name: "Model answer" });
  for (const box of await answer.getByRole("checkbox").all()) await box.check();
  await answer.getByRole("button", { name: "Save my marks" }).click();
  await expect(answer.getByRole("status")).toHaveText("You gave yourself 5 of 5 marks.");
  await page.getByRole("link", { name: "Back to results" }).click();
  await expect(page.getByText(/Part II: 5 \/ 10 \(1 question not marked yet\)/)).toBeVisible();
  await expect(page.getByText("Total: 5 / 40")).toBeVisible();

  await page.goto("/errors");
  await page.getByRole("combobox", { name: "Paper" }).selectOption(PAPER);
  await page.getByRole("button", { name: "Show" }).click();
  const mcq = page.getByRole("article").filter({ hasText: "Test question 1?" });
  await expect(mcq).toContainText("Your answer: B");
  await expect(mcq).toContainText("Correct: A");
  await expect(mcq.getByRole("table", { name: "Working" })).toBeVisible();
});
