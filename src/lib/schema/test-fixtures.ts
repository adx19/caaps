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

/** A valid 5-mark P1 question with one numerical point; override any field. */
export const dq = (over: Record<string, unknown> = {}) => ({
  local_id: "P1-D001-Q001",
  topic_code: "P1.C02",
  concept: "AS 16 capitalisation of specific borrowing cost",
  marks: 5,
  difficulty: "medium",
  stem: "On 1 April 2024 X Ltd borrowed ₹ 10,00,000 at 12% for a building completed on 31 March 2025.",
  parts: [
    {
      label: "(a)",
      marks: 3,
      stem: "Compute the borrowing cost to be capitalised.",
      answer: [
        {
          text: "Interest for the year is ==₹ 1,20,000==, capitalised as the building is a ==qualifying asset==.",
          marks: 2,
          key: "Interest worked out",
          calc: {
            inputs: { loan: 1000000, rate: 0.12 },
            steps: [{ name: "interest", expr: "loan * rate" }],
            answer: "interest",
            unit: "INR",
          },
        },
        { text: "Disclosure under ==AS 16== para 23.", marks: 1, key: "Disclosure named" },
      ],
    },
    {
      label: "(b)",
      marks: 2,
      stem: "State when capitalisation stops.",
      answer: [
        {
          text: "When ==substantially all the activities== to make the asset ready are complete.",
          marks: 2,
          key: "Cessation rule",
        },
      ],
    },
  ],
  ...over,
});
