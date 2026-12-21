import { config } from "./config.ts";

/** Who wrote a batch: "claude" when Claude wrote it in the batch format (batch.model "claude"), else Gemini's G1. */
export const writerOf = (batch: { model: string }): "claude" | "gemini" =>
  batch.model === "claude" ? "claude" : "gemini";

/**
 * Blind checkers for a batch written by `writer` (batch.model): the main checker on every question, then the
 * extra ones while their daily quota lasts. A checker is never the writer.
 */
export function checkersFor(writer: string): { main: string; extra: string[] } {
  const { verify, verify2, verify3 } = config.models;
  if (writer === verify)
    throw new Error(`${writer} wrote this batch: a checker is never the writer`);
  return { main: verify, extra: [verify2, verify3].filter((m) => m !== writer) };
}
