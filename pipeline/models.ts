import { config } from "./config.ts";

/**
 * G1 and primary V1 models for a batch: the same model for every batch since 15 Dec 2026 (V1 stays blind:
 * a fresh call with no key or explanation). The second and third blind checks are in config.models.
 */
export function modelsFor(_batchId: string): { generate: string; verify: string } {
  return { generate: config.models.generate, verify: config.models.verify };
}
