import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { CheckFile, Question, type Taxonomy } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { config } from "../config.ts";
import { type GeminiRequest, QuotaStop, type Transport } from "../gemini.ts";
import { contentPaths } from "../store.ts";
import type { Ctx } from "./context.ts";
import {
  blindChecks,
  check,
  chapterOutline,
  checkExplanations,
  retireItems,
  rewriteExplanations,
  verifyMany,
} from "./check.ts";

const verdict = (item: number) => ({
  item,
  answer: "C",
  confidence: "high",
  working: `item ${item}`,
  flags: [],
  flag_note: "",
});

describe("verifyMany (V1 batching)", () => {
  beforeAll(() => void (config.rpm[config.models.verify] = 6_000_000));
  afterAll(() => {
    delete config.rpm[config.models.verify];
  });

  it("sends up to 8 questions per call, blind, and maps each verdict back to its question", async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      q: Question.parse(q({ local_id: `P2-B001-Q${String(i + 1).padStart(3, "0")}` })),
      scenario: i < 2 ? "A case about directors." : null,
      outline: "P2.C03 Directors (units: P2.C03.1 Appointment)",
    }));
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        // first call: verdicts out of order and item 3 missing; second call: both items
        const results =
          sent.length === 1 ? [8, 1, 2, 4, 5, 6, 7].map(verdict) : [1, 2].map(verdict);
        return JSON.stringify({ results });
      },
    };
    const out = await verifyMany(transport, "P2", items);
    expect(sent).toHaveLength(2);
    expect(out[2]).toBeUndefined();
    expect(out[0]?.working).toBe("item 1");
    expect(out[7]?.working).toBe("item 8");
    expect(out[9]?.working).toBe("item 2");
    for (const req of sent) {
      expect(req.model).toBe(config.models.verify);
      // blind: no key and no explanation reach the verifier
      expect(req.prompt).not.toContain(items[0]!.q.explanation);
      expect(req.prompt).not.toMatch(/correct_index|\(key\)/);
    }
    expect(sent[0]!.prompt).toContain(
      "Syllabus outline: P2.C03 Directors (units: P2.C03.1 Appointment)",
    );
    expect(sent[0]!.prompt).toContain("Item 8");
    expect(sent[0]!.prompt).not.toContain("Item 9");
  });

  it("asks for the working before the answer, so the letter comes after the solving", async () => {
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        return JSON.stringify({ results: [verdict(1)] });
      },
    };
    await verifyMany(transport, "P2", [{ q: Question.parse(q()), scenario: null, outline: "x" }]);
    const props = (
      sent[0]!.jsonSchema as { properties: { results: { items: { properties: object } } } }
    ).properties.results.items.properties;
    const keys = Object.keys(props);
    expect(keys.indexOf("working")).toBeLessThan(keys.indexOf("answer"));
    expect(sent[0]!.prompt).toMatch(/working: "max 80 words",\s*answer:/);
  });
});

