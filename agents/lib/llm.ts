// LLM access for the agents. Structured JSON only (zod schema via the SDK's structured-output helper),
// validated again with zod after parse; invalid output is retried, then the call fails loudly.
// --mock-llm / MOCK_LLM=true replays recorded responses so the demo never depends on the API being up.
// Recorded files: agents/recorded/<scenario>.<role>.json (written on every live call).
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import Anthropic from "@anthropic-ai/sdk";
import { betaZodOutputFormat } from "@anthropic-ai/sdk/helpers/beta/zod";
import type { z } from "zod";
import { need } from "../../scripts/phase0/env.js";

const RECORD_DIR = new URL("../recorded/", import.meta.url);

export const mockMode = (): boolean => process.argv.includes("--mock-llm") || (process.env.MOCK_LLM ?? "").split("#")[0].trim() === "true";

export type LlmMeta = { producer: "llm" | "mock-llm-replay"; model: string; inputTokens?: number; outputTokens?: number; servedBy?: string };

let client: Anthropic | undefined;

export async function structured<S extends z.ZodType>(
  schema: S,
  args: { role: string; scenario: string; system: string; user: string; maxTokens?: number },
): Promise<{ value: z.infer<S>; meta: LlmMeta }> {
  const file = new URL(`${args.scenario}.${args.role}.json`, RECORD_DIR);
  if (mockMode()) {
    if (!existsSync(file)) throw new Error(`--mock-llm: no recording for ${args.scenario}.${args.role}; run once live first`);
    const rec = JSON.parse(readFileSync(file, "utf8")) as { value: unknown; meta: LlmMeta };
    return { value: schema.parse(rec.value), meta: { ...rec.meta, producer: "mock-llm-replay" } };
  }
  client ??= new Anthropic({ apiKey: need("ANTHROPIC_API_KEY") });
  const model = need("LLM_MODEL");
  let lastErr: unknown;
  for (let attempt = 1; attempt <= 3; attempt++) {
    try {
      const res = await client.beta.messages.parse({
        model,
        max_tokens: args.maxTokens ?? 16000,
        // Server-side refusal fallback (Sonnet 5.5 "default" routing): a declined request is re-run on a fallback model.
        betas: ["server-side-fallback-2026-07-01"],
        fallbacks: "default",
        system: args.system,
        messages: [{ role: "user", content: args.user }],
        output_config: { format: betaZodOutputFormat(schema), effort: "medium" },
      });
      if (res.stop_reason === "refusal") throw new Error(`model refused: ${JSON.stringify(res.stop_details)}`);
      if (res.stop_reason === "max_tokens") throw new Error("hit max_tokens");
      const value = schema.parse(res.parsed_output); // re-validate; never trust unparsed output
      const meta: LlmMeta = { producer: "llm", model, inputTokens: res.usage.input_tokens, outputTokens: res.usage.output_tokens, servedBy: res.model };
      if (!existsSync(RECORD_DIR)) mkdirSync(RECORD_DIR, { recursive: true });
      writeFileSync(file, JSON.stringify({ recordedAt: new Date().toISOString(), meta, value }, null, 2) + "\n");
      return { value, meta };
    } catch (e) {
      lastErr = e;
      if (e instanceof Anthropic.AuthenticationError || e instanceof Anthropic.BadRequestError) throw e; // not retryable
      console.warn(`[llm:${args.role}] attempt ${attempt} failed: ${(e as Error).message}`);
    }
  }
  throw lastErr;
}
