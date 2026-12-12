import { mkdirSync, mkdtempSync, readdirSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { config } from "../config.ts";
import type { Transport } from "../gemini.ts";
import { contentPaths } from "../store.ts";
import type { Ctx } from "./context.ts";
import { tag } from "./read.ts";

const row = {
  q_no: 1,
  marks: 1,
  section: null,
  case_id: null,
  case_size: null,
  topic_code: "P2.C01",
  unmapped_note: null,
  kind: "concept",
  difficulty: "easy",
  skill: "recall",
};

/** Temp reference and content folders with a P2 taxonomy, one past paper and the MTP. */
function setup(replies: object[]) {
  const root = mkdtempSync(path.join(tmpdir(), "caaps-tag-"));
  const referenceDir = path.join(root, "reference");
  const contentDir = path.join(root, "content");
  mkdirSync(path.join(referenceDir, "P2-Law"), { recursive: true });
  mkdirSync(path.join(referenceDir, "MTP"), { recursive: true });
  writeFileSync(path.join(referenceDir, "P2-Law", "P2-Jan-2025.pdf"), "pdf");
  writeFileSync(path.join(referenceDir, "MTP", "MTP.pdf"), "pdf");
  const paths = contentPaths(contentDir);
  mkdirSync(path.dirname(paths.taxonomy("P2")), { recursive: true });
  writeFileSync(
    paths.taxonomy("P2"),
    JSON.stringify({
      paper: "P2",
      edition: "July, 2024",
      topics: [{ code: "P2.C01", name: "Chapter 1", level: "chapter" }],
    }),
  );
  const transport: Transport & { calls: number } = {
    calls: 0,
    async send() {
      return JSON.stringify(replies[transport.calls++]);
    },
  };
  const ctx = {
    env: { referenceDir, contentDir, geminiKey: "test-key-0000" },
    paths,
    transport: () => transport,
  } as unknown as Ctx;
  return { ctx, paths, transport };
}

describe("tag", () => {
  // The fake transport needs no pacing between calls.
  beforeAll(() => void (config.rpm[config.models.read] = 6_000_000));
  afterAll(() => void delete config.rpm[config.models.read]);

  it("notes a paper with no MCQs (Part II only), goes on, and does not ask again on resume", async () => {
    const { ctx, paths, transport } = setup([{ rows: [] }, { rows: [row] }]);
    await tag(ctx, "P2", false);
    expect(readdirSync(paths.tagsDir("P2"))).toEqual(["MTP.json"]);
    await tag(ctx, "P2", false);
    expect(transport.calls).toBe(2);
  });
});
