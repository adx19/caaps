import { PAPER } from "./global-setup.ts";
import { expect, test } from "./fixtures.ts";
import { navigator, option, startMock, submitMock } from "./helpers.ts";

test("the home page says what CAAPS is and how its questions are made", async ({ page }) => {
  await page.goto("/");
  await expect(page).toHaveTitle(/CAAPS/);
  const main = page.getByRole("main");
  await expect(main.getByRole("heading", { level: 1 })).toBeVisible();
  await expect(main).toContainText("23 questions, 30 marks, 23 or 180 minutes");
  await expect(main).toContainText("23 questions, one minute each.");

  const sample = main.getByRole("complementary", { name: "Sample question" });
  await expect(sample).toContainText("Sample");
  await expect(sample).toContainText("CAAPS score");
  await expect(sample).toContainText("21 / 30");

  const papers = main.getByRole("list", { name: "Papers", exact: true }).getByRole("listitem");
  await expect(papers).toHaveCount(3);
  await expect(papers.nth(0)).toContainText("Advanced Accounting");
  await expect(papers.nth(1)).toContainText("Corporate and Other Laws");
  await expect(papers.nth(2)).toContainText("Taxation");
  // The local stack has no P1-P3 mocks.
  await expect(papers.nth(0)).toContainText("Being prepared");

  const trail = main.getByRole("list", { name: "Audit trail" }).getByRole("listitem");
  await expect(trail).toHaveCount(5);
  await expect(main).toContainText("A second AI pass answers it without seeing the key");
  await expect(main).toContainText("Unreviewed");
  await expect(main).toContainText("Report this question");
  await expect(main.getByRole("heading", { name: "What you get" })).toBeVisible();
  await expect(main).toContainText("not affiliated with ICAI");

  await main.getByRole("link", { name: "Choose a paper" }).click();
  await page.waitForURL("/papers");
  await expect(page).toHaveTitle("Papers | CAAPS");
});

test("only the home page motif floats, and it rests under reduced motion", async ({ page }) => {
  await page.goto("/");
  const floating = page.locator("[data-motif] .float");
  await expect(floating.first()).not.toHaveCSS("animation-name", "none");
  await page.goto("/papers");
  await expect(page.locator("[data-motif] .float")).toHaveCount(0);
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(floating.first()).toHaveCSS("animation-name", "none");
});

test("the first Tab reaches a skip link that moves focus to the main content", async ({ page }) => {
  await page.goto("/papers");
  await page.keyboard.press("Tab");
  const skip = page.getByRole("link", { name: "Skip to content" });
  await expect(skip).toBeFocused();
  await expect(skip).toBeVisible();
  await page.keyboard.press("Enter");
  await expect(page.locator("main")).toBeFocused();
});

