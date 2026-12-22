import { readFileSync } from "node:fs";
import path from "node:path";

export type PromptName =
  | "taxonomy"
  | "tag"
  | "concepts"
  | "gen"
  | "dgen"
  | "verify"
  | "regen-note"
  | "explain"
  | "explain-fix"
  | "dreview"
  | "p3-law-facts";

/** Loads pipeline/prompts/<name>.md: a `prompt_version` header between --- lines, then the prompt text. */
export function loadPrompt(name: PromptName) {
  const raw = readFileSync(
    path.join(import.meta.dirname, "prompts", `${name}.md`),
    "utf8",
  ).replaceAll("\r\n", "\n");
  const m = raw.match(/^---\n([\s\S]*?)\n---\n([\s\S]*)$/);
  const version = m?.[1]?.match(/^prompt_version:\s*(\S+)$/m)?.[1];
  if (!m || !version) throw new Error(`prompt ${name} has no prompt_version header`);
  return { version, text: m[2]! };
}

/**
 * Fills {{placeholders}}. Every placeholder in the text must be given. The plan's G1 text keeps reader notes after a
 * placeholder ("   e.g. ..." / "   each slot = ..."); those notes are for people and are left out of what the model sees.
 */
export function fill(text: string, values: Record<string, string>) {
  const cleaned = text.replace(/(\{\{\w+\}\}) {3,}(e\.g\.|each slot =).*$/gm, "$1");
  return cleaned.replace(/\{\{(\w+)\}\}/g, (_, key: string) => {
    const v = values[key];
    if (v === undefined) throw new Error(`missing prompt value: ${key}`);
    return v;
  });
}
