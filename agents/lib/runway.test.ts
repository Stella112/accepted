import { describe, expect, it, vi } from "vitest";
import { modelForRunway, runwayStatus } from "./runway.js";

const at = (tinybars: number) => vi.stubGlobal("fetch", async () => ({ json: async () => ({ balances: [{ balance: tinybars }] }) }));
describe("runway", () => {
  it("OK / LOW / SHUTDOWN thresholds and pricing multiplier", async () => {
    at(50e8); expect((await runwayStatus("0.0.1")).status).toBe("OK");
    at(10e8); const low = await runwayStatus("0.0.1"); expect(low.status).toBe("LOW"); expect(low.operatingCostMultiplier).toBe(3);
    at(1e8); const off = await runwayStatus("0.0.1"); expect(off.status).toBe("SHUTDOWN"); expect(off.decisionsLeft).toBe(0);
  });
  it("switches to the cheap model only when LOW and configured", () => {
    expect(modelForRunway("LOW", "cheap/model")).toBe("cheap/model");
    expect(modelForRunway("OK", "cheap/model")).toBeUndefined();
    expect(modelForRunway("LOW", "")).toBeUndefined();
  });
});