describe("blindChecks (main checker, then the extra ones while their quota lasts)", () => {
  const { verify, verify2, verify3 } = config.models;
  beforeAll(() => {
    for (const m of [verify, verify2, verify3]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, verify3]) delete config.rpm[m];
  });
  const item = (n: number, marks: 1 | 2) => ({
    q: Question.parse(
      q({ local_id: `P1-B001-Q${String(n).padStart(3, "0")}`, marks, correct_index: 2 }),
    ),
    scenario: null,
  });
  // Q001 1-mark, Q002 2-mark, Q003 1-mark that the main checker rejects (answers B)
  const items = [item(1, 1), item(2, 2), item(3, 1)];
  /** quota: models that are out of daily quota; after: calls a model answers before it runs out. */
  const fake = (quota: Record<string, number> = {}) => {
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        const left = quota[req.model];
        if (left !== undefined) {
          if (left <= 0) throw new QuotaStop(req.model);
          quota[req.model] = left - 1;
        }
        sent.push(req);
        const n = (req.prompt.match(/^Item \d+$/gm) ?? []).length;
        const rejectThird = req.model === verify && n === 3;
        return JSON.stringify({
          results: Array.from({ length: n }, (_, k) => ({
            ...verdict(k + 1),
            answer: rejectThird && k === 2 ? "B" : "C",
          })),
        });
      },
    };
    return { sent, transport };
  };

  it("checks a Claude batch on flash-lite, then 3.6-flash and 3.8-flash on what flash-lite did not reject", async () => {
    const { sent, transport } = fake();
    const out = await blindChecks(transport, "P1", items, "claude");
    expect(verify).toBe("gemini-3.5-flash-lite");
    expect(sent.map((r) => r.model)).toEqual([verify, verify2, verify3]);
    expect(sent[1]!.prompt).not.toContain("Item 3");
    for (const r of sent) expect(r.prompt).not.toContain(items[0]!.q.explanation);
    expect(out[0]!.checks.map((c) => c.model)).toEqual([verify, verify2, verify3]);
    expect(out[1]!.checks.map((c) => c.model)).toEqual([verify, verify2, verify3]);
    expect(out[2]!.checks.map((c) => c.model)).toEqual([verify]);
    expect(out.every((o) => o!.skipped.length === 0)).toBe(true);
  });

  it("never asks the writer, and records an extra checker out of quota as skipped", async () => {
    const { sent, transport } = fake({ [verify2]: 0 });
    const out = await blindChecks(transport, "P1", items, "gemini-3.8-flash");
    expect(sent.map((r) => r.model)).toEqual([verify]);
    expect(out[0]!.checks.map((c) => c.model)).toEqual([verify]);
    expect(out[0]!.skipped).toEqual([verify2]);
    expect(out[2]!.skipped).toEqual([]);
  });

  it("skips a reserved model without calling it and records it as skipped", async () => {
    const { sent, transport } = fake();
    const out = await blindChecks(transport, "P1", items, "claude", [verify3]);
    expect(sent.map((r) => r.model)).toEqual([verify, verify2]);
    expect(out[0]!.checks.map((c) => c.model)).toEqual([verify, verify2]);
    expect(out[0]!.skipped).toEqual([verify3]);
    expect(out[2]!.skipped).toEqual([]);
  });

  it("keeps the verdicts an extra checker gave before its quota ran out", async () => {
    const ten = Array.from({ length: 10 }, (_, i) => item(i + 1, 1));
    const { transport } = fake({ [verify2]: 1 });
    const out = await blindChecks(transport, "P1", ten, "claude");
    expect(out[7]!.checks.map((c) => c.model)).toEqual([verify, verify2, verify3]);
    expect(out[8]!.checks.map((c) => c.model)).toEqual([verify, verify3]);
    expect(out[8]!.skipped).toEqual([verify2]);
  });
});

