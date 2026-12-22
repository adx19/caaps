import { createClient } from "@supabase/supabase-js";
import { localStack } from "./local-stack.ts";

/** Fixed ids so the seed can be re-run. Paper X5 is used only by browser tests on the local stack. */
export const PAPER = "X5";
export const MOCK_ID = "e2e00000-0000-4000-8000-000000000100";
/** Mock 2 has its own 23 questions; only the reporting test uses it, so its pause cannot touch other tests. */
export const MOCK2_ID = "e2e00000-0000-4000-8000-000000000101";
const CASE_ID = "e2e00000-0000-4000-8000-000000000200";
const qid = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/**
 * A blueprint "Take mock" can build a student's own mock from once Mocks 1 and 2 are taken: one chapter, all
 * medium, one case. Its paper field only has to pass the schema; the server uses the page's paper.
 */
const SPEC = {
  paper: "P1",
  attempt: "JAN-2027",
  version: 1,
  total_questions: 23,
  total_marks: 30,
  minutes: 23,
  marks_mix: { one: 16, two: 7 },
  cases: { min: 1, max: 1 },
  case_size: { min: 3, max: 3 },
  topic_weights: [{ topic_code: "X5.C01", weight: 1 }],
  difficulty_mix: { easy: 0, medium: 1, hard: 0 },
  calc_share: 0,
};
/** Positions 21 to 23 of mock 1 share one case. */
export const CASE_POSITIONS = [21, 22, 23];
/** Paper X4 is practice only: no mocks, so a report filed in a practice test never pauses a X5 mock. */
export const PRACTICE_PAPER = "X4";
const PRACTICE_CASE_ID = "e2e00000-0000-4000-8000-000000000201";
/** The working stored with a calculation question (gen_meta.calc): 1,000 x 15 = 15,000. */
const CALC = {
  calc: {
    inputs: { fee: 1000, directors: 15 },
    steps: [{ name: "total_fee", expr: "fee * directors" }],
    answer: "total_fee",
    unit: "INR",
    tolerance: 0.5,
  },
};
/** Descriptive questions: 1-2 are mock 1's Part II (X5), 3-4 are X4 answer writing practice. */
const dqid = (n: number) => `e2e00000-0000-4000-8000-0000000004${String(n).padStart(2, "0")}`;
/** Each descriptive question: 5 marks; (a) 3 marks in two points (2 + 1), (b) 2 marks in one point. */
const D_PARTS = [
  {
    label: "(a)",
    marks: 3,
    stem: "State the rule.",
    answer: [
      { text: "The ==asset is recognised== at cost.", marks: 2, key: "Recognition at cost" },
      {
        text: "Cost includes ==directly attributable costs==.",
        marks: 1,
        key: "Attributable costs",
      },
    ],
  },
  {
    label: "(b)",
    marks: 2,
    stem: "Work out the cost.",
    answer: [{ text: "Cost is ==₹ 15,000==.", marks: 2, key: "Correct cost", calc: CALC.calc }],
  },
];
const pqid = (n: number) => `e2e00000-0000-4000-8000-0000000003${String(n).padStart(2, "0")}`;

