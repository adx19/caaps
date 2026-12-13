import { createClient } from "@supabase/supabase-js";
import { localStack } from "./local-stack.ts";

/** Fixed ids so the seed can be re-run. Paper P5 is used only by browser tests on the local stack. */
export const PAPER = "P5";
export const MOCK_ID = "e2e00000-0000-4000-8000-000000000100";
const CASE_ID = "e2e00000-0000-4000-8000-000000000200";
const qid = (n: number) => `e2e00000-0000-4000-8000-${String(n).padStart(12, "0")}`;
/** Positions 21 to 23 share one case. */
export const CASE_POSITIONS = [21, 22, 23];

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
      { paper: PAPER, attempt: "JAN-2027", version: 1, spec: { minutes: 54 } },
      { onConflict: "paper,attempt,version" },
    )
    .select("id")
    .single();
  if (error) throw new Error(error.message);
  await ok(
    db.from("cases").upsert({
      id: CASE_ID,
      local_id: "P5-E2E-C1",
      paper: PAPER,
      scenario: "Test case scenario.",
    }),
  );
  await ok(
    db.from("questions").upsert(
      Array.from({ length: 23 }, (_, i) => {
        const n = i + 1;
        return {
          id: qid(n),
          local_id: `P5-E2E-Q${n}`,
          paper: PAPER,
          case_id: CASE_POSITIONS.includes(n) ? CASE_ID : null,
          topic_code: `${PAPER}.C01`,
          concept: "test",
          stem: `Test question ${n}?`,
          options: ["Option one", "Option two", "Option three", "Option four"],
          correct_index: i % 4,
          explanation: "Test explanation.",
          marks: n <= 16 ? 1 : 2,
          difficulty: "medium",
          kind: "concept",
          applicable_from: "JAN-2027",
        };
      }),
    ),
  );
  await ok(
    db.from("mocks").upsert({
      id: MOCK_ID,
      paper: PAPER,
      blueprint_id: bp.id,
      number: 1,
      title: "P5 Mock 1",
    }),
  );
  await ok(
    db.from("mock_items").upsert(
      Array.from({ length: 23 }, (_, i) => ({
        mock_id: MOCK_ID,
        position: i + 1,
        question_id: qid(i + 1),
      })),
    ),
  );
}
