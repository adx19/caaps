import { afterAll, beforeAll, describe, expect, it } from "vite-plus/test";
import { Question } from "../../src/lib/schema/index.ts";
import { q } from "../../src/lib/schema/test-fixtures.ts";
import { config } from "../config.ts";
import type { GeminiRequest, Transport } from "../gemini.ts";
import { verifyMany } from "./check.ts";

const verdict = (item: number) => ({
  item,
  answer: "C",
  confidence: "high",
  working: `item ${item}`,
  flags: [],
  flag_note: "",
});

describe("verifyMany (V1 batching)", () => {
  beforeAll(() => void (config.rpm[config.models.verify] = 6_000_000));
  afterAll(() => {
    delete config.rpm[config.models.verify];
  });

  it("sends up to 8 questions per call, blind, and maps each verdict back to its question", async () => {
    const items = Array.from({ length: 10 }, (_, i) => ({
      q: Question.parse(q({ local_id: `P2-B001-Q${String(i + 1).padStart(3, "0")}` })),
      scenario: i < 2 ? "A case about directors." : null,
    }));
    const sent: GeminiRequest[] = [];
    const transport: Transport = {
      async send(req) {
        sent.push(req);
        // first call: verdicts out of order and item 3 missing; second call: both items
        const results =
          sent.length === 1 ? [8, 1, 2, 4, 5, 6, 7].map(verdict) : [1, 2].map(verdict);
        return JSON.stringify({ results });
      },
    };
    const out = await verifyMany(transport, "P2", items);
    expect(sent).toHaveLength(2);
    expect(out[2]).toBeUndefined();
    expect(out[0]?.working).toBe("item 1");
    expect(out[7]?.working).toBe("item 8");
    expect(out[9]?.working).toBe("item 2");
    for (const req of sent) {
      expect(req.model).toBe(config.models.verify);
      // blind: no key and no explanation reach the verifier
      expect(req.prompt).not.toContain(items[0]!.q.explanation);
      expect(req.prompt).not.toMatch(/correct_index|\(key\)/);
    }
    expect(sent[0]!.prompt).toContain("Item 8");
    expect(sent[0]!.prompt).not.toContain("Item 9");
  });
});
