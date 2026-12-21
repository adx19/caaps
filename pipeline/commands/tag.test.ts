import { mkdirSync, mkdtempSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { TagFile } from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import type { Transport } from "../gemini.ts";
import { contentPaths } from "../store.ts";
import type { Ctx } from "./context.ts";
import { pastPaperAttempt, tag } from "./read.ts";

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
  beforeAll(() => void (config.rpm[config.models.tag] = 6_000_000));
  afterAll(() => {
    delete config.rpm[config.models.tag];
  });

  it("notes a paper with no MCQs (Part II only), goes on, and does not ask again on resume", async () => {
    const { ctx, paths, transport } = setup([{ rows: [] }, ...Array(8).fill({ rows: [row] })]);
    await tag(ctx, "P2", false);
    expect(readdirSync(paths.tagsDir("P2"))).toHaveLength(8);
    await tag(ctx, "P2", false);
    expect(transport.calls).toBe(9);
  });

  it("tags each of the 8 model test papers on its own, as old-pattern MTP tags", async () => {
    const { ctx, paths } = setup([{ rows: [] }, ...Array(8).fill({ rows: [row] })]);
    await tag(ctx, "P2", false);
    const files = readdirSync(paths.tagsDir("P2")).sort();
    expect(files).toEqual(
      Array.from({ length: 8 }, (_, i) => `model-test-papers-2025-${i + 1}.json`).sort(),
    );
    const t = TagFile.parse(
      JSON.parse(readFileSync(path.join(paths.tagsDir("P2"), files[0]!), "utf8")),
    );
    expect(t).toMatchObject({
      is_mtp: true,
      attempt: "MAY-2025",
      source: "model-test-papers-2025",
    });
  });
});

describe("pastPaperAttempt (past paper file names)", () => {
  it("reads Jan, May, Sep and Sept", () => {
    expect(pastPaperAttempt("P1-Jan-2026.pdf")).toBe("JAN-2026");
    expect(pastPaperAttempt("P2-May-2026.pdf")).toBe("MAY-2026");
    expect(pastPaperAttempt("P3-Sep-2025.pdf")).toBe("SEP-2025");
    expect(pastPaperAttempt("P4-Sept-2026.pdf")).toBe("SEP-2026");
    expect(pastPaperAttempt("p5-sept-2025.PDF")).toBe("SEP-2025");
  });
  it("ignores other files", () => {
    for (const f of [
      "P4-Oct-2026.pdf",
      "P4-Sept-2026-Key.pdf",
      "RTP-Jan-2027.pdf",
      "P4-Septe-2026.pdf",
    ])
      expect(pastPaperAttempt(f)).toBeNull();
  });
});
