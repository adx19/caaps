import { mkdirSync, mkdtempSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, expect, it } from "vite-plus/test";
import { envFile } from "./env.ts";

describe("envFile", () => {
  it("prefers the repo's .env, then the folder above, else none", () => {
    const parent = mkdtempSync(path.join(tmpdir(), "caaps-env-"));
    const repo = path.join(parent, "caaps");
    mkdirSync(repo);
    expect(envFile(repo)).toBeNull();
    writeFileSync(path.join(parent, ".env"), "X=1");
    expect(envFile(repo)).toBe(path.join(parent, ".env"));
    writeFileSync(path.join(repo, ".env"), "X=2");
    expect(envFile(repo)).toBe(path.join(repo, ".env"));
  });
});
