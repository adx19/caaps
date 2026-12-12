/** A valid P2 question for tests; override any field. */
export const q = (over: Record<string, unknown> = {}) => ({
  local_id: "P2-B001-Q001",
  topic_code: "P2.C03",
  concept: "Minimum number of directors",
  stem: "What is the minimum number of directors for a public company?",
  options: ["One", "Two", "Three", "Seven"],
  correct_index: 2,
  explanation:
    "A public company needs at least three directors under section 149(1); the others are limits for other company types.",
  marks: 1,
  difficulty: "easy",
  kind: "concept",
  ...over,
});
