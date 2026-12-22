# CAAPS

CAAPS (CA Assessment Preparation Site) offers free mock and practice MCQ tests for ICAI CA Intermediate students. A mock result is the "CAAPS score".

Questions are original. They are written by AI (Google Gemini) **offline**, in the question pipeline in this repo, then checked by a second, blind AI pass and by code before anyone sees them. The site itself uses no AI. Past ICAI papers are used privately, only to measure topic weightage, difficulty and style; they are never reproduced or served. CAAPS is not affiliated with ICAI.

This repo holds the offline question pipeline (`pipeline/`) and the web app (`src/app/`, Next.js with Supabase for sign-in with Google, the database and the auto-submit job).

## Requirements

- [Vite+](https://viteplus.dev/guide/) (`vp`), which provides Node (version in `.node-version`) and pnpm (version in `packageManager`).
- A Google AI Studio API key (free tier).
- The ICAI reference PDFs in a folder outside the repo (default `../reference`).
- Docker Desktop, for the local Supabase stack used by the database tests.
- A Supabase project with Google sign-in turned on (Authentication > Providers > Google).

## Setup

```sh
vp install
cp .env.example .env    # then fill in GEMINI_API_KEY (or keep .env in the folder above the repo)
pnpm verify             # format, lint, type check and tests
pnpm exec supabase start -x studio,imgproxy,realtime,storage-api,edge-runtime,logflare,vector,supavisor,mailpit,postgres-meta
pnpm db:test            # database tests (RLS, scoring, auto-submit) on the local stack
PLAYWRIGHT_BROWSERS_PATH=0 pnpm exec playwright install chromium   # once: browser kept inside node_modules
PLAYWRIGHT_BROWSERS_PATH=0 pnpm e2e   # browser tests of the mock flow on the local stack
pnpm dev                # the app on http://localhost:3000
```

Database changes are migrations in `supabase/migrations/`; `supabase db reset` reapplies them locally. Apply them to the hosted project with `pnpm exec supabase link` (once) and `pnpm exec supabase db push --remote`.

`.env` settings (validated when a command starts):

| Name                                   | Default        | What                                                                                       |
| -------------------------------------- | -------------- | ------------------------------------------------------------------------------------------ |
| `GEMINI_API_KEY`                       | none           | Google AI Studio key. Needed by taxonomy, tag, concepts, gen and check.                    |
| `REFERENCE_DIR`                        | `../reference` | ICAI PDFs, read only.                                                                      |
| `CONTENT_DIR`                          | `../content`   | Everything the pipeline writes. Never committed.                                           |
| `NEXT_PUBLIC_SUPABASE_URL`             | none           | Supabase project URL (app and `load`).                                                     |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | none           | Supabase publishable key (app).                                                            |
| `SUPABASE_SECRET_KEY`                  | none           | Supabase secret key, only for `load`, `reports` and `review`. Never in Vercel or app code. |

Expected reference layout: `MTP/MTP.pdf` (Group I model test papers set for May 2025 onwards: older 15 x 2-mark pattern, used for topics and style only), `MTP/MTP1-Jan-2027-Group1.pdf` (the attempt's own MTP, which sets the mock shape once added), and one folder per paper (`P1-Accounting`, `P2-Law`, `P3-Taxation`) with `Initial-Pages*.pdf`, past MCQ papers named like `P2-Sep-2026.pdf`, `RTP-Jan-2027.pdf`, and for P3 the statutory update `P3-Statutory-Update-May-2026-P-1.pdf` and `-P-2.pdf`.

## Pipeline commands

Run in this order per paper. Every command that calls Gemini saves its progress after each call: run it again to continue. Calls are paced under the free-tier rate (setting in `pipeline/config.ts`), rate limits are retried with backoff, and when the daily quota runs out the command stops and says when to resume.

| Command                                                                  | What it does                                                                                                                                                                                                                                                                                                                                                                         | Writes to `CONTENT_DIR`                     |
| ------------------------------------------------------------------------ | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ | ------------------------------------------- |
| `pnpm taxonomy --paper P2`                                               | Reads the study material's initial pages into a chapter tree (codes `P2.C03`, units `P2.C03.2`; P3 chapters carry section IT or GST, GST numbering continues after Income-tax). Review it before tagging.                                                                                                                                                                            | `taxonomy/P2.json`                          |
| `pnpm tag --paper P2`                                                    | Tags every past MCQ paper and each model test paper in the MTP files (topic, marks, case, difficulty, skill); papers holding only Part II are noted and skipped. Private.                                                                                                                                                                                                            | `tags/P2/*.json`                            |
| `pnpm blueprint --paper P2`                                              | Pure code: topic weights, difficulty mix, calculation share, cases per mock and case size (from the MTP), P3 IT/GST split (from the MTP). Prints a summary.                                                                                                                                                                                                                          | `blueprints/P2.json`                        |
| `pnpm concepts --paper P2`                                               | Concept list per chapter from the RTP, the P3 statutory updates and the taxonomy.                                                                                                                                                                                                                                                                                                    | `concepts/P2/*.json`                        |
| `pnpm gen --paper P2 --count 5 --cases 1`                                | One batch: `--count` standalone questions plus `--cases` case sets. Slots follow the blueprint and skip "uncertain" concepts and concepts used before; key letters are balanced.                                                                                                                                                                                                     | `batches/P2-B001.json`                      |
| `pnpm check --batch P2-B001`                                             | Code checks, blind verifier, calculation check and near-duplicate check (see below).                                                                                                                                                                                                                                                                                                 | `checks/P2-B001.json`, `reports/P2-B001.md` |
| `pnpm approve --batch P2-B001 --ids P2-B001-Q003,P2-B001-Q007`           | Moves held questions to passed after you read them.                                                                                                                                                                                                                                                                                                                                  | updates the check file and report           |
| `pnpm retire --batch P2-B001 --ids P2-B001-Q006 --reason "out of scope"` | Drops questions you reject after reading the report; they never reach Supabase or a mock.                                                                                                                                                                                                                                                                                            | updates the check file and report           |
| `pnpm mocks --paper P2 --count 3`                                        | Named mocks from passed questions; reports what is missing if it cannot build them.                                                                                                                                                                                                                                                                                                  | `mocks/P2/mock-01.json`                     |
| `pnpm load --paper P2`                                                   | Loads the taxonomy, blueprint, passed questions, cases and named mocks into Supabase with the secret key. Safe to re-run every day: the taxonomy and blueprint are updated, but questions, cases and named mocks are insert-only (ids come from the local ids), so new questions and mocks are added and nothing a student has already answered changes. Attempts are never touched. | nothing (writes to Supabase)                |

### What `check` decides

- Code checks: schema, four distinct options, no "all/none of the above", topic exists in the taxonomy, section set for P3, applicable attempt range (P3: `JAN-2027` only), calculation steps (`+ - * / min max round` on named inputs, never `eval`) give the keyed option's value and no other option's, and no near-duplicate of an earlier question of the paper (character trigram similarity at or above `dupThreshold` in `pipeline/config.ts`).
- Blind verifier (V1): a second Gemini model answers the question without seeing the key, given the chapter's outline from the taxonomy, and flags anything not taught there as out of syllabus.
- Explanation check (V2, cheap model, up to 10 per call): given the key, flags any wrong statement in the explanation. A flagged explanation is rewritten once (explanation only) and checked again; if it is still flagged, the question is held.
- **Passed**: verifier agrees, high confidence, no flags, all code checks pass.
- **Held**: verifier agrees with medium confidence, or the explanation is still flagged after one rewrite. Not used until approved.
- Anything else gets one regeneration with the failure note; if that also fails, the question is **dropped** and the reason goes in the report.
- A question Claude wrote that only gemini-3.5-flash-lite rejects (code checks passed) is **held** until gemini-3.6-flash or gemini-3.8-flash check it, on that run or a later one with quota: they agree = passed, they all give another answer = dropped, otherwise held for review with each checker's working.

### Named mocks

Each named mock has exactly 23 questions (16 of 1 mark, 7 of 2 marks, 30 marks, 23 minutes at exam pace or 180 relaxed), exact section counts for P3, topic counts within the blueprint's limits (or within 1 of weight x 23), difficulty mix within 2 questions, whole case sets only, and no question that appears in another named mock of the paper.

### Take mock

The paper page has one "Take mock" button (23 or 180 minutes, or the full paper). It resumes an open mock, else serves the student's next untaken named mock in order (the same for everyone, paused mocks skipped; a full paper takes the next named mock with Part II). Once every named mock is taken, the server builds a fresh mock for that student by the same rules (`buildOwnMock` in `src/lib/own-mock.ts`, reusing the named-mock assembler, no AI), from questions they have not taken first, and `start_own_mock` checks it before saving it as their own "Mock 4", "Mock 5" and so on. Own mocks are private to the student (`mocks.owner`); results, Your ledger and the error log treat them like any mock. Each student sees their mocks of a paper numbered in the order they took them (my_mock_labels, also used by Your ledger), so a named mock loaded later never shows the same number as one of their own.

## Code layout

- `src/lib/schema/`: Zod schemas shared by the pipeline and the app (question, case, batch, blueprint, tags, concepts, check results, mocks).
- `pipeline/prompts/`: prompt texts with a `prompt_version` header.
- `pipeline/commands/`: the commands above. `pipeline/lib/`: calculation evaluator, key balancing, near-duplicate scorer, blueprint maths, mock assembler, check rules.
- `pipeline/gemini.ts`: the only code that calls Gemini. Tests replay recorded replies from `pipeline/fixtures/` and never call the API.
- `src/app/`: the Next.js app. `src/proxy.ts` refreshes the sign-in session; `src/lib/supabase/` makes the Supabase client.
- `supabase/migrations/`: tables, row level security on every table, the student views without answer keys, the scoring functions (`start_attempt`, `save_answer`, `submit_attempt`) and the pg_cron job that submits attempts past their deadline every minute. `supabase/tests/`: database tests (pgTAP).
- `e2e/`: browser tests (Playwright) of the mock flow: start to score, double submit, answers after the deadline, the timer at zero, two tabs, reload mid-mock and a lost save. They seed test papers X4 (practice only) and X5 (mocks) and sign in fresh test users with email and password on the local Supabase stack only; `e2e/local-stack.ts` refuses any other project, and the app itself has no test login. Test papers use codes X1-X9, which no ICAI paper uses: `supabase/seed.sql` widens the paper and topic code checks on the local stack only (`supabase start` on a new database and `supabase db reset` run it; `db push` never sends it), so the hosted project accepts only P1-P6.
- `.github/workflows/ci.yml`: on every push and pull request, `vp check`, `vp test`, the database tests on a local Supabase stack, a build, and the browser tests.

## Maintenance

### Checks

```sh
pnpm verify        # vp check (format, lint, types) + vp test
pnpm audit         # must report no known vulnerabilities
pnpm db:test       # database tests, local Supabase stack running
PLAYWRIGHT_BROWSERS_PATH=0 pnpm e2e   # browser tests, local Supabase stack running
```

### Updating dependencies

```sh
vp upgrade         # Vite+ itself
vp outdated
vp update <package> --latest   # one package or small group at a time, then pnpm verify and pnpm audit
```

Bump `.node-version` to the current Node LTS and `packageManager` to the current pnpm when updating. Gemini model names and pacing live only in `pipeline/config.ts`; check Google's model list and your AI Studio rate limits before changing them.

### Daily top-up while the pool grows

The site can go live with whatever has passed. Each day after the Gemini quota resets: generate and check more batches, read the reports, `pnpm mocks --paper <P>` for new named mocks, then `pnpm load --paper <P>`. Batches alternate G1 and V1 between the two Flash models (`pipeline/models.ts`) so both daily quotas are used.

### Daily run

One script outside this repository, `content\.work\caaps-daily.ps1`, runs from the Windows task "CAAPS daily" at 13:35 IST (Gemini's quota resets at 13:30): it asks `pnpm grow --plan` which papers need growing, checks unchecked batches (`pnpm unchecked --paper Px` lists them: a batch with a question not recorded yet, or a kept MCQ whose explanation check returned no verdict) and loads what passed (when growth is planned, with `--reserve-writer`: the writer's model, which is also the third checker, checks and rewrites nothing, so growth gets its daily quota; it checks later with what growth leaves), runs `pnpm grow` (one new Gemini MCQ batch for each paper whose most active student has fewer than `grow.belowUnseen` unseen questions, and one descriptive batch, written by `pnpm dgen --paper Px --count N`, for each paper below `grow.dBelowUnseen` unseen descriptive questions; both in `pipeline/config.ts`), checks and loads those, re-checks older questions with the quota left, then runs `pnpm backup`. A second run on the same day redoes nothing. Each run ends with a SUMMARY block in `content\run-log.txt`. Check the task's last run with `Get-ScheduledTaskInfo -TaskName "CAAPS daily" | Select-Object LastRunTime, LastTaskResult, NextRunTime` (LastTaskResult 0 = every step passed).

### After each ICAI attempt (Jan, May, Sep)

When the attempt's question papers, the next attempt's MTP and RTP, statutory updates and any new study material edition are out:

1. Add the new files to the reference folder; run `pnpm tag` (new files only) and adjust the blueprint: new attempt and version in `pipeline/config.ts`, then `pnpm blueprint`. If ICAI changes the pattern, add a new blueprint version.
2. Retire questions that are no longer valid (applicable range ends at the old attempt), especially Taxation (from May 2027: Income-tax Act 2025 and Finance Act 2026, so a full Taxation regeneration) and any law or standard amendments. Update the applicability text in `pipeline/config.ts` and rerun `pnpm concepts --force` for changed papers.
3. Generate, check and load the replacements and top-ups (`pnpm gen`, `pnpm check`, `pnpm approve`), then build new named mocks with `pnpm mocks`.
4. Fold reported questions and reviewer fixes into prompt improvements (bump `prompt_version`).

### Reported questions

Students report a question from the review after a mock (one report per student per question). A question whose reports reach the hide threshold (default 1) is hidden from new attempts: a named mock holding it is paused (shown on the paper page, skipped by random mock), while attempts already open carry on. Change the threshold in the Supabase SQL editor with `update private.settings set value = '2' where key = 'hide_threshold';`. A question stops being hidden once its status is set to `approved` (checked and fine) or `retired` (everyone gets its marks). Reports are in `public.question_reports`.

### Handling reports

Both commands use `NEXT_PUBLIC_SUPABASE_URL` and `SUPABASE_SECRET_KEY` from `.env`, so they act on the project those name.

- `pnpm reports` lists every unreviewed question with reports: its id (for example `P2-B001-Q003`), paper, how many reports and of which reason, the notes, and the named mocks it is pausing.
- `pnpm review --id P2-B001-Q003 --approve` keeps the question: it is shown again in new attempts and its mocks unpause.
- `pnpm review --id P2-B001-Q003 --retire` withdraws it: everyone gets its marks, submitted attempts holding it are re-scored, and its mocks unpause. A retired question stays retired.

Fix the cause in the content too (the concept list or the batch), so the next generation run does not repeat it.

### Deploying

Vercel builds every push to `main`. The Vercel project has only two environment variables, `NEXT_PUBLIC_SUPABASE_URL` and `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY`; the secret key never goes there. The site's own address for `robots.txt`, `sitemap.xml` and the share image comes from Vercel's production domain (`VERCEL_PROJECT_PRODUCTION_URL`), so nothing changes if the domain does, except the Supabase and Google settings below. Every page sends security headers (content policy, no framing, no sniffing) from `next.config.ts`; attempts and results also send `noindex`.

If the site's address changes, update it in Supabase (Authentication > URL Configuration: Site URL and Redirect URLs `<site>/auth/callback`) and in the Google OAuth client (Authorized JavaScript origins).

### Backups

`pnpm backup` (needs Docker running and `supabase login`) dumps the hosted database into a clone of a separate **private** repository (default `../caaps-private`, change with `--dir`): `dumps/<India date>/schema.sql` and `data.sql`, the newest 14 kept, plus a copy of the content folder in `content/`. It then commits and pushes there. A second run on the same day keeps that day's dump and only refreshes the content copy. The command refuses any clone whose remote is not the private repository; dumps and content never go into this repository or into CI artifacts. The data dump includes sign-in accounts (`auth.users`), so keep the backup repository private.

To restore a backup into the local stack (Docker running, run in this folder; `<day>` is a dump folder):

```sh
pnpm exec supabase start
pnpm exec supabase db reset --local        # tables from the migrations, nothing else
docker cp supabase/restore-prelude.sql supabase_db_caaps:/tmp/prelude.sql
docker cp ../caaps-private/dumps/<day>/data.sql supabase_db_caaps:/tmp/data.sql
docker exec supabase_db_caaps psql -U postgres -d postgres -v ON_ERROR_STOP=1 -1 -f /tmp/prelude.sql -f /tmp/data.sql
```

`restore-prelude.sql` empties the tables the dump fills (including rows the migrations seed), and the whole restore runs in one transaction, so a failure leaves the database as it was. To restore the hosted project, build its tables first with `pnpm exec supabase db push --remote` (a new project needs every migration), then run the same two files with `psql` against the project's connection string from the dashboard (Connect), for example through `docker run --rm -it -v <folder with both files>:/d postgres:17 psql "<connection string>" -v ON_ERROR_STOP=1 -1 -f /d/restore-prelude.sql -f /d/data.sql`. The connection string holds the database password: type it in, never save it in a file. `schema.sql` is for reference: the migrations are the source of the tables. Run `pnpm db:test` only after `pnpm exec supabase db reset --local`, since the database tests expect an empty database.

### Free tier

Supabase free projects pause after a week without activity; open the dashboard and restore the project if the site stops loading data.

Gemini free-tier limits are per Google Cloud project and reset at midnight Pacific time (13:30 IST). Daily request limits are small, so a full paper can take several days of runs; every command resumes where it stopped. Each job has its own model (`models` in `pipeline/config.ts`), and each model has its own daily quota. Put each model's daily limit from your AI Studio rate-limit page in `rpd`; commands stop before going over it. `pnpm quota` shows today's requests per model and what is left. G1 writes up to 10 standalone questions or 2 case sets per call, and V1 checks up to 8 questions per call, each judged on its own.

## Credits

Fonts: Young Serif, Literata and Courier Prime, from Google Fonts under the SIL Open Font License 1.1, and Tinos (answer writing pages only), from Google Fonts under the Apache License 2.0 (all loaded with `next/font`).
