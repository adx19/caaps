import { describe, expect, it } from "vite-plus/test";
import { parseLocalStack } from "./local-stack.ts";

const out = (url: string) => `API_URL="${url}"\nPUBLISHABLE_KEY="pk"\nSECRET_KEY="sk"\n`;

describe("parseLocalStack", () => {
  it("accepts only the local Supabase stack", () => {
    expect(parseLocalStack(out("http://127.0.0.1:54321")).url).toBe("http://127.0.0.1:54321");
    expect(parseLocalStack(out("http://localhost:54321")).url).toBe("http://localhost:54321");
  });
  it("refuses any hosted project, so test users and the test paper never reach it", () => {
    expect(() => parseLocalStack(out("https://abcdefghijklmnop.supabase.co"))).toThrow(
      "Browser tests run only against the local Supabase stack.",
    );
    expect(() => parseLocalStack(out("http://127.0.0.1.example.com:54321"))).toThrow();
  });
  it("refuses incomplete output", () => {
    expect(() => parseLocalStack('API_URL="http://127.0.0.1:54321"\n')).toThrow();
  });
});
