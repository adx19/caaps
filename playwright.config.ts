import { defineConfig, devices } from "@playwright/test";
import { localStack } from "./e2e/local-stack.ts";

const stack = localStack();
const port = 3100;

export default defineConfig({
  testDir: "e2e",
  testMatch: "*.e2e.ts",
  globalSetup: "./e2e/global-setup.ts",
  forbidOnly: Boolean(process.env.CI),
  reporter: process.env.CI ? "github" : "list",
  use: { baseURL: `http://localhost:${port}`, trace: "retain-on-failure" },
  // Laptop first, then phone: the report test pauses a shared mock, so the two never run at once.
  projects: [
    { name: "laptop", use: { ...devices["Desktop Chrome"] } },
    { name: "phone", use: { ...devices["Pixel 7"] }, dependencies: ["laptop"] },
  ],
  webServer: {
    // CI builds first and serves the build; locally the dev server is enough.
    command: process.env.CI
      ? `pnpm exec next start --port ${port}`
      : `pnpm exec next dev --port ${port}`,
    url: `http://localhost:${port}/papers`,
    reuseExistingServer: false,
    timeout: 180_000,
    env: {
      NEXT_PUBLIC_SUPABASE_URL: stack.url,
      NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY: stack.publishableKey,
      NEXT_TELEMETRY_DISABLED: "1",
      // Browser tests never call Gemini: an empty key (set, so CAAPS\.env cannot fill it) means "not available".
      GEMINI_FEEDBACK_API_KEY: "",
    },
  },
});
