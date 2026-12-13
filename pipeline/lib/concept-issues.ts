import { appendFileSync, existsSync } from "node:fs";
import { writeText } from "../store.ts";

export type ConceptIssue = {
  paper: string;
  question: string;
  /** "<concept id> <statement>", as stored on the question. */
  concept: string;
  by: "G1 refused" | "V1 flagged";
  note: string;
};

/** Notes a concept that G1 refused or V1 flagged as wrong, so the concept lists can be fixed by hand later. */
export function logConceptIssue(file: string, e: ConceptIssue) {
  if (!existsSync(file))
    writeText(
      file,
      "# Concept issues\n\nConcepts the generator refused or the verifier flagged as wrong. Fix them in content\\concepts\\.\n\n",
    );
  const [id, ...rest] = e.concept.split(" ");
  const note = e.note.replace(/\s+/g, " ").trim();
  appendFileSync(
    file,
    `- ${e.paper} ${id} (${e.question}, ${e.by}): ${rest.join(" ")} Note: ${note}\n`,
    "utf8",
  );
}
