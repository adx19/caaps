import { parseArgs } from "node:util";
import { config } from "./config.ts";
import { PaperCode } from "../src/lib/schema/index.ts";
import { backup } from "./commands/backup.ts";
import { check, approve, retire } from "./commands/check.ts";
import { dapprove, dcheck } from "./commands/dcheck.ts";
import { dgen } from "./commands/dgen.ts";
import { recheck } from "./commands/recheck.ts";
import { unchecked } from "./commands/unchecked.ts";
import { makeContext, quota } from "./commands/context.ts";
import { gen, slots } from "./commands/gen.ts";
import { grow } from "./commands/grow.ts";
import { load } from "./commands/load.ts";
import { mocks } from "./commands/mocks.ts";
import { reports, review } from "./commands/review.ts";
import { blueprint, concepts, tag, taxonomy } from "./commands/read.ts";
import { QuotaStop } from "./gemini.ts";

const USAGE = `Usage (pnpm <command> ...):
  taxonomy  --paper P1..P6 [--force]
  tag       --paper P1..P6 [--force]
  blueprint --paper P1..P6
  concepts  --paper P1..P6 [--force]
  gen       --paper P1..P6 --count <standalone questions> [--cases <case sets, default 1>]
  slots     --paper P1..P6 --count <standalone questions> [--cases <case sets, default 1>]
            (prints the next batch's planned slots as JSON, for a batch written in the batch format with model "claude")
  dgen      --paper P1..P6 --count <descriptive questions> (written by Gemini, prompt dgen)
  check     --batch P2-B001 (MCQs) or P1-D001 (descriptive) [--reserve-writer: keep the writer's model for growth]
  recheck   --paper P1..P6 (passed questions only flash-lite saw, re-checked blind by 3.6/3.8-flash while quota lasts;
            a failure is reported and hidden like a student report)
  unchecked --paper P1..P6 (batch ids that still need check: a question with no record, or a kept MCQ with no
            explanation verdict yet)
  approve   --batch P2-B001 --ids P2-B001-Q003,P2-B001-Q007
retire    --batch P2-B001 --ids P2-B001-Q006 --reason "out of Inter scope"
  mocks     --paper P1..P6 --count <named mocks>
load      --paper P1..P6
  quota     (today's Gemini requests per model and what is left)
  reports   (open student reports and the mocks they pause)
  review    --id P2-B001-Q003 --approve|--retire
  grow      [--plan] (one Gemini batch per paper whose most active student has few unseen questions left; --plan only prints them)
  backup    [--dir <clone of the private backup repo, default ../caaps-private>] (needs Docker running)`;

const { positionals, values } = parseArgs({
  allowPositionals: true,
  options: {
    paper: { type: "string" },
    batch: { type: "string" },
    ids: { type: "string" },
    reason: { type: "string" },
    count: { type: "string" },
    cases: { type: "string", default: "1" },
    force: { type: "boolean", default: false },
    id: { type: "string" },
    approve: { type: "boolean", default: false },
    retire: { type: "boolean", default: false },
    "reserve-writer": { type: "boolean", default: false },
    plan: { type: "boolean", default: false },
    dir: { type: "string", default: "../caaps-private" },
  },
});

const need = (v: string | undefined, name: string) => {
  if (!v) throw new Error(`--${name} is required\n${USAGE}`);
  return v;
};
const paper = () => {
  const p = PaperCode.safeParse(need(values.paper, "paper"));
  if (!p.success) throw new Error("--paper must be one of P1..P6");
  return p.data;
};
const int = (v: string | undefined, name: string) => {
  const n = Number(need(v, name));
  if (!Number.isInteger(n) || n < 0) throw new Error(`--${name} must be a whole number`);
  return n;
};
const idList = () =>
  need(values.ids, "ids")
    .split(",")
    .map((s) => s.trim())
    .filter(Boolean);
const batchId = () => {
  const b = need(values.batch, "batch");
  if (!/^P[1-6]-[BD]\d{3}$/.test(b)) throw new Error("--batch looks like P2-B001 or P1-D001");
  return b;
};

try {
  const ctx = makeContext();
  switch (positionals[0]) {
    case "taxonomy":
      await taxonomy(ctx, paper(), values.force);
      break;
    case "tag":
      await tag(ctx, paper(), values.force);
      break;
    case "blueprint":
      blueprint(ctx, paper());
      break;
    case "concepts":
      await concepts(ctx, paper(), values.force);
      break;
    case "gen":
      await gen(ctx, paper(), int(values.count, "count"), int(values.cases, "cases"));
      break;
    case "dgen":
      await dgen(ctx, paper(), int(values.count, "count"));
      break;
    case "slots":
      console.log(
        JSON.stringify(
          slots(ctx, paper(), int(values.count, "count"), int(values.cases, "cases")),
          null,
          1,
        ),
      );
      break;
    case "check":
      if (batchId().includes("-D")) await dcheck(ctx, batchId());
      else await check(ctx, batchId(), values["reserve-writer"] ? [config.models.generate] : []);
      break;
    case "recheck":
      await recheck(ctx, paper());
      break;
    case "unchecked":
      for (const id of unchecked(ctx, paper())) console.log(id);
      break;
    case "approve":
      if (batchId().includes("-D")) dapprove(ctx, batchId(), idList());
      else approve(ctx, batchId(), idList());
      break;
    case "retire":
      retire(ctx, batchId(), idList(), need(values.reason, "reason"));
      break;
    case "quota":
      quota(ctx);
      break;
    case "mocks":
      mocks(ctx, paper(), int(values.count, "count"));
      break;
    case "load":
      await load(ctx, paper());
      break;
    case "reports":
      await reports(ctx);
      break;
    case "review":
      if (values.approve === values.retire)
        throw new Error(`give one of --approve or --retire\n${USAGE}`);
      await review(ctx, need(values.id, "id"), values.approve ? "approved" : "retired");
      break;
    case "grow":
      await grow(ctx, values.plan);
      break;
    case "backup":
      backup(ctx, values.dir);
      break;
    default:
      console.log(USAGE);
      process.exitCode = 1;
  }
} catch (err) {
  console.error(err instanceof QuotaStop ? err.message : `Error: ${(err as Error).message}`);
  process.exitCode = err instanceof QuotaStop ? 2 : 1;
}
