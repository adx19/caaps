import { defineConfig } from "vite-plus";

export default defineConfig({
  fmt: {
    // Prompt files hold the plan's exact wording; never reformat them.
    ignorePatterns: ["pipeline/prompts/**"],
  },
  lint: {
    options: { typeAware: true, typeCheck: true },
  },
  test: {
    include: ["src/**/*.test.ts", "pipeline/**/*.test.ts", "e2e/**/*.test.ts"],
  },
});