export default async function globalSetup() {
  const stack = localStack();
  const db = createClient(stack.url, stack.secretKey, { auth: { persistSession: false } });
  const ok = async (p: PromiseLike<{ error: { message: string } | null }>) => {
    const { error } = await p;
    if (error) throw new Error(error.message);
  };

  await ok(db.from("papers").upsert({ code: PAPER, name: "Browser test paper", group_no: 2 }));
  await ok(
    db.from("topics").upsert({
      code: `${PAPER}.C01`,
      paper: PAPER,
      title: "Test topic",
      edition: "July, 2024",
    }),
  );
  const { data: bp, error } = await db
    .from("blueprints")
    .upsert(
      { paper: PAPER, attempt: "JAN-2027", version: 1, spec: SPEC },
      { onConflict: "paper,attempt,version" },
    )
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await ok(
    db.from("cases").upsert({
      id: CASE_ID,
      local_id: "X5-E2E-C1",
      paper: PAPER,
      scenario: "Test case scenario.",
    }),
  );
  // Questions 1-23 form mock 1 and 24-46 form mock 2, the same shape: position p has key (p-1) % 4.
  await ok(
    db.from("questions").upsert(
      Array.from({ length: 46 }, (_, i) => {
        const n = i + 1;
        const p = ((n - 1) % 23) + 1;
        return {
          id: qid(n),
          local_id: `X5-E2E-Q${n}`,
          paper: PAPER,
          case_id: n <= 23 && CASE_POSITIONS.includes(p) ? CASE_ID : null,
          topic_code: `${PAPER}.C01`,
          concept: "test",
          stem: `Test question ${n}?`,
          options: ["Option one", "Option two", "Option three", "Option four"],
          correct_index: (p - 1) % 4,
          explanation: `Test explanation ${n}.`,
          marks: p <= 16 ? 1 : 2,
          difficulty: "medium",
          // Question 1 is a calculation question with its working.
          kind: n === 1 ? "calculation" : "concept",
          gen_meta: n === 1 ? CALC : {},
          applicable_from: "JAN-2027",
        };
      }),
    ),
  );
  await ok(
    db.from("mocks").upsert([
      { id: MOCK_ID, paper: PAPER, blueprint_id: bp.id, number: 1, title: "X5 Mock 1" },
      { id: MOCK2_ID, paper: PAPER, blueprint_id: bp.id, number: 2, title: "X5 Mock 2" },
    ]),
  );
  await ok(
    db.from("mock_items").upsert(
      [MOCK_ID, MOCK2_ID].flatMap((mock_id, m) =>
        Array.from({ length: 23 }, (_, i) => ({
          mock_id,
          position: i + 1,
          question_id: qid(m * 23 + i + 1),
        })),
      ),
    ),
  );

  // Practice paper: 18 questions; 1-3 share a case. Question n has key (n-1) % 4.
  await ok(
    db.from("papers").upsert({ code: PRACTICE_PAPER, name: "Practice test paper", group_no: 2 }),
  );
  await ok(
    db.from("topics").upsert({
      code: `${PRACTICE_PAPER}.C01`,
      paper: PRACTICE_PAPER,
      title: "Practice topic",
      edition: "July, 2024",
    }),
  );
  await ok(
    db.from("cases").upsert({
      id: PRACTICE_CASE_ID,
      local_id: "X4-E2E-C1",
      paper: PRACTICE_PAPER,
      scenario: "Practice case scenario.",
    }),
  );
  await ok(
    db.from("questions").upsert(
      Array.from({ length: 18 }, (_, i) => ({
        id: pqid(i + 1),
        local_id: `X4-E2E-Q${i + 1}`,
        paper: PRACTICE_PAPER,
        case_id: i < 3 ? PRACTICE_CASE_ID : null,
        topic_code: `${PRACTICE_PAPER}.C01`,
        concept: "test",
        stem: `Practice question ${i + 1}?`,
        options: ["Option one", "Option two", "Option three", "Option four"],
        correct_index: i % 4,
        explanation: `Practice explanation ${i + 1}.`,
        marks: 1,
        difficulty: "easy",
        // Every practice question is a calculation question with its working.
        kind: "calculation",
        gen_meta: CALC,
        applicable_from: "JAN-2027",
      })),
    ),
  );

  await ok(
    db.from("dquestions").upsert(
      [1, 2, 3, 4].map((n) => ({
        id: dqid(n),
        local_id: `X-E2E-D${n}`,
        paper: n <= 2 ? PAPER : PRACTICE_PAPER,
        topic_code: n <= 2 ? `${PAPER}.C01` : `${PRACTICE_PAPER}.C01`,
        concept: "test",
        marks: 5,
        difficulty: "medium",
        stem: `Descriptive question ${n}.\n| Item | Amount |\n| Fee | 1,000 |`,
        parts: D_PARTS,
        applicable_from: "JAN-2027",
      })),
    ),
  );
  await ok(
    db.from("mock_ditems").upsert([
      // Part II question 1, in two sub-parts.
      { mock_id: MOCK_ID, position: 1, dquestion_id: dqid(1), question_no: 1, label: "(a)" },
      { mock_id: MOCK_ID, position: 2, dquestion_id: dqid(2), question_no: 1, label: "(b)" },
    ]),
  );
}
