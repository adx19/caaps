import { rmSync } from "node:fs";
import path from "node:path";
import * as z from "zod";
import {
  Blueprint,
  DBatch,
  type DQuestion,
  Taxonomy,
  type PaperCode,
} from "../../src/lib/schema/index.ts";
import { config, paperConfig } from "../config.ts";
import { callJson } from "../gemini.ts";
import { logConceptIssue } from "../lib/concept-issues.ts";
import { DSlot, planDSlots, toDQuestion } from "../lib/dplan.ts";
import { PART2_PATTERN } from "../lib/fullmock.ts";
import { rng } from "../lib/rng.ts";
import { DGenOut } from "../model-schemas.ts";
import { fill, loadPrompt } from "../prompts.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import { DCheckFile } from "./dcheck.ts";
import type { Ctx } from "./context.ts";
import { loadConcepts } from "./gen.ts";

const Plan = z.object({ batch_id: z.string(), paper: z.string(), slots: z.array(DSlot) });
type Plan = z.infer<typeof Plan>;
/** Descriptive questions per Gemini call. */
const PER_CALL = 4;

const chapterOf = (code: string) => code.split(".").slice(0, 2).join(".");
const dIds = (ctx: Ctx, paper: PaperCode) =>
  list(ctx.paths.dbatchesDir, new RegExp(`^${paper}-D\\d{3}\\.json$`)).map((f) => f.slice(0, -5));

/** Descriptive questions of the paper not dropped by the checks: chapter counts and concept ids used. */
function existing(ctx: Ctx, paper: PaperCode) {
  const counts = new Map<string, number>();
  const used = new Set<string>();
  for (const id of dIds(ctx, paper)) {
    const batch = readJson(ctx.paths.dbatch(id), DBatch);
    const check = exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), DCheckFile) : null;
    for (const q of batch.questions) {
      if (check?.items[q.local_id]?.status === "dropped") continue;
      counts.set(chapterOf(q.topic_code), (counts.get(chapterOf(q.topic_code)) ?? 0) + 1);
      used.add(q.concept.split(" ")[0]!);
    }
  }
  return { counts, used };
}

function planOrResume(ctx: Ctx, paper: PaperCode, count: number): Plan {
  const workRoot = path.dirname(ctx.paths.genWork("x"));
  const done = new Set(dIds(ctx, paper));
  const unfinished = list(workRoot, new RegExp(`^${paper}-D\\d{3}$`)).filter((id) => !done.has(id));
  if (unfinished[0]) {
    console.error(
      `resuming unfinished descriptive batch ${unfinished[0]} (its own plan; --count ignored)`,
    );
    return readJson(path.join(ctx.paths.genWork(unfinished[0]), "plan.json"), Plan);
  }
  const all = [...done, ...list(workRoot, new RegExp(`^${paper}-D\\d{3}$`))];
  const next = Math.max(0, ...all.map((id) => Number(id.split("-D")[1]))) + 1;
  const batch_id = `${paper}-D${String(next).padStart(3, "0")}`;
  const blueprint = readJson(ctx.paths.blueprint(paper), Blueprint);
  const { counts, used } = existing(ctx, paper);
  const sectioned = PART2_PATTERN[paper]?.some((q) => q.section) ?? false;
  const plan: Plan = {
    batch_id,
    paper,
    slots: planDSlots({
      taxonomy: readJson(ctx.paths.taxonomy(paper), Taxonomy),
      concepts: loadConcepts(ctx, paper),
      used,
      chapterCounts: counts,
      count,
      // Sub-part sizes of the paper's Part II questions (14 marks; or 15 and 10 by section).
      marksMenu: sectioned ? [4, 5, 6] : [4, 5, 6, 7],
      difficultyMix: blueprint.difficulty_mix,
      calcShare: blueprint.calc_share,
      ...(paperConfig(paper).thresholdSources
        ? { thresholdSources: paperConfig(paper).thresholdSources }
        : {}),
      r: rng(Date.now()),
    }),
  };
  writeJson(path.join(ctx.paths.genWork(batch_id), "plan.json"), plan);
  console.error(`new descriptive batch ${batch_id}: ${plan.slots.length} slots`);
  return plan;
}

