import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { type CheckFile, Question, type Taxonomy } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { config } from "../config.ts";
import { type GeminiRequest, QuotaStop, type Transport } from "../gemini.ts";
import {
  blindChecks,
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
});

describe("blindChecks (V1, second verifier, third for 2-mark and calculation)", () => {
  const { verify, verify2, verify3 } = config.models;
  beforeAll(() => {
    for (const m of [verify, verify2, verify3]) config.rpm[m] = 6_000_000;
  });
  afterAll(() => {
    for (const m of [verify, verify2, verify3]) delete config.rpm[m];
  });
  const item = (n: number, marks: 1 | 2) => ({
    q: Question.parse(q({ local_id: `P1-B001-Q00${n}`, marks, correct_index: 2 })),
    scenario: null,
  });
  // Q001 1-mark, Q002 2-mark, Q003 1-mark that V1 rejects (answers B)
  const items = [item(1, 1), item(2, 2), item(3, 1)];
  const fake = (third: "ok" | "quota") => {
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        if (req.model === verify3 && third === "quota") throw new QuotaStop(verify3);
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

  it("asks the second verifier only about questions V1 did not reject, and the third only about 2-mark ones", async () => {
    const { sent, transport } = fake("ok");
    const out = await blindChecks(transport, "P1", items);
    expect(sent.map((r) => r.model)).toEqual([verify, verify2, verify3]);
    expect(sent[1]!.prompt).not.toContain("Item 3");
    expect(sent[2]!.prompt).not.toContain("Item 2");
    for (const r of sent) expect(r.prompt).not.toContain(items[0]!.q.explanation);
    expect(out[0]!.checks.map((c) => c.model)).toEqual([verify, verify2]);
    expect(out[1]!.checks.map((c) => c.model)).toEqual([verify, verify2, verify3]);
    expect(out[2]!.checks.map((c) => c.model)).toEqual([verify]);
    expect(out.every((o) => o!.skipped.length === 0)).toBe(true);
  });

  it("passes on two checkers and records the third as skipped when gemini-3.6-flash has no quota", async () => {
    const { transport } = fake("quota");
    const out = await blindChecks(transport, "P1", items);
    expect(out[1]!.checks.map((c) => c.model)).toEqual([verify, verify2]);
    expect(out[1]!.skipped).toEqual([verify3]);
    expect(out[0]!.skipped).toEqual([]);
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
