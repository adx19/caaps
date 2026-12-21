import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  renameSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import type * as z from "zod";

/** Writes via a temp file + rename so an interrupted run never leaves half a file. */
export function writeText(file: string, text: string) {
  mkdirSync(path.dirname(file), { recursive: true });
  const tmp = `${file}.tmp`;
  writeFileSync(tmp, text, "utf8");
  renameSync(tmp, file);
}
export const writeJson = (file: string, data: unknown) =>
  writeText(file, `${JSON.stringify(data, null, 2)}\n`);

/** Reads a JSON file and validates it with Zod at the point it enters. */
export function readJson<T>(file: string, schema: z.ZodType<T>): T {
  const parsed = schema.safeParse(JSON.parse(readFileSync(file, "utf8")));
  if (!parsed.success)
    throw new Error(
      `${file} is invalid: ${parsed.error.issues
        .slice(0, 5)
        .map((i) => `${i.path.join(".")}: ${i.message}`)
        .join("; ")}`,
    );
  return parsed.data;
}

export const exists = existsSync;
export const list = (dir: string, re: RegExp) =>
  existsSync(dir)
    ? readdirSync(dir)
        .filter((f) => re.test(f))
        .sort()
    : [];

export function contentPaths(contentDir: string) {
  return {
    taxonomy: (paper: string) => path.join(contentDir, "taxonomy", `${paper}.json`),
    tagsDir: (paper: string) => path.join(contentDir, "tags", paper),
    blueprint: (paper: string) => path.join(contentDir, "blueprints", `${paper}.json`),
    conceptsDir: (paper: string) => path.join(contentDir, "concepts", paper),
    batchesDir: path.join(contentDir, "batches"),
    batch: (id: string) => path.join(contentDir, "batches", `${id}.json`),
    /** Descriptive (Part II) batches, P1-D001.json; their checks and reports share checks\ and reports\. */
    dbatchesDir: path.join(contentDir, "dbatches"),
    dbatch: (id: string) => path.join(contentDir, "dbatches", `${id}.json`),
    genWork: (id: string) => path.join(contentDir, ".work", "gen", id),
    check: (id: string) => path.join(contentDir, "checks", `${id}.json`),
    report: (id: string) => path.join(contentDir, "reports", `${id}.md`),
    mocksDir: (paper: string) => path.join(contentDir, "mocks", paper),
    fileCache: path.join(contentDir, ".work", "uploaded-files.json"),
    /** Gemini requests per model per Pacific day, for the daily quota. */
    callLog: path.join(contentDir, ".work", "calls.json"),
    /** Concepts G1 refused or V1 flagged as wrong, for fixing the concept lists by hand. */
    conceptIssues: path.join(contentDir, "concept-issues.md"),
  };
}
export type Paths = ReturnType<typeof contentPaths>;
