import { PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { option, startMock, submitMock } from "./helpers.ts";

test("signed-out visitors are asked to sign in to see their ledger", async ({ page }) => {
  await page.goto("/ledger");
  await expect(
    page.getByRole("main").getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
});

test("a new student's ledger is empty, then shows the mock they took", async ({
  page,
  student: _signedIn,
}) => {
  await page.goto("/");
  await page.getByRole("banner").getByRole("link", { name: "Your ledger" }).click();
  await page.waitForURL("/ledger");
  await expect(page).toHaveTitle("Your ledger | CAAPS");
  const main = page.getByRole("main");
  await expect(main).toContainText("No mocks taken yet.");

  const id = await startMock(page);
  await option(page, "A Option one").check();
  await expect(page.getByTestId("runner-bar")).not.toContainText("Saving…");
  await submitMock(page, id);

  await page.goto("/ledger");
  await expect(main).toContainText("Member since");
  const totals = main.getByRole("table", { name: "Totals" });
  await expect(totals.getByRole("row", { name: /Mocks taken/ })).toContainText("1");
  await expect(totals.getByRole("row", { name: /Questions answered/ })).toContainText("1");
  await expect(totals.getByRole("row", { name: /Overall accuracy/ })).toContainText("100%");

  const byPaper = main.getByRole("table", { name: "By paper" });
  await expect(byPaper.getByRole("row", { name: /^P1/ })).toContainText("-");
  await expect(byPaper.getByRole("row", { name: new RegExp(`^${PAPER}`) })).toContainText("1");

  await expect(main.getByRole("table", { name: `${PAPER} scores` })).toContainText("1 / 30");
  await expect(main).toContainText("Current streak: 1 day");
  await expect(main).toContainText("Answer at least 3 questions in a chapter");
  await main.getByRole("link", { name: /X5 Mock 1/ }).click();
  await page.waitForURL(`/results/${id}`);

  // Nothing scrolls sideways on the narrowest phone, tables included.
  await page.setViewportSize({ width: 320, height: 640 });
  for (const url of [
    "/",
    "/papers",
    `/papers/${PAPER}`,
    "/ledger",
    "/results",
    `/results/${id}`,
    "/privacy",
  ]) {
    await page.goto(url);
    const overflow = await page.evaluate(() => document.documentElement.scrollWidth - innerWidth);
    expect(overflow, url).toBeLessThanOrEqual(0);
  }
});
