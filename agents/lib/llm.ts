// LLM access for the agents, via the Fortytwo API (OpenAI-compatible chat completions; Maris's choice of provider).
// Source: https://docs.fortytwo.network/docs/api-chat-completions (see docs/SOURCES.md).
// Structured JSON only: response_format json_schema (strict) built from the zod schema, then validated again with zod;
// invalid output is retried, then the call fails loudly.
// --mock-llm / MOCK_LLM=true replays recorded responses so the demo never depends on the API being up.
// Recorded files: agents/recorded/<scenario>.<role>.json (written on every live call).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import { z } from "zod";
import { need } from "../../scripts/phase0/env.js";

const RECORD_DIR = new URL("../recorded/", import.meta.url);
const DEFAULT_BASE_URL = "https://api.fortytwo.network/v1";

export const mockMode = (): boolean => process.argv.includes("--mock-llm") || (process.env.MOCK_LLM ?? "").split("#")[0].trim() === "true";

export type LlmMeta = { producer: "llm" | "mock-llm-replay"; model: string; inputTokens?: number; outputTokens?: number; servedBy?: string };

const envOpt = (n: string): string | undefined => {
  const v = (process.env[n] ?? "").split("#")[0].trim();
  return v || undefined;
};

type ChatResponse = {
  model?: string;
  choices?: { message?: { content?: string | null }; finish_reason?: string }[];
  usage?: { prompt_tokens?: number; completion_tokens?: number };
  error?: { message?: string; code?: string };
};

class NonRetryable extends Error {}

export async function structured<S extends z.ZodType>(
  schema: S,
  args: { role: string; scenario: string; system: string; user: string; maxTokens?: number; model?: string },
): Promise<{ value: z.infer<S>; meta: LlmMeta }> {
  const file = new URL(`${args.scenario}.${args.role}.json`, RECORD_DIR);
  if (mockMode()) {
    if (!existsSync(file)) throw new Error(`--mock-llm: no recording for ${args.scenario}.${args.role}; run once live first`);
    const rec = JSON.parse(readFileSync(file, "utf8")) as { value: unknown; meta: LlmMeta };
    return { value: schema.parse(rec.value), meta: { ...rec.meta, producer: "mock-llm-replay" } };
  }
  const apiKey = envOpt("FORTYTWO_API_KEY") ?? need("ANTHROPIC_API_KEY");
  const baseUrl = envOpt("LLM_BASE_URL") ?? DEFAULT_BASE_URL;
  const model = args.model ?? need("LLM_MODEL");
  const jsonSchema = z.toJSONSchema(schema) as Record<string, unknown>;
  delete jsonSchema.$schema;
  const body = {
    model,
    max_tokens: args.maxTokens ?? 16000,
    reasoning_effort: envOpt("LLM_REASONING_EFFORT") ?? "medium",
    messages: [
      { role: "system", content: args.system },
      { role: "user", content: args.user },
    ],
    response_format: { type: "json_schema", json_schema: { name: `${args.role.replace(/[^a-zA-Z0-9_-]/g, "_")}_output`, strict: true, schema: jsonSchema } },
  };
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const r = await fetch(`${baseUrl}/chat/completions`, {
        method: "POST",
        headers: { Authorization: `Bearer ${apiKey}`, "Content-Type": "application/json" },
        body: JSON.stringify(body),
      });
      const res = (await r.json().catch(() => ({}))) as ChatResponse;
      if (!r.ok) {
        const msg = `HTTP ${r.status} ${res.error?.code ?? ""} ${res.error?.message ?? ""}`.trim();
        if ([400, 401, 402, 404].includes(r.status)) throw new NonRetryable(msg);
        throw new Error(msg);
      }
      const choice = res.choices?.[0];
      if (choice?.finish_reason === "length") throw new Error("hit max_tokens");
      const text = choice?.message?.content;
      if (!text) throw new Error("empty content");
      const value = schema.parse(JSON.parse(text)); // never trust unvalidated output
      const meta: LlmMeta = { producer: "llm", model, inputTokens: res.usage?.prompt_tokens, outputTokens: res.usage?.completion_tokens, servedBy: res.model ? `fortytwo:${res.model}` : "fortytwo" };
      if (!existsSync(RECORD_DIR)) mkdirSync(RECORD_DIR, { recursive: true });
      writeFileSync(file, JSON.stringify({ recordedAt: new Date().toISOString(), meta, value }, null, 2) + "\n");
      return { value, meta };
    } catch (e) {
      lastErr = e;
      if (e instanceof NonRetryable) throw e;
      console.warn(`[llm:${args.role}] attempt ${attempt} failed: ${(e as Error).message}`);
    }
  }
  throw lastErr;
}