describe("check on a batch written by Claude", () => {
  const { verify, verify2, verify3 } = config.models;
  beforeAll(() => {
    for (const m of [verify, verify2, verify3, config.models.explain]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, verify3, config.models.explain]) delete config.rpm[m];
  });

  it("drops a rejected question instead of asking Gemini to rewrite it, and repairs a number in calc.answer", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-check-"));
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
    const calcQ = q({
      local_id: "P2-B001-Q002",
      stem: "A company pays a fee of 1,000 for each of 15 directors. What is the total fee?",
      options: ["₹ 15,000", "₹ 1,500", "₹ 10,000", "₹ 16,000"],
      correct_index: 0,
      kind: "calculation",
      calc: {
        inputs: { fee: 1000, directors: 15 },
        steps: [{ name: "total_fee", expr: "fee * directors" }],
        answer: "15000",
        unit: "INR",
        tolerance: 0.5,
      },
    });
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
        calcQ,
        q({
          local_id: "P2-B001-Q003",
          stem: "Which company needs a company secretary in whole-time employment?",
        }),
      ],
      skipped: [],
    };
    mkdirSync(paths.batchesDir, { recursive: true });
    writeFileSync(paths.batch("P2-B001"), JSON.stringify(batch));
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        const n = (req.prompt.match(/^Item \d+$/gm) ?? []).length;
        // the explanation check (also flash-lite) is the call that is shown the key
        if (/^Key: [A-D]$/m.test(req.prompt))
          return JSON.stringify({
            results: Array.from({ length: n }, (_, k) => ({
              item: k + 1,
              ok: true,
              wrong_statement: null,
            })),
          });
        // every checker answers C (the key of Q001 and Q003); Q002's key is A, and Q003 is rejected by flash-lite
        return JSON.stringify({
          results: Array.from({ length: n }, (_, k) => ({
            ...verdict(k + 1),
            answer:
              req.prompt.includes("15 directors") && k === 1
                ? "A"
                : req.model === verify && k === 2
                  ? "B"
                  : "C",
          })),
        });
      },
    };
    const ctx = {
      env: { contentDir: root, referenceDir: root },
      paths,
      transport: () => transport,
    } as unknown as Ctx;
    await check(ctx, "P2-B001");
    const state = CheckFile.parse(JSON.parse(readFileSync(paths.check("P2-B001"), "utf8")));
    // only blind checks (shown the syllabus outline) and explanation checks (shown the key): no rewrite call
    expect(sent.every((r) => /^Syllabus outline: |^Key: [A-D]$/m.test(r.prompt))).toBe(true);
    expect(state.items["P2-B001-Q001"]!.status).toBe("passed");
    expect(state.items["P2-B001-Q001"]!.result.checkers_passed).toEqual([verify, verify2, verify3]);
    expect(state.items["P2-B001-Q002"]!.status).toBe("passed");
    expect(state.items["P2-B001-Q002"]!.result.calc_ok).toBe(true);
    expect(Question.parse(state.items["P2-B001-Q002"]!.replacement).calc!.answer).toBe("total_fee");
    // rejected only by flash-lite: re-checked in the same run by 3.6-flash and 3.8-flash, which agree
    expect(state.items["P2-B001-Q003"]!.status).toBe("passed");
    expect(state.items["P2-B001-Q003"]!.regenerated).toBe(false);
    expect(state.items["P2-B001-Q003"]!.awaiting_stronger).toBeUndefined();
    expect(state.items["P2-B001-Q003"]!.result.checkers_passed).toEqual([verify2, verify3]);
  });
});

describe("a Claude question rejected only by flash-lite", () => {
  const { verify, verify2, verify3, explain } = config.models;
  beforeAll(() => {
    for (const m of [verify, verify2, verify3, explain]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, verify3, explain]) delete config.rpm[m];
  });
  /** answers: what each model answers for the question (key C); a model missing from it is out of quota. */
  const setup = () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-strong-"));
    const paths = contentPaths(root);
    mkdirSync(path.dirname(paths.taxonomy("P3")), { recursive: true });
    writeFileSync(
      paths.taxonomy("P3"),
      JSON.stringify({
        paper: "P3",
        edition: "July, 2025",
        topics: [{ code: "P3.C03", name: "Heads of Income", level: "chapter" }],
      }),
    );
    mkdirSync(paths.batchesDir, { recursive: true });
    writeFileSync(
      paths.batch("P3-B001"),
      JSON.stringify({
        batch_id: "P3-B001",
        paper: "P3",
        attempt: "JAN-2027",
        applicable_from: "JAN-2027",
        applicable_to: "JAN-2027",
        blueprint_version: 1,
        prompt_version: "claude-v1",
        model: "claude",
        created_at: "2026-12-22T00:00:00.000Z",
        cases: [],
        standalone: [q({ local_id: "P3-B001-Q001", topic_code: "P3.C03", section: "IT" })],
        skipped: [],
      }),
    );
    const run = async (answers: Record<string, string | null>) => {
      const sent: string[] = [];
      const transport: Transport = {
        async send(req) {
          if (/^Key: [A-D]$/m.test(req.prompt))
            return JSON.stringify({ results: [{ item: 1, ok: true, wrong_statement: null }] });
          if (!(req.model in answers)) throw new QuotaStop(req.model);
          sent.push(req.model);
          return JSON.stringify({
            results: [
              { ...verdict(1), answer: answers[req.model], working: `${req.model} cites s.x` },
            ],
          });
        },
      };
      const ctx = {
        env: { contentDir: root, referenceDir: root },
        paths,
        transport: () => transport,
      } as unknown as Ctx;
      await check(ctx, "P3-B001");
      const state = CheckFile.parse(JSON.parse(readFileSync(paths.check("P3-B001"), "utf8")));
      return { sent, item: state.items["P3-B001-Q001"]! };
    };
    return run;
  };

  it("is held, not dropped, while no stronger checker has quota, and checked again on a later run", async () => {
    const run = setup();
    const first = await run({ [verify]: "B" });
    expect(first.item.status).toBe("held");
    expect(first.item.awaiting_stronger).toBe(true);
    expect(first.item.reason).toMatch(/rejected only by gemini-3\.5-flash-lite/);
    // next run with quota: flash-lite is not asked again; 3.6-flash and 3.8-flash agree, so it passes
    const second = await run({ [verify]: "B", [verify2]: "C", [verify3]: "C" });
    expect(second.sent).toEqual([verify2, verify3]);
    expect(second.item.status).toBe("passed");
    expect(second.item.awaiting_stronger).toBeUndefined();
    expect(second.item.result.checkers_passed).toEqual([verify2, verify3]);
  });

  it("is dropped when the stronger checkers reject it too", async () => {
    const run = setup();
    const { item } = await run({ [verify]: "B", [verify2]: "B", [verify3]: "B" });
    expect(item.status).toBe("dropped");
    expect(item.reason).toContain(`${verify2} cites s.x`);
  });

  it("is held for the reviewer, with each checker's cited working, when the stronger checkers disagree", async () => {
    const run = setup();
    const { item } = await run({ [verify]: "B", [verify2]: "C", [verify3]: "D" });
    expect(item.status).toBe("held");
    expect(item.awaiting_stronger).toBeUndefined();
    expect(item.reason).toContain(`${verify2} answered C (high): ${verify2} cites s.x`);
    expect(item.reason).toContain(`${verify3} answered D (high): ${verify3} cites s.x`);
  });
});

