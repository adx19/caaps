import { execSync } from "node:child_process";
import { cpSync, existsSync, mkdirSync, readdirSync, renameSync, rmSync } from "node:fs";
import path from "node:path";
import { istDay, toPrune } from "../lib/backup.ts";
import type { Ctx } from "./context.ts";

const KEEP = 14;

const sh = (cmd: string, cwd: string) =>
  execSync(cmd, { cwd, stdio: ["ignore", "pipe", "inherit"], encoding: "utf8" });

/**
 * `pnpm backup --dir <clone of the private backup repo>`: dumps the hosted database (schema and data, through
 * Docker) into dumps/<India date>/, mirrors the content folder into content/, keeps the newest 14 dumps, then
 * commits and pushes. A second run on the same day keeps the day's dump and only refreshes the content copy.
 * Never point --dir at the public repo.
 */
export function backup(ctx: Ctx, dir: string) {
  if (!existsSync(path.join(dir, ".git"))) throw new Error(`${dir} is not a git clone`);
  const remote = sh("git remote get-url origin", dir).trim();
  if (!/caaps-private(\.git)?$/.test(remote))
    throw new Error(`${dir} pushes to ${remote}, not the private backup repo`);

  const day = istDay(new Date());
  const dumps = path.join(dir, "dumps");
  const target = path.join(dumps, day);
  if (existsSync(target)) console.log(`Dump for ${day} already taken`);
  else {
    const tmp = `${target}.tmp`;
    rmSync(tmp, { recursive: true, force: true });
    mkdirSync(tmp, { recursive: true });
    const repo = process.cwd();
    sh(`pnpm exec supabase db dump --remote -f "${path.join(tmp, "schema.sql")}"`, repo);
    // cron jobs come from the migrations; their run history is not worth keeping.
    sh(
      `pnpm exec supabase db dump --remote --data-only -x cron.job,cron.job_run_details -f "${path.join(tmp, "data.sql")}"`,
      repo,
    );
    renameSync(tmp, target);
    console.log(`Dumped the hosted database to dumps/${day}`);
  }

  for (const old of toPrune(existsSync(dumps) ? readdirSync(dumps) : [], KEEP)) {
    rmSync(path.join(dumps, old), { recursive: true, force: true });
    console.log(`Removed dumps/${old}`);
  }

  const copy = path.join(dir, "content");
  rmSync(copy, { recursive: true, force: true });
  cpSync(ctx.env.contentDir, copy, { recursive: true });

  sh("git add -A", dir);
  if (sh("git status --porcelain", dir).trim() === "")
    console.log("Backup unchanged since the last commit");
  else sh(`git commit -q -m "chore: backed up ${day}"`, dir);
  // Pushed every run, so a push that failed earlier (no network) goes out next time.
  sh("git push -q origin HEAD", dir);
  console.log(`Backup ${day} pushed`);
}
