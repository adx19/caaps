import path from "node:path";
import { createClient } from "@supabase/supabase-js";
import {
  Batch,
  Blueprint,
  DBatch,
  Mock,
  type PaperCode,
  Taxonomy,
} from "../../src/lib/schema/index.ts";
import { buildDLoad, buildLoad, buildPart2Rows } from "../lib/load.ts";
import { exists, list, readJson } from "../store.ts";
import { groupOf } from "../config.ts";
import { readCheck } from "./check.ts";
import type { Ctx } from "./context.ts";
import { DCheckFile } from "./dcheck.ts";
import { paperBatchIds } from "./gen.ts";

const PAPERS: Partial<Record<PaperCode, string>> = {
  P1: "Advanced Accounting",
  P2: "Corporate and Other Laws",
  P3: "Taxation",
};

/**
 * Loads a paper into Supabase. Safe to re-run daily: taxonomy and blueprint are upserted, but questions,
 * cases, named mocks and their items are insert-only, so a row students may already have answered is never changed.
 */
export async function load(ctx: Ctx, paper: PaperCode) {
  const { supabaseUrl, supabaseSecretKey } = ctx.env;
  if (!supabaseUrl || !supabaseSecretKey)
    throw new Error(
      "NEXT_PUBLIC_SUPABASE_URL and SUPABASE_SECRET_KEY must be set for load (see .env.example)",
    );
  const name = PAPERS[paper];
  if (!name) throw new Error(`${paper} is not in v1`);

  const taxonomy = readJson(ctx.paths.taxonomy(paper), Taxonomy);
  const blueprint = readJson(ctx.paths.blueprint(paper), Blueprint);
  const batches = paperBatchIds(ctx, paper)
    .filter((id) => exists(ctx.paths.check(id)))
    .map((id) => ({ batch: readJson(ctx.paths.batch(id), Batch), check: readCheck(ctx, id) }));
  const dir = ctx.paths.mocksDir(paper);
  const mocks = list(dir, /^mock-\d{2}\.json$/).map((f) => readJson(path.join(dir, f), Mock));
  const rows = buildLoad({ taxonomy, batches, mocks });
  const dquestions = buildDLoad({
    taxonomy,
    batches: list(ctx.paths.dbatchesDir, new RegExp(`^${paper}-D\\d{3}\\.json$`))
      .map((f) => f.replace(/\.json$/, ""))
      .filter((id) => exists(ctx.paths.check(id)))
      .map((id) => ({
        batch: readJson(ctx.paths.dbatch(id), DBatch),
        check: readJson(ctx.paths.check(id), DCheckFile),
      })),
  });

  const db = createClient(supabaseUrl, supabaseSecretKey, {
    auth: { persistSession: false, autoRefreshToken: false },
  });
  const step = async (
    label: string,
    run: () => PromiseLike<{ error: { message: string } | null }>,
  ) => {
    const { error } = await run();
    if (error) throw new Error(`load ${label}: ${error.message}`);
  };

  await step("paper", () =>
    db
      .from("papers")
      .upsert({ code: paper, name, group_no: groupOf(paper) }, { onConflict: "code" }),
  );
  await step("topics", () => db.from("topics").upsert(rows.topics, { onConflict: "code" }));
  const bp = await db
    .from("blueprints")
    .upsert(
      { paper, attempt: blueprint.attempt, version: blueprint.version, spec: blueprint },
      { onConflict: "paper,attempt,version" },
    )
    .select("id, version")
    .single();
  if (bp.error) throw new Error(`load blueprint: ${bp.error.message}`);
  if (rows.cases.length)
    await step("cases", () =>
      db.from("cases").upsert(rows.cases, { onConflict: "local_id", ignoreDuplicates: true }),
    );
  if (rows.questions.length)
    await step("questions", () =>
      db
        .from("questions")
        .upsert(rows.questions, { onConflict: "local_id", ignoreDuplicates: true }),
    );
  if (dquestions.length)
    await step("descriptive questions", () =>
      db.from("dquestions").upsert(dquestions, { onConflict: "local_id", ignoreDuplicates: true }),
    );
  for (const m of rows.mocks) {
    if (m.blueprint_version !== bp.data.version)
      throw new Error(
        `${m.title} uses blueprint version ${m.blueprint_version}, not ${bp.data.version}`,
      );
    await step(m.title, () =>
      db
        .from("mocks")
        .upsert(
          { id: m.id, paper, blueprint_id: bp.data.id, number: m.number, title: m.title },
          { onConflict: "paper,number", ignoreDuplicates: true },
        ),
    );
  }
  const part2 = buildPart2Rows(mocks, new Set(dquestions.map((d) => d.local_id)));
  if (part2.length)
    await step("Part II items", () =>
      db
        .from("mock_ditems")
        .upsert(part2, { onConflict: "mock_id,position", ignoreDuplicates: true }),
    );
  if (rows.mock_items.length)
    await step("mock items", () =>
      db
        .from("mock_items")
        .upsert(rows.mock_items, { onConflict: "mock_id,position", ignoreDuplicates: true }),
    );

  console.log(
    `${paper}: loaded ${rows.topics.length} topics, ${rows.cases.length} cases, ${rows.questions.length} passed questions, ${dquestions.length} passed descriptive questions, ${rows.mocks.length} named mocks (${new Set(part2.map((r) => r.mock_id)).size} with Part II)`,
  );
}
