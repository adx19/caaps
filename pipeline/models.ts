import { config } from "./config.ts";

/**
 * G1 and V1 models for a batch. They alternate so both Flash daily quotas are used: odd batches
 * generate on models.generate and verify on models.verify, even batches the reverse. Never the same model.
 */
export function modelsFor(batchId: string): { generate: string; verify: string } {
  const n = Number(batchId.split("-B")[1]);
  const { generate, verify } = config.models;
  return n % 2 === 1 ? { generate, verify } : { generate: verify, verify: generate };
}
