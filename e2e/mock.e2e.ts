import type { Page } from "@playwright/test";
import { CASE_POSITIONS, PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";

const startMock = async (page: Page) => {
  await page.goto(`/papers/${PAPER}`);
  await page.getByRole("button", { name: "Start", exact: true }).click();
  await page.waitForURL(/\/attempts\//);
  return page.url().split("/attempts/")[1]!;
};

const option = (page: Page, text: string) => page.getByRole("radio", { name: text });

test("unknown pages answer 404", async ({ request }) => {
  expect((await request.get("/papers/P9")).status()).toBe(404);
  expect((await request.get("/results/e2e00000-0000-4000-8000-999999999999")).status()).toBe(404);
});

test("signed-out visitors are asked to sign in", async ({ page }) => {
  await page.goto(`/papers/${PAPER}`);
  await expect(page.getByText("Sign in with Google to take a mock.")).toBeVisible();
});

test("a student takes a mock from start to score", async ({ page, db, student }) => {
  const id = await startMock(page);
  await expect(page.getByRole("timer")).toHaveText(/^5[34]:\d\d$/);

  // Question 1: correct answer is A (option one).
  await option(page, "A Option one").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(0);
  await page.getByRole("button", { name: "Mark for review" }).click();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("marked_for_review")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.marked_for_review,
    )
    .toBe(true);

  // A case question shows its scenario.
  const nav = page.getByRole("navigation", { name: "Question navigator" });
  await nav.getByRole("button", { name: String(CASE_POSITIONS[0]), exact: true }).click();
  await expect(page.getByText("Test case scenario.")).toBeVisible();
  // Question 21: correct answer is A (2 marks).
  await option(page, "A Option one").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 21)
            .single()
        ).data?.chosen,
    )
    .toBe(0);

  await nav.getByRole("button", { name: "Submit mock" }).click();
  const dialog = page.getByRole("dialog", { name: "Submit this mock?" });
  await expect(dialog).toContainText("Answered 2 of 23");
  await dialog.getByRole("button", { name: "Submit", exact: true }).click();
  await page.waitForURL(`/results/${id}`);
  await expect(page.getByText("3 / 30")).toBeVisible();

  const { data } = await db
    .from("attempts")
    .select("score, submit_reason, user_id")
    .eq("id", id)
    .single();
  expect(data).toEqual({ score: 3, submit_reason: "user", user_id: student.id });
});

test("a double submit scores once", async ({ page, db, student }) => {
  const id = await startMock(page);
  await option(page, "A Option one").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(0);
  await page
    .getByRole("navigation", { name: "Question navigator" })
    .getByRole("button", { name: "Submit mock" })
    .click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).dblclick();
  await page.waitForURL(`/results/${id}`);
  const first = (await db.from("attempts").select("submitted_at, score").eq("id", id).single())
    .data;

  // A second submit from another tab changes nothing.
  const other = await page.context().newPage();
  await other.goto(`/attempts/${id}`);
  await other.waitForURL(`/results/${id}`);
  const again = (await db.from("attempts").select("submitted_at, score").eq("id", id).single())
    .data;
  expect(again).toEqual(first);
  expect(first?.score).toBe(1);
  const { count } = await db
    .from("attempts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", student.id);
  expect(count).toBe(1);
});

test("an answer after the deadline is refused and the mock is scored", async ({
  page,
  db,
  student,
}) => {
  const id = await startMock(page);
  await option(page, "A Option one").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(0);

  // The deadline passes on the server while the page is still open (before pg_cron runs).
  await db
    .from("attempts")
    .update({ deadline_at: new Date(Date.now() - 1000).toISOString() })
    .eq("id", id);
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await option(page, "B Option two").check();

  await page.waitForURL(`/results/${id}`);
  await expect(page.getByText("1 / 30")).toBeVisible();
  await expect(page.getByText("(submitted at the time limit)")).toBeVisible();
  const item = (
    await db.from("attempt_items").select("chosen").eq("attempt_id", id).eq("position", 2).single()
  ).data;
  expect(item?.chosen).toBeNull();
  const { data } = await db.from("attempts").select("submit_reason, user_id").eq("id", id).single();
  expect(data).toEqual({ submit_reason: "deadline", user_id: student.id });
});

