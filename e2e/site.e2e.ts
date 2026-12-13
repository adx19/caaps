import { expect, test } from "./fixtures.ts";

test("the privacy policy is linked from every page and says how to ask for deletion", async ({
  page,
}) => {
  await page.goto("/");
  await page.getByRole("contentinfo").getByRole("link", { name: "Privacy policy" }).click();
  await page.waitForURL("/privacy");
  await expect(page).toHaveTitle("Privacy policy | CAAPS");
  const main = page.getByRole("main");
  await expect(main).toContainText("Mumbai");
  await expect(main.getByRole("link", { name: /@gmail\.com$/ })).toHaveAttribute(
    "href",
    /^mailto:/,
  );
});

test("robots.txt, the sitemap and the share image are served", async ({ request }) => {
  const robots = await (await request.get("/robots.txt")).text();
  expect(robots).toContain("Allow: /");
  expect(robots).toMatch(/Sitemap: .*\/sitemap\.xml/);
  const sitemap = await (await request.get("/sitemap.xml")).text();
  expect(sitemap).toContain("/privacy</loc>");
  const image = await request.get("/opengraph-image");
  expect(image.headers()["content-type"]).toBe("image/png");
});

test("pages send the security headers, and private pages ask not to be indexed", async ({
  request,
}) => {
  const home = (await request.get("/")).headers();
  expect(home["x-content-type-options"]).toBe("nosniff");
  expect(home["x-frame-options"]).toBe("DENY");
  expect(home["referrer-policy"]).toBe("strict-origin-when-cross-origin");
  if (process.env.CI) expect(home["content-security-policy"]).toContain("frame-ancestors 'none'");
  expect(home["x-robots-tag"]).toBeUndefined();
  expect((await request.get("/results")).headers()["x-robots-tag"]).toBe("noindex");
});
