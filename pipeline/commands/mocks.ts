import path from "node:path";
import {
  Batch,
  Blueprint,
  DBatch,
  DQuestion,
  Mock,
  type PaperCode,
} from "../../src/lib/schema/index.ts";
import { config } from "../config.ts";
import { attachPart2, type DItem } from "../lib/fullmock.ts";
import { assembleMocks, type PoolUnit } from "../lib/mocks.ts";
import { rng } from "../lib/rng.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import { finalQuestion, readCheck } from "./check.ts";
import type { Ctx } from "./context.ts";
import { DCheckFile } from "./dcheck.ts";
import { paperBatchIds } from "./gen.ts";

/** Passed questions not yet in a named mock; a case counts whole, and only if at least 3 of its questions passed. */
export function poolUnits(ctx: Ctx, paper: PaperCode) {
  const dir = ctx.paths.mocksDir(paper);
  const existing = list(dir, /^mock-\d{2}\.json$/).map((f) => readJson(path.join(dir, f), Mock));
  const taken = new Set(existing.flatMap((m) => m.items.map((i) => i.question_id)));
  const units: PoolUnit[] = [];
  const notes: string[] = [];
  for (const id of paperBatchIds(ctx, paper)) {
    const batch = readJson(ctx.paths.batch(id), Batch);
    const check = readCheck(ctx, id);
    const passed = (qid: string) => check?.items[qid]?.status === "passed" && !taken.has(qid);
    const toPool = (q: Batch["standalone"][number]) => {
      const f = finalQuestion(q, check);
      return {
        id: f.local_id,
        topic: f.topic_code.slice(0, 6),
        marks: f.marks,
        difficulty: f.difficulty,
        ...(f.section ? { section: f.section } : {}),
      };
    };
    for (const c of batch.cases) {
      const qs = c.questions.filter((q) => passed(q.local_id));
      if (qs.length >= 3) units.push({ id: c.local_id, is_case: true, questions: qs.map(toPool) });
      else if (qs.length)
        notes.push(`case ${c.local_id} left out: only ${qs.length} questions passed`);
    }
    for (const q of batch.standalone)
      if (passed(q.local_id))
        units.push({ id: q.local_id, is_case: false, questions: [toPool(q)] });
  }
  return { units, notes, existing };
}

/** Builds named mocks from the passed pool; a case is used whole. */
export function mocks(ctx: Ctx, paper: PaperCode, count: number) {
  const blueprint = readJson(ctx.paths.blueprint(paper), Blueprint);
  const dir = ctx.paths.mocksDir(paper);
  const { units, notes, existing } = poolUnits(ctx, paper);
  const pooled = units.reduce((s, u) => s + u.questions.length, 0);
  console.log(
    `${paper}: ${pooled} passed questions not yet in a named mock (${units.filter((u) => u.is_case).length} cases); ${existing.length} named mocks exist`,
  );
  const { mocks: built, gaps } = assembleMocks({ units, blueprint, count, rng: rng(Date.now()) });
  for (const [i, m] of built.entries()) {
    const number = existing.length + i + 1;
    const mock = Mock.parse({
      paper,
      attempt: config.attempt,
      blueprint_version: blueprint.version,
      number,
      title: `${paper} Mock ${number}`,
      items: m.items.map((it, p) => ({ position: p + 1, ...it })),
    });
    writeJson(path.join(dir, `mock-${String(number).padStart(2, "0")}.json`), mock);
    console.log(`Wrote ${mock.title} (topic tolerance +/-${m.tolerance})`);
  }
  for (const n of [...notes, ...gaps]) console.log(n);
  fullPaperMocks(ctx, paper);
}

/** Passed descriptive items of the paper (as checked), for Part II. */
function passedDItems(ctx: Ctx, paper: PaperCode): DItem[] {
  return list(ctx.paths.dbatchesDir, new RegExp(`^${paper}-D\\d{3}\\.json$`)).flatMap((f) => {
    const id = f.replace(/\.json$/, "");
    if (!exists(ctx.paths.check(id))) return [];
    const check = readJson(ctx.paths.check(id), DCheckFile);
    return readJson(ctx.paths.dbatch(id), DBatch).questions.flatMap((q0) => {
      const s = check.items[q0.local_id];
      if (s?.status !== "passed") return [];
      const q = s.replacement ? DQuestion.parse(s.replacement) : q0;
      return [
        {
          local_id: q.local_id,
          marks: q.marks,
          section: q.section ?? null,
          topic_code: q.topic_code,
        },
      ];
    });
  });
}

/** Gives named mocks a Part II (full paper) while the passed descriptive pool allows; no item in two mocks. */
function fullPaperMocks(ctx: Ctx, paper: PaperCode) {
  const dir = ctx.paths.mocksDir(paper);
  const files = list(dir, /^mock-\d{2}\.json$/);
  const all = files.map((f) => readJson(path.join(dir, f), Mock));
  const pool = passedDItems(ctx, paper);
  const { added, gap } = attachPart2({ paper, mocks: all, pool, seed: Date.now() });
  for (const [i, m] of all.entries()) {
    const part2 = added.get(m.number);
    if (!part2) continue;
    writeJson(path.join(dir, files[i]!), Mock.parse({ ...m, part2 }));
    console.log(`Added Part II to ${m.title}: full paper ready`);
  }
  const withPart2 = all.filter((m) => m.part2?.length || added.has(m.number)).length;
  console.log(
    `${paper}: ${withPart2} of ${all.length} named mocks have Part II; ${pool.length} passed descriptive items`,
  );
  if (gap && all.length) console.log(gap);
}
