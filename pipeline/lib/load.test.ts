import { describe, expect, it } from "vite-plus/test";
import {
  Batch,
  type CheckFile,
  DBatch,
  type Mock,
  type Taxonomy,
} from "../../src/lib/schema/index.ts";
import { q as base, dq } from "../../src/lib/schema/test-fixtures.ts";
import { buildDLoad, buildLoad, buildPart2Rows, uuidFor } from "./load.ts";

const q = (over: Record<string, unknown>) => base({ topic_code: "P2.C01.1", ...over });
const sid = (n: number) => `P2-B001-Q${String(n).padStart(3, "0")}`;
const batch = Batch.parse({
  batch_id: "P2-B001",
  paper: "P2",
  attempt: "JAN-2027",
  applicable_from: "JAN-2027",
  applicable_to: null,
  blueprint_version: 1,
  prompt_version: "gen-v1",
  model: "gemini-test",
  created_at: "2026-12-13T00:00:00.000Z",
  cases: [
    {
      local_id: "P2-B001-C01",
      scenario: "A company scenario. ".repeat(20),
      questions: [1, 2, 3].map((n) =>
        q({ local_id: `P2-B001-C01-Q${n}`, stem: `Case question number ${n}?` }),
      ),
    },
  ],
  standalone: Array.from({ length: 24 }, (_, i) =>
    q({ local_id: sid(i + 1), stem: `Standalone question number ${i + 1}?` }),
  ),
  skipped: [],
});

const result = {
  batch_id: "P2-B001",
  prompt_version: "verify-v2",
  model: "v",
  blind_index: 0,
  blind_agrees: true,
  calc_ok: null,
  calc_value: null,
  dup_of: null,
  dup_score: 0,
  checks_passed: [],
  checks_failed: [],
};
const item = (status: "passed" | "held" | "dropped", replacement?: unknown) => ({
  status,
  regenerated: Boolean(replacement),
  result,
  verifier: null,
  reason: null,
  ...(replacement ? { replacement } : {}),
});
const check: CheckFile = {
  batch_id: "P2-B001",
  items: {
    "P2-B001-C01-Q1": item("passed"),
    "P2-B001-C01-Q2": item("passed"),
    "P2-B001-C01-Q3": item("dropped"),
    ...Object.fromEntries(
      batch.standalone.map((s, i) => [s.local_id, item(i === 23 ? "held" : "passed")]),
    ),
    [sid(1)]: item(
      "passed",
      q({ local_id: sid(1), stem: "The regenerated stem of question one?" }),
    ),
  },
};

const taxonomy: Taxonomy = {
  paper: "P2",
  edition: "July, 2024",
  topics: [
    { code: "P2.C01.1", name: "Unit one", level: "unit" },
    { code: "P2.C01", name: "Chapter one", level: "chapter" },
  ],
};

const mock: Mock = {
  paper: "P2",
  attempt: "JAN-2027",
  blueprint_version: 1,
  number: 1,
  title: "P2 Mock 1",
  items: Array.from({ length: 23 }, (_, i) => ({
    position: i + 1,
    question_id: sid(i + 1),
    case_id: null,
  })),
};

const load = (mocks: Mock[] = [mock]) =>
  buildLoad({ taxonomy, batches: [{ batch, check }], mocks });

