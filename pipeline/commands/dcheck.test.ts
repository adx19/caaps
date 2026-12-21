import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { DQuestion } from "../../src/lib/schema/index.ts";
import { dq } from "../../src/lib/schema/test-fixtures.ts";
import { config } from "../config.ts";
import type { GeminiRequest, Transport } from "../gemini.ts";
import { contentPaths } from "../store.ts";
import type { Ctx } from "./context.ts";
import { DCheckFile, dcheck, dRuleChecks } from "./dcheck.ts";

const ctx0 = { topicCodes: new Set(["P1.C02"]), pool: [], dupThreshold: 0.6 };

describe("dRuleChecks (code checks of a descriptive question)", () => {
  it("passes a question whose working gives the figure its point states", () => {
    const r = dRuleChecks(DQuestion.parse(dq()), ctx0);
    expect(r.failed).toEqual([]);
    expect(r.passed).toContain("working (a) 1");
  });
  it("fails a point whose working gives a figure the text does not state", () => {
    const parts = dq().parts;
    parts[0]!.answer[0]!.text = "Interest for the year is ==₹ 1,00,000==.";
    expect(dRuleChecks(DQuestion.parse(dq({ parts })), ctx0).failed[0]).toMatch(
      /working \(a\) 1: the text does not show 120000/,
    );
  });
  it("repairs a number in calc.answer before checking, as for MCQs", () => {
    const parts = dq().parts;
    parts[0]!.answer[0]!.calc!.answer = "₹ 1,20,000";
    expect(dRuleChecks(DQuestion.parse(dq({ parts })), ctx0).failed).toEqual([]);
  });
  it("fails a topic outside the taxonomy and a near duplicate", () => {
    const q = DQuestion.parse(dq());
    const r = dRuleChecks(q, {
      ...ctx0,
      topicCodes: new Set(["P1.C01"]),
      pool: [{ id: "P1-D000-Q001", text: [q.stem, ...q.parts.map((p) => p.stem)].join(" | ") }],
    });
    expect(r.failed).toEqual(["topic_in_taxonomy", "near_duplicate of P1-D000-Q001 (1.00)"]);
  });
});

describe("dcheck", () => {
  beforeAll(() => void (config.rpm[config.models.verify] = 6_000_000));
  afterAll(() => {
    delete config.rpm[config.models.verify];
  });

  it("passes what the reviewer finds right, holds what it flags, drops what fails the code checks", async () => {
    const root = mkdtempSync(path.join(tmpdir(), "caaps-dcheck-"));
    const paths = contentPaths(root);
    mkdirSync(path.dirname(paths.taxonomy("P1")), { recursive: true });
    writeFileSync(
      paths.taxonomy("P1"),
      JSON.stringify({
        paper: "P1",
        edition: "July, 2024",
        topics: [{ code: "P1.C02", name: "AS 16", level: "chapter" }],
      }),
    );
    const wrongWorking = dq().parts;
    wrongWorking[0]!.answer[0]!.text = "Interest is ==₹ 99,999== for the year.";
    mkdirSync(path.dirname(paths.dbatch("P1-D001")), { recursive: true });
    writeFileSync(
      paths.dbatch("P1-D001"),
      JSON.stringify({
        batch_id: "P1-D001",
        paper: "P1",
        attempt: "JAN-2027",
        applicable_from: "JAN-2027",
        applicable_to: null,
        prompt_version: "dgen-v1",
        model: "claude",
        created_at: "2026-12-21T00:00:00.000Z",
        questions: [
          dq(),
          dq({
            local_id: "P1-D001-Q002",
            stem: "Explain the treatment of exchange differences on a long-term foreign currency loan.",
          }),
          dq({
            local_id: "P1-D001-Q003",
            stem: "A third, different question about AS 16 rules.",
            parts: wrongWorking,
          }),
        ],
      }),
    );
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        return JSON.stringify({
          results: [
            { item: 1, correct: true, marks_ok: true, missing: [], note: "" },
            {
              item: 2,
              correct: true,
              marks_ok: false,
              missing: ["the AS 11 option"],
              note: "split",
            },
          ],
        });
      },
    };
    const ctx = { env: { contentDir: root }, paths, transport: () => transport } as unknown as Ctx;
    await dcheck(ctx, "P1-D001");
    const state = DCheckFile.parse(JSON.parse(readFileSync(paths.check("P1-D001"), "utf8")));
    expect(sent).toHaveLength(1);
    expect(sent[0]!.model).toBe(config.models.verify);
    expect(sent[0]!.prompt).toContain("Model answer");
    expect(sent[0]!.prompt).not.toContain("99,999");
    expect(state.items["P1-D001-Q001"]!.status).toBe("passed");
    expect(state.items["P1-D001-Q002"]).toMatchObject({ status: "held" });
    expect(state.items["P1-D001-Q002"]!.reason).toMatch(/the AS 11 option/);
    expect(state.items["P1-D001-Q003"]!.status).toBe("dropped");
    expect(readFileSync(paths.report("P1-D001"), "utf8")).toContain("## Held");
  });
});
