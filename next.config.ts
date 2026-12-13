import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";

// Settings live in CAAPS\.env, the folder above the repo. Next.js already read the repo's own .env,
// and loadEnvFile never overwrites a value that is set, so the repo file and the host's settings win.
const parentEnv = path.resolve(process.cwd(), "..", ".env");
if (existsSync(parentEnv)) process.loadEnvFile(parentEnv);

const config: NextConfig = {
  poweredByHeader: false,
  // next dev would otherwise write an AGENTS.md into the repo.
  agentRules: false,
  experimental: { agentUpgrade: false },
};

export default config;
