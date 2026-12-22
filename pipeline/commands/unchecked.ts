import { Batch, CheckFile, DBatch, type PaperCode } from "../../src/lib/schema/index.ts";
import { needsCheck } from "../lib/unchecked.ts";
import { exists, list, readJson } from "../store.ts";
import { itemsOf } from "./check.ts";
import type { Ctx } from "./context.ts";
import { DCheckFile } from "./dcheck.ts";
import { paperBatchIds } from "./gen.ts";

/** `pnpm unchecked --paper Px`: ids of the paper's MCQ and descriptive batches that still need `pnpm check`. */
export function unchecked(ctx: Ctx, paper: PaperCode): string[] {
  const mcq = paperBatchIds(ctx, paper).filter((id) =>
    needsCheck(
      itemsOf(readJson(ctx.paths.batch(id), Batch)).map(({ q }) => q.local_id),
      exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), CheckFile) : null,
      "mcq",
    ),
  );
  const desc = list(ctx.paths.dbatchesDir, new RegExp(`^${paper}-D\\d{3}\\.json$`))
    .map((f) => f.slice(0, -5))
    .filter((id) =>
      needsCheck(
        readJson(ctx.paths.dbatch(id), DBatch).questions.map((q) => q.local_id),
        exists(ctx.paths.check(id)) ? readJson(ctx.paths.check(id), DCheckFile) : null,
        "descriptive",
      ),
    );
  return [...mcq, ...desc].sort();
}