const taskText = (slots: readonly DSlot[]) => {
  const byMarks = new Map<number, number>();
  for (const s of slots) byMarks.set(s.marks, (byMarks.get(s.marks) ?? 0) + 1);
  return `${slots.length} descriptive questions: ${[...byMarks]
    .sort((a, b) => b[0] - a[0])
    .map(([m, n]) => `${n} of ${m} marks`)
    .join(", ")}`;
};

export function dgenPrompt(paper: PaperCode, slots: readonly DSlot[]) {
  const p = paperConfig(paper);
  return fill(loadPrompt("dgen").text, {
    paper_name: p.name,
    paper,
    section_or_none: [...new Set(slots.map((s) => s.section ?? "none"))].join(", "),
    attempt: config.attempt,
    applicability_block: p.applicability,
    task: taskText(slots),
    slots: JSON.stringify(
      slots.map((s, i) => ({
        slot_index: i,
        topic_code: s.topic_code,
        concept: s.concept,
        figures: s.figures,
        common_mistakes: s.common_mistakes,
        marks: s.marks,
        difficulty: s.difficulty,
        kind: s.kind,
        examinable_detail: s.examinable_detail,
        limits_current: s.limits_current,
      })),
      null,
      1,
    ),
  });
}

/**
 * `pnpm dgen --paper Px --count N`: a batch of N descriptive questions written by Gemini (config.models.generate,
 * prompt dgen) in the descriptive batch format, PER_CALL a call. Each call's reply is saved, so a quota stop resumes
 * on the next run. Check it with `pnpm check --batch Px-Dnnn` (reviewed by a different model).
 */
export async function dgen(ctx: Ctx, paper: PaperCode, count: number) {
  const plan = planOrResume(ctx, paper, count);
  const questions: DQuestion[] = [];
  let qn = 0;
  for (let at = 0, call = 1; at < plan.slots.length; at += PER_CALL, call++) {
    const slots = plan.slots.slice(at, at + PER_CALL);
    const file = path.join(ctx.paths.genWork(plan.batch_id), `call-${call}.json`);
    let reply: DGenOut;
    if (exists(file)) reply = readJson(file, DGenOut);
    else {
      console.log(`dgen call ${call}: ${taskText(slots)}`);
      reply = await callJson(ctx.transport(), DGenOut, {
        model: config.models.generate,
        prompt: dgenPrompt(paper, slots),
        docs: [],
      });
      writeJson(file, reply);
    }
    for (const s of reply.skipped) {
      const slot = slots[s.slot_index];
      console.log(`  skipped slot ${s.slot_index}: ${s.reason}`);
      if (slot && !s.reason.startsWith("threshold"))
        logConceptIssue(ctx.paths.conceptIssues, {
          paper,
          question: `${plan.batch_id} slot ${slot.slot_index}`,
          concept: `${slot.concept_id} ${slot.concept}`,
          by: "G1 refused", // the writer, here writing descriptive questions
          note: s.reason,
        });
    }
    for (const o of reply.questions) {
      const slot = slots[o.slot_index];
      if (!slot) continue;
      const q = toDQuestion(o, slot, `${plan.batch_id}-Q${String(++qn).padStart(3, "0")}`);
      if (q.success) questions.push(q.data);
      else
        console.log(
          `  slot ${o.slot_index} left out: ${q.error.issues
            .slice(0, 3)
            .map((i) => `${i.path.join(".")}: ${i.message}`)
            .join("; ")}`,
        );
    }
  }
  if (!questions.length) {
    // Nothing usable: forget this plan so the next run plans afresh instead of resuming the same replies.
    rmSync(ctx.paths.genWork(plan.batch_id), { recursive: true, force: true });
    console.log(`${plan.batch_id}: no question passed the format checks; nothing written`);
    return;
  }
  const batch: DBatch = {
    batch_id: plan.batch_id,
    paper,
    attempt: config.attempt,
    applicable_from: paperConfig(paper).applicable.from,
    applicable_to: paperConfig(paper).applicable.to,
    prompt_version: loadPrompt("dgen").version,
    model: config.models.generate,
    created_at: new Date().toISOString(),
    questions,
  };
  writeJson(ctx.paths.dbatch(plan.batch_id), DBatch.parse(batch));
  console.log(
    `${plan.batch_id}: ${questions.length} descriptive questions written; check them with pnpm check`,
  );
}