describe("check with the writer's model reserved for growth", () => {
  const { verify, verify2, explain, generate } = config.models;
  beforeAll(() => {
    for (const m of [verify, verify2, explain, generate]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, explain, generate]) delete config.rpm[m];
  });

  it("asks the writer for no rewrite: a rejected question and a flagged explanation wait for the next run", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-check-"));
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
      prompt_version: "gen-v5",
      model: generate,
      created_at: "2026-12-21T00:00:00.000Z",
      cases: [],
      standalone: [
        q({ local_id: "P2-B001-Q001" }),
        q({ local_id: "P2-B001-Q002", stem: "Which board meeting needs a quorum of one third?" }),
        q({
          local_id: "P2-B001-Q003",
          stem: "Which company needs a company secretary in whole-time employment?",
        }),
      ],
      skipped: [],
    };
    mkdirSync(paths.batchesDir, { recursive: true });
    writeFileSync(paths.batch("P2-B001"), JSON.stringify(batch));
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        const n = (req.prompt.match(/^Item \d+$/gm) ?? []).length;
        // the explanation check flags Q002's explanation (item 2)
        if (/^Key: [A-D]$/m.test(req.prompt))
          return JSON.stringify({
            results: Array.from({ length: n }, (_, k) => ({
              item: k + 1,
              ok: k !== 1,
              wrong_statement: k === 1 ? "wrong section" : null,
            })),
          });
        // every checker answers C, the key; flash-lite rejects Q003 (item 3)
        return JSON.stringify({
          results: Array.from({ length: n }, (_, k) => ({
            ...verdict(k + 1),
            answer: req.model === verify && k === 2 ? "B" : "C",
          })),
        });
      },
    };
    const ctx = {
      env: { contentDir: root, referenceDir: root },
      paths,
      transport: () => transport,
    } as unknown as Ctx;
    await check(ctx, "P2-B001", [generate]);
    const state = CheckFile.parse(JSON.parse(readFileSync(paths.check("P2-B001"), "utf8")));
    expect(sent.some((r) => r.model === generate)).toBe(false);
    expect(state.items["P2-B001-Q001"]!.status).toBe("passed");
    expect(state.items["P2-B001-Q002"]).toBeUndefined();
    expect(state.items["P2-B001-Q003"]).toBeUndefined();
  });
});

