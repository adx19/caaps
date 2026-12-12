import { describe, expect, it } from "vite-plus/test";
import { VerifierResult } from "../src/lib/schema/index.ts";
import errors from "./fixtures/errors.json" with { type: "json" };
import replies from "./fixtures/verify-replies.json" with { type: "json" };
import { callJson, classifyError, QuotaStop, type Transport } from "./gemini.ts";

/** Replays recorded outcomes in order: a string is a reply, an object is a thrown API error. */
const replay = (outcomes: (string | object)[]): Transport & { calls: number } => {
  const t = {
    calls: 0,
    async send() {
      const o = outcomes[t.calls++];
      if (o === undefined) throw new Error("no more recorded outcomes");
      if (typeof o === "string") return o;
      throw o;
    },
  };
  return t;
};
const opts = { sleep: async () => {}, log: () => {} };
const req = { model: "test-model", prompt: "p", docs: [] };

describe("classifyError", () => {
  it("tells per-minute limits, daily quota, hiccups and real errors apart", () => {
    expect(classifyError(errors.rate)).toBe("rate");
    expect(classifyError(errors.quota)).toBe("quota");
    expect(classifyError(errors.server)).toBe("retry");
    expect(classifyError(errors.network)).toBe("retry");
    expect(classifyError(errors.badRequest)).toBe("fatal");
  });
});

describe("callJson", () => {
  it("waits and retries after a rate limit or server error", async () => {
    const t = replay([errors.rate, errors.server, replies.good]);
    const r = await callJson(t, VerifierResult, req, opts);
    expect(r.answer).toBe("C");
    expect(t.calls).toBe(3);
  });
  it("stops with a resume hint on the daily quota", async () => {
    await expect(
      callJson(replay([errors.quota]), VerifierResult, req, opts),
    ).rejects.toBeInstanceOf(QuotaStop);
  });
  it("asks again when the reply is not valid, and gives up after three bad replies", async () => {
    const ok = replay([replies.notJson, replies.wrongShape, replies.good]);
    expect((await callJson(ok, VerifierResult, req, opts)).confidence).toBe("high");
    const bad = replay([replies.notJson, replies.wrongShape, replies.notJson, replies.good]);
    await expect(callJson(bad, VerifierResult, req, opts)).rejects.toThrow(/three times/);
  });
  it("does not retry a bad request", async () => {
    const t = replay([errors.badRequest, replies.good]);
    await expect(callJson(t, VerifierResult, req, opts)).rejects.toBe(errors.badRequest);
    expect(t.calls).toBe(1);
  });
});
