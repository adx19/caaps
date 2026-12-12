import { readFileSync } from "node:fs";
import * as z from "zod";
import { QuotaStop } from "./gemini.ts";
import { writeJson } from "./store.ts";

/** The free-tier daily quota resets at midnight Pacific time, so calls are dated by the Pacific day. */
export const quotaDay = (now: Date) =>
  now.toLocaleDateString("en-CA", { timeZone: "America/Los_Angeles" });

const Log = z.record(z.string(), z.record(z.string(), z.number().int()));
const readLog = (file: string) => {
  try {
    return Log.parse(JSON.parse(readFileSync(file, "utf8")));
  } catch {
    return {};
  }
};

export const callsToday = (file: string, now = new Date()) => readLog(file)[quotaDay(now)] ?? {};

/** Before each request: stops at the model's daily limit (null = not known yet), else counts the call. */
export function guardQuota(
  file: string,
  model: string,
  limits: Record<string, number | null>,
  now = new Date(),
) {
  const log = readLog(file);
  const day = (log[quotaDay(now)] ??= {});
  const limit = limits[model];
  if (limit != null && (day[model] ?? 0) >= limit) throw new QuotaStop(model);
  day[model] = (day[model] ?? 0) + 1;
  writeJson(file, log);
}