test("the timer submits the mock at zero", async ({ page, db, student }) => {
  const id = await startMock(page);
  await db
    .from("attempts")
    .update({ deadline_at: new Date(Date.now() + 3000).toISOString() })
    .eq("id", id);
  await page.reload();
  await page.waitForURL(`/results/${id}`, { timeout: 15_000 });
  await expect(page.getByText("0 / 30")).toBeVisible();
  const { data } = await db.from("attempts").select("submit_reason, user_id").eq("id", id).single();
  expect(data).toEqual({ submit_reason: "deadline", user_id: student.id });
});

test("two tabs share one attempt and the last answer wins", async ({ page, db, student }) => {
  const id = await startMock(page);
  const other = await page.context().newPage();
  // The second tab resumes the same attempt.
  await other.goto(`/papers/${PAPER}`);
  await other.getByRole("button", { name: "Resume" }).click();
  await other.waitForURL(`/attempts/${id}`);

  await option(page, "A Option one").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(0);
  await option(other, "B Option two").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(1);
  await page.reload();
  await expect(option(page, "B Option two")).toBeChecked();

  // Submitting in one tab closes the other.
  await other
    .getByRole("navigation", { name: "Question navigator" })
    .getByRole("button", { name: "Submit mock" })
    .click();
  await other.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).click();
  await other.waitForURL(`/results/${id}`);
  await option(page, "C Option three").check();
  await page.waitForURL(`/results/${id}`);
  const { count } = await db
    .from("attempts")
    .select("id", { count: "exact", head: true })
    .eq("user_id", student.id);
  expect(count).toBe(1);
});

test("a reload mid-mock keeps answers, marks and the deadline", async ({
  page,
  db,
  student: _signedIn,
}) => {
  const id = await startMock(page);
  const deadline = (await db.from("attempts").select("deadline_at").eq("id", id).single()).data
    ?.deadline_at;
  await option(page, "C Option three").check();
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await page.getByRole("button", { name: "Mark for review" }).click();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen, marked_for_review")
            .eq("attempt_id", id)
            .order("position")
            .limit(2)
        ).data,
    )
    .toEqual([
      { chosen: 2, marked_for_review: false },
      { chosen: null, marked_for_review: true },
    ]);

  await page.reload();
  await expect(option(page, "C Option three")).toBeChecked();
  const nav = page.getByRole("navigation", { name: "Question navigator" });
  await expect(nav.getByRole("button", { name: "1", exact: true })).toHaveClass(/answered/);
  await expect(nav.getByRole("button", { name: "2", exact: true })).toHaveClass(/marked/);
  expect(
    (await db.from("attempts").select("deadline_at").eq("id", id).single()).data?.deadline_at,
  ).toBe(deadline);

  await page.goto(`/papers/${PAPER}`);
  await expect(page.getByText("In progress")).toBeVisible();
  await page.getByRole("button", { name: "Resume" }).click();
  await page.waitForURL(`/attempts/${id}`);
});

test("a save lost to the network is reported and can be redone", async ({
  page,
  db,
  student: _signedIn,
}) => {
  const id = await startMock(page);
  await page.route("**/rest/v1/rpc/save_answer", (route) => route.abort("internetdisconnected"));
  await option(page, "A Option one").check();
  await expect(page.getByRole("main").getByRole("alert")).toContainText("Not saved yet", {
    timeout: 15_000,
  });
  expect(
    (
      await db
        .from("attempt_items")
        .select("chosen")
        .eq("attempt_id", id)
        .eq("position", 1)
        .single()
    ).data?.chosen,
  ).toBeNull();

  await page.unroute("**/rest/v1/rpc/save_answer");
  await option(page, "B Option two").check();
  await expect
    .poll(
      async () =>
        (
          await db
            .from("attempt_items")
            .select("chosen")
            .eq("attempt_id", id)
            .eq("position", 1)
            .single()
        ).data?.chosen,
    )
    .toBe(1);
  await expect(page.getByRole("main").getByRole("alert")).toHaveCount(0);
  // The old answer's retries (2 s apart) must not overwrite the newer one.
  await page.waitForTimeout(4500);
  expect(
    (
      await db
        .from("attempt_items")
        .select("chosen")
        .eq("attempt_id", id)
        .eq("position", 1)
        .single()
    ).data?.chosen,
  ).toBe(1);
});