describe("buildLoad", () => {
  it("loads only passed questions, in their final (regenerated) form", () => {
    const rows = load();
    const ids = rows.questions.map((r) => r.local_id);
    expect(ids).toContain("P2-B001-C01-Q1");
    expect(ids).not.toContain("P2-B001-C01-Q3");
    expect(ids).not.toContain(sid(24));
    expect(rows.questions.find((r) => r.local_id === sid(1))?.stem).toBe(
      "The regenerated stem of question one?",
    );
  });

  it("logs in gen_meta which blind checkers passed a question and which were skipped", () => {
    const withCheckers: CheckFile = {
      ...check,
      items: {
        ...check.items,
        [sid(2)]: {
          ...item("passed"),
          result: {
            ...result,
            checkers_passed: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
            checkers_skipped: ["gemini-3.6-flash"],
          },
        },
      },
    };
    const rows = buildLoad({ taxonomy, batches: [{ batch, check: withCheckers }], mocks: [mock] });
    const meta = (id: string) => rows.questions.find((r) => r.local_id === id)?.gen_meta;
    expect(meta(sid(2))).toMatchObject({
      checkers_passed: ["gemini-3.8-flash", "gemini-3.5-flash-lite"],
      checkers_skipped: ["gemini-3.6-flash"],
    });
    expect(meta(sid(3))).not.toHaveProperty("checkers_passed");
  });

  it("records in gen_meta who wrote the question: claude or gemini", () => {
    const meta = (b: Batch) =>
      buildLoad({ taxonomy, batches: [{ batch: b, check }], mocks: [mock] }).questions.find(
        (r) => r.local_id === sid(1),
      )?.gen_meta;
    expect(meta({ ...batch, model: "claude" })).toMatchObject({
      writer: "claude",
      model: "claude",
    });
    expect(meta(batch)).toMatchObject({ writer: "gemini", model: "gemini-test" });
  });

  it("never sends a status, so a reviewer's approval survives a reload", () => {
    for (const r of load().questions) expect(r).not.toHaveProperty("status");
  });

  it("links case questions to their case and keeps ids stable across runs", () => {
    const a = load();
    const b = load();
    expect(a).toEqual(b);
    const caseRow = a.cases.find((c) => c.local_id === "P2-B001-C01");
    expect(caseRow?.id).toBe(uuidFor("case:P2-B001-C01"));
    expect(a.questions.find((r) => r.local_id === "P2-B001-C01-Q1")?.case_id).toBe(caseRow?.id);
    expect(a.mock_items[0]).toEqual({
      mock_id: uuidFor("mock:P2:1"),
      position: 1,
      question_id: uuidFor(`question:${sid(1)}`),
    });
  });

  it("puts chapters before units so each unit's parent exists", () => {
    const rows = load();
    expect(rows.topics.map((t) => t.code)).toEqual(["P2.C01", "P2.C01.1"]);
    expect(rows.topics[1]).toMatchObject({ parent_code: "P2.C01", edition: "July, 2024" });
  });

  it("refuses a mock that uses a question which did not pass", () => {
    const bad = {
      ...mock,
      items: mock.items.map((it, i) => (i === 0 ? { ...it, question_id: sid(24) } : it)),
    };
    expect(() => load([bad])).toThrow(/P2 Mock 1.*P2-B001-Q024/);
  });

  it("refuses a question whose topic is not in the taxonomy", () => {
    const t = { ...taxonomy, topics: taxonomy.topics.filter((x) => x.level === "chapter") };
    expect(() => buildLoad({ taxonomy: t, batches: [{ batch, check }], mocks: [] })).toThrow(
      /P2.C01.1/,
    );
  });

  it("makes version-4 style UUIDs", () => {
    expect(uuidFor("x")).toMatch(
      /^[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/,
    );
  });
});

describe("buildDLoad (descriptive questions)", () => {
  const dbatch = DBatch.parse({
    batch_id: "P1-D001",
    paper: "P1",
    attempt: "JAN-2027",
    applicable_from: "JAN-2027",
    applicable_to: null,
    prompt_version: "dgen-v1",
    model: "claude",
    created_at: "2026-12-21T00:00:00.000Z",
    questions: [dq(), dq({ local_id: "P1-D001-Q002" }), dq({ local_id: "P1-D001-Q003" })],
  });
  const dtax = {
    paper: "P1",
    edition: "July, 2024",
    topics: [{ code: "P1.C02", name: "AS 16", level: "chapter" }],
  } as Taxonomy;
  const repaired = dq({ local_id: "P1-D001-Q001", concept: "repaired version" });
  const dcheckFile = {
    batch_id: "P1-D001",
    items: {
      "P1-D001-Q001": {
        status: "passed",
        reason: null,
        checks_passed: [],
        checks_failed: [],
        review: null,
        replacement: repaired,
      },
      "P1-D001-Q002": {
        status: "held",
        reason: "x",
        checks_passed: [],
        checks_failed: [],
        review: null,
      },
    },
  } as const;

  it("loads passed questions only, as their checked version, with stable ids and the writer", () => {
    const rows = buildDLoad({
      taxonomy: dtax,
      batches: [{ batch: dbatch, check: dcheckFile as never }],
    });
    expect(rows.map((r) => r.local_id)).toEqual(["P1-D001-Q001"]);
    expect(rows[0]).toMatchObject({
      id: uuidFor("dquestion:P1-D001-Q001"),
      paper: "P1",
      marks: 5,
      concept: "repaired version",
      section: null,
      gen_meta: { batch_id: "P1-D001", writer: "claude", model: "claude" },
    });
    expect(rows[0]!.parts).toHaveLength(2);
    expect(rows[0]).not.toHaveProperty("status");
  });
  it("refuses a topic outside the taxonomy", () => {
    expect(() =>
      buildDLoad({
        taxonomy: { ...dtax, topics: [] },
        batches: [{ batch: dbatch, check: dcheckFile as never }],
      }),
    ).toThrow(/P1.C02 is not in the P1 taxonomy/);
  });
});

describe("buildPart2Rows (a full-paper mock's Part II)", () => {
  const full: Mock = {
    ...mock,
    part2: [
      { question_no: 1, label: "(a)", local_id: "P2-D001-Q001" },
      { question_no: 1, label: "(b)", local_id: "P2-D001-Q002" },
    ],
  };
  it("gives each item its position, question and sub-part, under the mock's stable id", () => {
    expect(buildPart2Rows([full, mock], new Set(["P2-D001-Q001", "P2-D001-Q002"]))).toEqual([
      {
        mock_id: uuidFor("mock:P2:1"),
        position: 1,
        dquestion_id: uuidFor("dquestion:P2-D001-Q001"),
        question_no: 1,
        label: "(a)",
      },
      {
        mock_id: uuidFor("mock:P2:1"),
        position: 2,
        dquestion_id: uuidFor("dquestion:P2-D001-Q002"),
        question_no: 1,
        label: "(b)",
      },
    ]);
  });
  it("refuses an item that has not passed", () => {
    expect(() => buildPart2Rows([full], new Set(["P2-D001-Q001"]))).toThrow(
      /P2 Mock 1: descriptive question P2-D001-Q002 has not passed/,
    );
  });
});