describe("chapterOutline", () => {
  const taxonomy: Taxonomy = {
    paper: "P2",
    edition: "July, 2024",
    topics: [
      { code: "P2.C03", name: "Directors", level: "chapter" },
      { code: "P2.C03.1", name: "Appointment", level: "unit" },
      { code: "P2.C03.2", name: "Removal", level: "unit" },
      { code: "P2.C04", name: "Meetings", level: "chapter" },
    ],
  };
  it("gives the question's chapter and its units", () => {
    expect(chapterOutline(taxonomy, "P2.C03.2")).toBe(
      "P2.C03 Directors (units: P2.C03.1 Appointment; P2.C03.2 Removal)",
    );
    expect(chapterOutline(taxonomy, "P2.C04")).toBe("P2.C04 Meetings");
  });
});

describe("V2 explanation check", () => {
  beforeAll(() => {
    config.rpm[config.models.explain] = 6_000_000;
    config.rpm[config.models.generate] = 6_000_000;
  });
  afterAll(() => {
    delete config.rpm[config.models.explain];
    delete config.rpm[config.models.generate];
  });
  const items = Array.from({ length: 12 }, (_, i) => ({
    q: Question.parse(q({ local_id: `P2-B001-Q${String(i + 1).padStart(3, "0")}` })),
    scenario: null,
  }));

  it("sends up to 10 per call with the key and explanation, and maps flags back", async () => {
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        const results =
          sent.length === 1
            ? Array.from({ length: 10 }, (_, k) => ({
                item: k + 1,
                ok: k !== 4,
                wrong_statement: k === 4 ? "Section 149(1) says three, not two." : null,
              }))
            : [{ item: 2, ok: true, wrong_statement: null }];
        return JSON.stringify({ results });
      },
    };
    const out = await checkExplanations(transport, "P2", items);
    expect(sent).toHaveLength(2);
    expect(sent[0]!.model).toBe(config.models.explain);
    expect(sent[0]!.prompt).toContain("Key: C");
    expect(sent[0]!.prompt).toContain(items[0]!.q.explanation);
    expect(sent[0]!.prompt).toContain("Item 10");
    expect(sent[0]!.prompt).not.toContain("Item 11");
    expect(out[4]).toEqual({ ok: false, note: "Section 149(1) says three, not two." });
    expect(out[0]).toEqual({ ok: true, note: null });
    expect(out[10]).toBeUndefined();
    expect(out[11]).toEqual({ ok: true, note: null });
  });

  it("rewrites only the explanation, in one call for the flagged questions", async () => {
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        return JSON.stringify({
          results: [
            {
              item: 1,
              explanation: "A new explanation that is long enough to pass the schema rules.",
            },
          ],
        });
      },
    };
    const out = await rewriteExplanations(transport, "P2", [
      { ...items[0]!, note: "wrong section" },
      { ...items[1]!, note: "wrong limit" },
    ]);
    expect(sent).toHaveLength(1);
    expect(sent[0]!.model).toBe(config.models.generate);
    expect(sent[0]!.prompt).toContain("Reviewer note: wrong section");
    expect(out[0]).toBe("A new explanation that is long enough to pass the schema rules.");
    expect(out[1]).toBeUndefined();
  });
});

describe("retireItems", () => {
  const base = (): CheckFile => ({
    batch_id: "P2-B001",
    items: {
      "P2-B001-Q006": {
        status: "passed",
        regenerated: false,
        result: {} as never,
        verifier: null,
        reason: null,
      },
    },
  });
  it("drops the question with the reviewer's reason", () => {
    const s = retireItems(base(), ["P2-B001-Q006"], "out of Inter scope");
    expect(s.items["P2-B001-Q006"]).toMatchObject({
      status: "dropped",
      reason: "retired by reviewer: out of Inter scope",
    });
  });
  it("refuses an id that is not in the batch", () => {
    expect(() => retireItems(base(), ["P2-B001-Q099"], "x")).toThrow(/P2-B001-Q099/);
  });
});
