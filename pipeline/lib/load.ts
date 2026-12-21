import { createHash } from "node:crypto";
import { writerOf } from "../models.ts";
import type { DCheckFile } from "../commands/dcheck.ts";
import {
  type Batch,
  type CheckFile,
  type DBatch,
  DQuestion,
  type Mock,
  Question,
  type Taxonomy,
} from "../../src/lib/schema/index.ts";

/** A stable UUID (version-4 layout) from a name, so reloading the same content updates rows instead of adding new ones. */
export function uuidFor(name: string): string {
  const h = createHash("sha256").update(name).digest("hex").slice(0, 32).split("");
  h[12] = "4";
  h[16] = "89ab"[Number.parseInt(h[16]!, 16) % 4]!;
  const s = h.join("");
  return `${s.slice(0, 8)}-${s.slice(8, 12)}-${s.slice(12, 16)}-${s.slice(16, 20)}-${s.slice(20)}`;
}

export interface LoadInput {
  taxonomy: Taxonomy;
  batches: { batch: Batch; check: CheckFile | null }[];
  mocks: Mock[];
}

const final = (q: Question, check: CheckFile | null): Question => {
  const r = check?.items[q.local_id]?.replacement;
  return r ? Question.parse(r) : q;
};

/** Rows for Supabase from the pipeline's files: passed questions only, never a status (the database keeps reviews). */
export function buildLoad({ taxonomy, batches, mocks }: LoadInput) {
  const paper = taxonomy.paper;
  const topicCodes = new Set(taxonomy.topics.map((t) => t.code));
  const topics = [...taxonomy.topics]
    .sort((a, b) =>
      a.level === b.level ? a.code.localeCompare(b.code) : a.level === "chapter" ? -1 : 1,
    )
    .map((t) => ({
      code: t.code,
      paper,
      parent_code: t.level === "unit" ? t.code.split(".").slice(0, 2).join(".") : null,
      title: t.name,
      section: t.section ?? null,
      edition: taxonomy.edition,
    }));

  const cases: {
    id: string;
    local_id: string;
    paper: string;
    section: string | null;
    scenario: string;
  }[] = [];
  const questions: Record<string, unknown>[] = [];
  const loaded = new Map<string, string>();

  for (const { batch, check } of batches) {
    const passed = (q: Question) => check?.items[q.local_id]?.status === "passed";
    const row = (q0: Question, caseId: string | null) => {
      const q = final(q0, check);
      if (!topicCodes.has(q.topic_code))
        throw new Error(`${q.local_id}: topic ${q.topic_code} is not in the ${paper} taxonomy`);
      const id = uuidFor(`question:${q.local_id}`);
      loaded.set(q.local_id, id);
      questions.push({
        id,
        local_id: q.local_id,
        paper,
        case_id: caseId,
        topic_code: q.topic_code,
        concept: q.concept,
        stem: q.stem,
        options: q.options,
        correct_index: q.correct_index,
        explanation: q.explanation,
        marks: q.marks,
        difficulty: q.difficulty,
        kind: q.kind,
        section: q.section ?? null,
        applicable_from: batch.applicable_from,
        applicable_to: batch.applicable_to,
        gen_meta: {
          batch_id: batch.batch_id,
          writer: writerOf(batch),
          model: batch.model,
          prompt_version: batch.prompt_version,
          regenerated: check?.items[q.local_id]?.regenerated ?? false,
          ...(check?.items[q.local_id]?.result.checkers_passed
            ? {
                checkers_passed: check.items[q.local_id]!.result.checkers_passed,
                checkers_skipped: check.items[q.local_id]!.result.checkers_skipped ?? [],
              }
            : {}),
          ...(q.calc ? { calc: q.calc } : {}),
        },
      });
    };
    for (const c of batch.cases) {
      const qs = c.questions.filter(passed);
      if (!qs.length) continue;
      const id = uuidFor(`case:${c.local_id}`);
      cases.push({
        id,
        local_id: c.local_id,
        paper,
        section: c.section ?? null,
        scenario: c.scenario,
      });
      for (const q of qs) row(q, id);
    }
    for (const q of batch.standalone.filter(passed)) row(q, null);
  }

  const mockRows = mocks.map((m) => ({
    id: uuidFor(`mock:${m.paper}:${m.number}`),
    paper: m.paper,
    attempt: m.attempt,
    blueprint_version: m.blueprint_version,
    number: m.number,
    title: m.title,
  }));
  const mock_items = mocks.flatMap((m) =>
    m.items.map((it) => {
      const qid = loaded.get(it.question_id);
      if (!qid) throw new Error(`${m.title}: question ${it.question_id} has not passed`);
      return {
        mock_id: uuidFor(`mock:${m.paper}:${m.number}`),
        position: it.position,
        question_id: qid,
      };
    }),
  );

  return { topics, cases, questions, mocks: mockRows, mock_items };
}

/** Rows for the descriptive questions table: passed questions only, as checked (calc answers repaired), never a status. */
export function buildDLoad({
  taxonomy,
  batches,
}: {
  taxonomy: Taxonomy;
  batches: { batch: DBatch; check: DCheckFile | null }[];
}) {
  const topicCodes = new Set(taxonomy.topics.map((t) => t.code));
  return batches.flatMap(({ batch, check }) =>
    batch.questions.flatMap((q0) => {
      const s = check?.items[q0.local_id];
      if (s?.status !== "passed") return [];
      const q = s.replacement ? DQuestion.parse(s.replacement) : q0;
      if (!topicCodes.has(q.topic_code))
        throw new Error(
          `${q.local_id}: topic ${q.topic_code} is not in the ${taxonomy.paper} taxonomy`,
        );
      return [
        {
          id: uuidFor(`dquestion:${q.local_id}`),
          local_id: q.local_id,
          paper: batch.paper,
          topic_code: q.topic_code,
          concept: q.concept,
          section: q.section ?? null,
          marks: q.marks,
          difficulty: q.difficulty,
          stem: q.stem,
          parts: q.parts,
          applicable_from: batch.applicable_from,
          applicable_to: batch.applicable_to,
          gen_meta: {
            batch_id: batch.batch_id,
            writer: writerOf(batch),
            model: batch.model,
            prompt_version: batch.prompt_version,
            ...(s.review ? { review: s.review } : {}),
          },
        },
      ];
    }),
  );
}

/** mock_ditems rows: each named mock's Part II items in order; every item must be a passed descriptive question. */
export function buildPart2Rows(mocks: readonly Mock[], passed: ReadonlySet<string>) {
  return mocks.flatMap((m) =>
    (m.part2 ?? []).map((x, i) => {
      if (!passed.has(x.local_id))
        throw new Error(`${m.title}: descriptive question ${x.local_id} has not passed`);
      return {
        mock_id: uuidFor(`mock:${m.paper}:${m.number}`),
        position: i + 1,
        dquestion_id: uuidFor(`dquestion:${x.local_id}`),
        question_no: x.question_no,
        label: x.label,
      };
    }),
  );
}
