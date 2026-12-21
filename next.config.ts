import { existsSync } from "node:fs";
import path from "node:path";
import type { NextConfig } from "next";
import { securityHeaders } from "./src/lib/site.ts";

// Settings live in CAAPS\.env, the folder above the repo. Next.js already read the repo's own .env,
// and loadEnvFile never overwrites a value that is set, so the repo file and the host's settings win.
const parentEnv = path.resolve(process.cwd(), "..", ".env");
if (existsSync(parentEnv)) process.loadEnvFile(parentEnv);

const config: NextConfig = {
  poweredByHeader: false,
  // next dev would otherwise write an AGENTS.md into the repo.
  agentRules: false,
  // AI feedback photos (up to 4 MB) reach the server action in the request body.
  experimental: { agentUpgrade: false, serverActions: { bodySizeLimit: "5mb" } },
  async headers() {
    const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
    if (!supabaseUrl) throw new Error("NEXT_PUBLIC_SUPABASE_URL must be set (see .env.example)");
    return [
      {
        source: "/:path*",
        headers: securityHeaders(supabaseUrl, process.env.NODE_ENV === "production"),
      },
      // A student's own attempts and results stay out of search results.
      ...[
        "/attempts/:path*",
        "/practice/:path*",
        "/write/:path*",
        "/errors",
        "/results",
        "/results/:path*",
      ].map((source) => ({
        source,
        headers: [{ key: "X-Robots-Tag", value: "noindex" }],
      })),
    ];
  },
};

export default config;
