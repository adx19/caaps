import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import * as z from "zod";
import { Batch, CheckFile, Taxonomy, type PaperCode } from "../../src/lib/schema/index.ts";
import { dueForRecheck, recheckVerdict } from "../lib/recheck.ts";
import { checkersFor, writerOf } from "../models.ts";
import { exists, list, readJson, writeJson } from "../store.ts";
import {
  chapterOutline,
  finalQuestion,
  itemsOf,
  readCheck,
  verifyMany,
  type Item,
} from "./check.ts";
import type { Ctx } from "./context.ts";
import { paperBatchIds } from "./gen.ts";

/** Only the question ids of a named mock file. */
const MockIds = z.object({ items: z.array(z.object({ question_id: z.string() })) });

/**
 * `pnpm recheck --paper Px`: passed questions that only the main checker saw are checked again, blind, by the
 * extra checkers while their daily quota lasts, questions in named mocks first. A question that now fails is
 * reported (reason recheck_failed), which hides it from new attempts and pauses its named mocks exactly as a
 * student report does, until `pnpm review` approves or retires it.
 */
export async function recheck(ctx: Ctx, paper: PaperCode) {
  const taxonomy = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const mocksDir = ctx.paths.mocksDir(paper);
  const inMock = new Set(
    exists(mocksDir)
      ? list(mocksDir, /^mock-\d+\.json$/).flatMap((f) =>
          readJson(path.join(mocksDir, f), MockIds).items.map((i) => i.question_id),
        )
      : [],
  );

  const checks = new Map<string, CheckFile>();
  const byId = new Map<string, { batchId: string; item: Item; main: string; extra: string[] }>();
  const entries: Parameters<typeof dueForRecheck>[0][number][] = [];
  for (const batchId of paperBatchIds(ctx, paper)) {
    const check = readCheck(ctx, batchId);
    if (!check) continue;
    checks.set(batchId, check);
    const batch = readJson(ctx.paths.batch(batchId), Batch);
    const { main, extra } = checkersFor(writerOf(batch));
    for (const it of itemsOf(batch)) {
      const s = check.items[it.q.local_id];
      if (!s) continue;
      const q = finalQuestion(it.q, check);
      byId.set(q.local_id, {
        batchId,
        item: { q, scenario: it.scenario, outline: chapterOutline(taxonomy, q.topic_code) },
        main,
        extra,
      });
      entries.push({
        id: q.local_id,
        status: s.status,
        checkersPassed: s.result.checkers_passed,
        recheckModels: s.recheck?.checks.map((c) => c.model) ?? [],
      });
    }
  }

  const models = [...new Set([...byId.values()].flatMap((b) => b.extra))];
  const mains = [...new Set([...byId.values()].map((b) => b.main))];
  const due = mains.flatMap((m) =>
    dueForRecheck(
      entries.filter((e) => byId.get(e.id)!.main === m),
      inMock,
      m,
      models,
    ),
  );
  console.log(`${paper}: ${due.length} questions due for a re-check`);

  let done = 0;
  for (const model of models) {
    const open = due.filter(
      (d) => d.models.includes(model) && byId.get(d.id)!.extra.includes(model),
    );
    if (!open.length) continue;
    const verdicts = await verifyMany(
      ctx.transport(),
      paper,
      open.map((d) => byId.get(d.id)!.item),
      model,
      true,
    );
    open.forEach((d, k) => {
      const v = verdicts[k];
      if (!v) return;
      const { batchId } = byId.get(d.id)!;
      const s = checks.get(batchId)!.items[d.id]!;
      s.recheck ??= { checks: [], failed: false, reason: null, reported: false };
      s.recheck.checks.push({ model, v });
      done++;
    });
    for (const [batchId, check] of checks) writeJson(ctx.paths.check(batchId), check);
  }

  const failed: { id: string; reason: string }[] = [];
  // every re-checked question, so a failure not reported on an earlier run (no keys, or an error) is reported now
  for (const [id, { batchId, item }] of byId) {
    const s = checks.get(batchId)!.items[id]!;
    if (!s.recheck) continue;
    const r = recheckVerdict(item.q.correct_index, s.recheck.checks);
    s.recheck.failed = r.failed;
    s.recheck.reason = r.reason;
    if (r.failed && !s.recheck.reported) failed.push({ id, reason: r.reason! });
  }
  for (const [batchId, check] of checks) writeJson(ctx.paths.check(batchId), check);

  if (failed.length) await report(ctx, failed, checks, byId);
  console.log(
    `${paper}: ${done} re-check verdicts saved; ${failed.length} failed and reported` +
      failed.map((f) => `\n  ${f.id} ${f.reason.slice(0, 200)}`).join(""),
  );
}

/** Files a recheck_failed report for each failed question that is loaded; marks it reported in its check file. */
async function report(
  ctx: Ctx,
  failed: { id: string; reason: string }[],
  checks: Map<string, CheckFile>,
  byId: Map<string, { batchId: string }>,
) {
  const { supabaseUrl, supabaseSecretKey } = ctx.env;
  if (!supabaseUrl || !supabaseSecretKey) {
    console.log(
      "  NEXT_PUBLIC_SUPABASE_URL or SUPABASE_SECRET_KEY not set: failed questions not reported yet",
    );
    return;
  }
  const db = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const { data, error } = await db
    .from("questions")
    .select("id, local_id")
    .in(
      "local_id",
      failed.map((f) => f.id),
    );
  if (error) throw new Error(`recheck: ${error.message}`);
  const ids = new Map(data.map((r) => [r.local_id as string, r.id as string]));
  for (const f of failed) {
    const qid = ids.get(f.id);
    if (!qid) continue;
    const ins = await db.from("question_reports").insert({
      question_id: qid,
      user_id: null,
      reason: "recheck_failed",
      note: f.reason.slice(0, 500),
    });
    if (ins.error) throw new Error(`recheck report ${f.id}: ${ins.error.message}`);
    const { batchId } = byId.get(f.id)!;
    checks.get(batchId)!.items[f.id]!.recheck!.reported = true;
    writeJson(ctx.paths.check(batchId), checks.get(batchId)!);
  }
}
