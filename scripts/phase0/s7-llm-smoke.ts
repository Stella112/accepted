// Smoke test: one structured-output call through agents/lib/llm.ts (model from LLM_MODEL).
// Run: npx tsx scripts/phase0/s7-llm-smoke.ts
import { z } from "zod";
import { structured } from "../../agents/lib/llm.js";

const S = z.object({ answer: z.number().int(), unit: z.string() });
const r = await structured(S, { role: "smoke", scenario: "smoke", system: "Answer exactly.", user: "How many basis points are in 2.5 percent?", maxTokens: 2000 });
console.log(JSON.stringify(r));