test("a signed-out visitor gets the sign-in button on the paper page", async ({ page }) => {
  await page.goto(`/papers/${PAPER}`);
  await expect(
    page.getByRole("main").getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
});

test("the runner names each question's state, moves focus and shows saving and submitting", async ({
  page,
  student: _signedIn,
}) => {
  const id = await startMock(page);
  await expect(page).toHaveTitle("Mock | CAAPS");

  // A slow save shows "Saving…" until it lands.
  let release = () => {};
  const held = new Promise<void>((r) => (release = r));
  await page.route("**/rest/v1/rpc/save_answer", async (route) => {
    await held;
    await route.continue();
  });
  await option(page, "A Option one").check();
  const bar = page.getByTestId("runner-bar");
  await expect(bar).toContainText("Saving…");
  release();
  await expect(bar).not.toContainText("Saving…");
  await page.unroute("**/rest/v1/rpc/save_answer");

  await page.getByRole("button", { name: "Mark for review" }).click();
  const nav = await navigator(page);
  await expect(
    nav.getByRole("button", { name: "Question 1, answered, marked for review" }),
  ).toHaveAttribute("aria-current", "step");
  await expect(nav.getByRole("button", { name: "Question 2, not answered" })).toBeVisible();
  await expect(nav).toContainText("Answered");
  await expect(nav).toContainText("Marked for review");

  // Moving to another question puts focus on its text.
  await nav.getByRole("button", { name: /^Question 2,/ }).click();
  await expect(page.locator("legend")).toBeFocused();
  await expect(page.locator("legend")).toContainText("Test question 2");
  await page.getByRole("button", { name: "Next", exact: true }).click();
  await expect(page.locator("legend")).toBeFocused();
  await expect(page.locator("legend")).toContainText("Test question 3");

  // Submitting shows its state and cannot be pressed twice.
  await page.route("**/rest/v1/rpc/submit_attempt", async (route) => {
    await new Promise((r) => setTimeout(r, 1500));
    await route.continue();
  });
  await (await navigator(page)).getByRole("button", { name: "Submit mock" }).click();
  await page.getByRole("dialog").getByRole("button", { name: "Submit", exact: true }).click();
  await expect(
    page.getByRole("dialog").getByRole("button", { name: "Submitting…" }),
  ).toBeDisabled();
  await page.waitForURL(`/results/${id}`);
  await expect(page).toHaveTitle("CAAPS score | CAAPS");
});

test("buttons and links outside running text are at least 44px tall on a phone", async ({
  page,
  student: _signedIn,
}, info) => {
  test.skip(info.project.name !== "phone", "phone only");
  await startMock(page);
  const nav = await navigator(page);
  const targets = [
    ...(await page.locator(".site-header a, .site-header button").all()),
    ...(await nav.getByRole("button").all()),
    ...(await page.locator(".runner-bar button, .question .q-actions button").all()),
  ];
  for (const t of targets) {
    const name = (await t.textContent()) ?? "";
    const box = await t.boundingBox();
    expect(box, `${name} is on screen`).not.toBeNull();
    expect(box!.height, name).toBeGreaterThanOrEqual(44);
  }
});

test("each page carries its one faint motif, and mock pages carry none", async ({
  page,
  student: _signedIn,
}) => {
  const motif = page.locator("[data-motif]");
  const expectMotif = async (url: string, kind: string) => {
    await page.goto(url);
    await expect(motif).toHaveCount(1);
    await expect(motif).toHaveAttribute("data-motif", kind);
    await expect(motif).toHaveAttribute("aria-hidden", "true");
    await expect(motif).toHaveCSS("pointer-events", "none");
  };
  await expectMotif("/", "balance-sheet");
  await expectMotif("/papers", "ledger");
  await expectMotif(`/papers/${PAPER}`, "ledger");
  const id = await startMock(page);
  await expect(motif).toHaveCount(0);
  await submitMock(page, id);
  await expect(motif).toHaveAttribute("data-motif", "t-account");
  await expectMotif("/results", "t-account");
});

test("the home page background can be paused, and the choice is remembered", async ({ page }) => {
  await page.goto("/");
  const floating = page.locator("[data-motif] .float").first();
  const footer = page.getByRole("contentinfo");
  await expect(floating).not.toHaveCSS("animation-name", "none");
  await footer.getByRole("button", { name: "Pause background" }).click();
  await expect(floating).toHaveCSS("animation-name", "none");
  await page.reload();
  await expect(floating).toHaveCSS("animation-name", "none");
  await footer.getByRole("button", { name: "Play background" }).click();
  await expect(floating).not.toHaveCSS("animation-name", "none");
  await page.goto("/papers");
  await expect(page.getByRole("button", { name: /background$/ })).toHaveCount(0);
});

test("under reduced motion the background starts paused", async ({ page }) => {
  await page.emulateMedia({ reducedMotion: "reduce" });
  await page.goto("/");
  await expect(
    page.getByRole("contentinfo").getByRole("button", { name: "Play background" }),
  ).toBeVisible();
});

test("the papers page lists P1, P2 and P3 as cards that open the paper", async ({ page }) => {
  await page.goto("/papers");
  const cards = page
    .getByRole("main")
    .getByRole("list", { name: "Papers", exact: true })
    .getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("Being prepared");
  await cards.nth(0).getByRole("link").click();
  await page.waitForURL("/papers/P1");
  await expect(page.getByRole("heading", { level: 1 })).toHaveText("P1: Advanced Accounting");
});

test("the papers page lists the Group II papers P4, P5 and P6 under their own heading", async ({
  page,
}) => {
  await page.goto("/papers");
  await expect(page.getByRole("heading", { level: 2, name: "Group II papers" })).toBeVisible();
  const cards = page
    .getByRole("main")
    .getByRole("list", { name: "Group II papers" })
    .getByRole("listitem");
  await expect(cards).toHaveCount(3);
  await expect(cards.nth(0)).toContainText("Cost and Management Accounting");
  await expect(cards.nth(1)).toContainText("Auditing and Ethics");
  await expect(cards.nth(2)).toContainText("Financial Management and Strategic Management");
  // The local stack has no Group II papers loaded.
  await expect(cards.nth(0)).toContainText("Being prepared");
});

test("signed-out visitors get the sign-in button on the results page", async ({ page }) => {
  await page.goto("/results");
  await expect(
    page.getByRole("main").getByRole("button", { name: "Sign in with Google" }),
  ).toBeVisible();
});
