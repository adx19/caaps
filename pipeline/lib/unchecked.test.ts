import { describe, expect, test } from "vite-plus/test";
import { needsCheck } from "./unchecked.ts";

const ids = ["Q1", "Q2", "Q3"];
const ok = { ok: true, note: null, rewritten: false };

describe("needsCheck (MCQ batches)", () => {
  test("a batch with no check file needs a check", () => {
    expect(needsCheck(ids, null, "mcq")).toBe(true);
  });

  test("a question with no record needs a check", () => {
    const items = { Q1: { status: "passed", explanation: ok }, Q2: { status: "dropped" } };
    expect(needsCheck(ids, { items }, "mcq")).toBe(true);
  });

  test("a passed question with no explanation verdict is not done", () => {
    const items = {
      Q1: { status: "passed", explanation: ok },
      Q2: { status: "passed" },
      Q3: { status: "dropped" },
    };
    expect(needsCheck(ids, { items }, "mcq")).toBe(true);
  });

  test("a held question with no explanation verdict is not done", () => {
    const items = {
      Q1: { status: "held" },
      Q2: { status: "dropped" },
      Q3: { status: "passed", explanation: ok },
    };
    expect(needsCheck(ids, { items }, "mcq")).toBe(true);
  });

  test("done when every question is dropped or has an explanation verdict (ok or flagged)", () => {
    const items = {
      Q1: { status: "passed", explanation: ok },
      Q2: { status: "dropped" },
      Q3: { status: "held", explanation: { ok: false, note: "x", rewritten: false } },
    };
    expect(needsCheck(ids, { items }, "mcq")).toBe(false);
  });
});

describe("needsCheck (held for a stronger checker)", () => {
  test("a question only flash-lite rejected, waiting for 3.6-flash or 3.8-flash, is not done", () => {
    const items = {
      Q1: { status: "held", awaiting_stronger: true, explanation: ok },
      Q2: { status: "dropped" },
      Q3: { status: "passed", explanation: ok },
    };
    expect(needsCheck(ids, { items }, "mcq")).toBe(true);
  });
});

describe("needsCheck (descriptive batches)", () => {
  test("a recorded question is done: the review verdict is part of the record", () => {
    const items = { Q1: { status: "passed" }, Q2: { status: "held" }, Q3: { status: "dropped" } };
    expect(needsCheck(ids, { items }, "descriptive")).toBe(false);
  });

  test("an unrecorded question needs a check", () => {
    expect(needsCheck(ids, { items: { Q1: { status: "passed" } } }, "descriptive")).toBe(true);
  });
});
