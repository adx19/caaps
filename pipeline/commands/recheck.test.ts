import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { CheckFile } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { config } from "../config.ts";
import { type GeminiRequest, QuotaStop, type Transport } from "../gemini.ts";
import { contentPaths } from "../store.ts";
import { check } from "./check.ts";
import type { Ctx } from "./context.ts";
import { recheck } from "./recheck.ts";

const { verify, verify2, verify3, explain } = config.models;
const answers = (req: GeminiRequest, pick: (k: number) => string) => {
  const n = (req.prompt.match(/^Item \d+$/gm) ?? []).length;
  if (/^Key: [A-D]$/m.test(req.prompt))
    return JSON.stringify({
      results: Array.from({ length: n }, (_, k) => ({
        item: k + 1,
        ok: true,
        wrong_statement: null,
      })),
    });
  return JSON.stringify({
    results: Array.from({ length: n }, (_, k) => ({
      item: k + 1,
      answer: pick(k),
      confidence: "high",
      working: "w",
      flags: [],
      flag_note: "",
    })),
  });
};

describe("recheck", () => {
  beforeAll(() => {
    for (const m of [verify, verify2, verify3, explain]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, verify3, explain]) delete config.rpm[m];
  });

  it("re-checks questions only flash-lite passed, mock questions first, and records a failure", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-recheck-"));
    const paths = contentPaths(root);
    mkdirSync(path.dirname(paths.taxonomy("P2")), { recursive: true });
    writeFileSync(
      paths.taxonomy("P2"),
      JSON.stringify({
        paper: "P2",
        edition: "July, 2024",
        topics: [{ code: "P2.C03", name: "Directors", level: "chapter" }],
      }),
    );
    const batch = {
      batch_id: "P2-B001",
      paper: "P2",
      attempt: "JAN-2027",
      applicable_from: "JAN-2027",
      applicable_to: null,
      blueprint_version: 1,
      prompt_version: "gen-v4",
      model: "claude",
      created_at: "2026-12-21T00:00:00.000Z",
      cases: [],
      standalone: [
        q({ local_id: "P2-B001-Q001" }),
        q({
          local_id: "P2-B001-Q002",
          stem: "Which company needs a whole-time company secretary?",
        }),
      ],
      skipped: [],
    };
    mkdirSync(paths.batchesDir, { recursive: true });
    writeFileSync(paths.batch("P2-B001"), JSON.stringify(batch));
    mkdirSync(paths.mocksDir("P2"), { recursive: true });
    writeFileSync(
      path.join(paths.mocksDir("P2"), "mock-01.json"),
      JSON.stringify({
        paper: "P2",
        attempt: "JAN-2027",
        blueprint_version: 1,
        number: 1,
        title: "P2 Mock 1",
        items: [{ position: 1, question_id: "P2-B001-Q002", case_id: null }],
      }),
    );
    const ctxWith = (send: Transport["send"]) =>
      ({
        env: { contentDir: root, referenceDir: root },
        paths,
        transport: () => ({ send }),
      }) as unknown as Ctx;

    // check day: the extra checkers are out of quota, so flash-lite alone passes both
    await check(
      ctxWith(async (req) => {
        if (req.model !== verify && req.model !== explain) throw new QuotaStop(req.model);
        return answers(req, () => "C");
      }),
      "P2-B001",
    );
    const read = () => CheckFile.parse(JSON.parse(readFileSync(paths.check("P2-B001"), "utf8")));
    expect(read().items["P2-B001-Q001"]!.result.checkers_passed).toEqual([verify]);

    // re-check day: 3.6-flash picks B for Q001; 3.8-flash agrees with both
    const sent: GeminiRequest[] = [];
    await recheck(
      ctxWith(async (req) => {
        sent.push(req);
        // item 2 is Q001: the mock question Q002 comes first
        return answers(req, (k) => (req.model === verify2 && k === 1 ? "B" : "C"));
      }),
      "P2",
    );
    expect(sent.map((r) => r.model)).toEqual([verify2, verify3]);
    // the question in a named mock goes first
    expect(sent[0]!.prompt.indexOf("whole-time company secretary")).toBeLessThan(
      sent[0]!.prompt.indexOf("Item 2"),
    );
    expect(sent.every((r) => !/^Key: /m.test(r.prompt))).toBe(true);
    const s = read();
    expect(s.items["P2-B001-Q002"]!.recheck).toMatchObject({ failed: false, reported: false });
    expect(s.items["P2-B001-Q001"]!.recheck).toMatchObject({ failed: true, reported: false });
    expect(s.items["P2-B001-Q001"]!.recheck!.reason).toMatch(
      new RegExp(`^${verify2}: blind verifier answered B`),
    );
    expect(s.items["P2-B001-Q001"]!.status).toBe("passed");

    // the next day nothing is due: both extra checkers have seen both questions
    sent.length = 0;
    await recheck(
      ctxWith(async (req) => (sent.push(req), answers(req, () => "C"))),
      "P2",
    );
    expect(sent).toHaveLength(0);
  });
});
