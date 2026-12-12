import { readFileSync, statSync } from "node:fs";
import path from "node:path";
import { GoogleGenAI } from "@google/genai";
import * as z from "zod";
import { config } from "./config.ts";
import { writeJson } from "./store.ts";

/** One request to Gemini: prompt text, optional PDFs, and a JSON schema for the reply. */
export type GeminiRequest = {
  model: string;
  prompt: string;
  docs: string[];
  jsonSchema: Record<string, unknown>;
};
/** The only seam to the API. Tests pass a fake that replays recorded replies. */
export type Transport = { send(req: GeminiRequest): Promise<string> };

/** Thrown when the daily quota is used up: commands save progress and print a resume hint. */
export class QuotaStop extends Error {
  constructor(model: string) {
    super(
      `Daily Gemini quota reached for ${model}. Progress so far is saved. Run the same command again after the quota resets (midnight Pacific time, 13:30 IST).`,
    );
  }
}

export type ErrorKind = "rate" | "quota" | "retry" | "fatal";

/** Sorts an API error: per-minute limit (wait and retry), daily quota (stop), server/network hiccup (retry), else fatal. */
export function classifyError(err: unknown): ErrorKind {
  const e = (err ?? {}) as {
    status?: unknown;
    statusCode?: unknown;
    code?: unknown;
    message?: unknown;
    error?: unknown;
    body?: unknown;
  };
  const status = Number(e.status ?? e.statusCode ?? (typeof e.code === "number" ? e.code : NaN));
  const text = JSON.stringify({ m: e.message, e: e.error, b: e.body, c: e.code });
  if (
    status === 429 ||
    /RESOURCE_EXHAUSTED|rate_limit_exceeded|too_many_requests|quota_exceeded/i.test(text)
  ) {
    return /quota_exceeded|per ?day|PerDay|daily/i.test(text) ? "quota" : "rate";
  }
  if (
    [500, 502, 503, 504].includes(status) ||
    /fetch failed|ECONNRESET|ETIMEDOUT|socket hang up/i.test(text)
  )
    return "retry";
  return "fatal";
}

/** Turns a Zod schema into the JSON schema sent as the reply format. */
export function toJsonSchema(schema: z.ZodType): Record<string, unknown> {
  const { $schema: _drop, ...rest } = z.toJSONSchema(schema, { io: "input" }) as Record<
    string,
    unknown
  >;
  return rest;
}

const lastCall = new Map<string, number>();
const realSleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

/**
 * Sends a request, paced to the per-model RPM in config, retrying rate limits and hiccups with backoff,
 * and re-asking (twice at most) when the reply is not valid JSON for the schema.
 */
export async function callJson<T>(
  transport: Transport,
  schema: z.ZodType<T>,
  req: Omit<GeminiRequest, "jsonSchema">,
  opts: {
    sleep?: (ms: number) => Promise<void>;
    maxTries?: number;
    log?: (s: string) => void;
  } = {},
): Promise<T> {
  const sleep = opts.sleep ?? realSleep;
  const log = opts.log ?? ((s: string) => console.error(s));
  const gap = 60_000 / (config.rpm[req.model] ?? config.rpm.default!);
  const jsonSchema = toJsonSchema(schema);
  let badReplies = 0;
  for (let attempt = 0; attempt < (opts.maxTries ?? 7); attempt++) {
    const wait = (lastCall.get(req.model) ?? 0) + gap - Date.now();
    if (wait > 0) await sleep(wait);
    lastCall.set(req.model, Date.now());
    let text: string;
    try {
      text = await transport.send({ ...req, jsonSchema });
    } catch (err) {
      const kind = classifyError(err);
      if (kind === "quota") throw new QuotaStop(req.model);
      if (kind === "fatal") throw err;
      const backoff = Math.min(120_000, 15_000 * 2 ** attempt);
      log(
        `  ${kind === "rate" ? "rate limited" : "temporary error"}; waiting ${Math.round(backoff / 1000)} s`,
      );
      await sleep(backoff);
      continue;
    }
    let data: unknown;
    try {
      data = JSON.parse(text);
    } catch {
      data = undefined;
    }
    const parsed = schema.safeParse(data);
    if (parsed.success) return parsed.data;
    badReplies++;
    const why = parsed.error.issues
      .slice(0, 3)
      .map((i) => `${i.path.join(".")}: ${i.message}`)
      .join("; ");
    if (badReplies > 2)
      throw new Error(`Gemini reply did not match the schema three times: ${why}`);
    log(`  reply did not match the schema (${why}); asking again`);
  }
  throw new Error("Gemini kept failing; try again later");
}

/** Real transport: PDFs uploaded once through the Files API (kept 48 h by Google; we reuse for 46 h). */
export function geminiTransport(apiKey: string, cacheFile: string): Transport {
  const ai = new GoogleGenAI({ apiKey });
  const Cache = z.record(
    z.string(),
    z.object({ mtimeMs: z.number(), uri: z.string(), at: z.number() }),
  );
  const readCache = () => {
    try {
      return Cache.parse(JSON.parse(readFileSync(cacheFile, "utf8")));
    } catch {
      return {};
    }
  };
  async function upload(file: string) {
    const cache = readCache();
    const mtimeMs = statSync(file).mtimeMs;
    const hit = cache[file];
    if (hit && hit.mtimeMs === mtimeMs && Date.now() - hit.at < 46 * 3600_000) return hit.uri;
    console.error(`  uploading ${path.basename(file)}`);
    let f = await ai.files.upload({ file, config: { mimeType: "application/pdf" } });
    for (let i = 0; f.state === "PROCESSING" && i < 60; i++) {
      await realSleep(2000);
      f = await ai.files.get({ name: f.name! });
    }
    if (f.state !== "ACTIVE" || !f.uri)
      throw new Error(`upload of ${file} did not become active (${f.state})`);
    writeJson(cacheFile, { ...readCache(), [file]: { mtimeMs, uri: f.uri, at: Date.now() } });
    return f.uri;
  }
  return {
    async send(req) {
      const docs = [];
      for (const d of req.docs)
        docs.push({
          type: "document" as const,
          uri: await upload(d),
          mime_type: "application/pdf" as const,
        });
      const res = await ai.interactions.create({
        model: req.model,
        input: [...docs, { type: "text" as const, text: req.prompt }],
        response_format: { type: "text", mime_type: "application/json", schema: req.jsonSchema },
        store: false,
      });
      if (!res.output_text) throw new Error("Gemini returned no text");
      return res.output_text;
    },
  };
}
