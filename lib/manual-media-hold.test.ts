import { describe, expect, it } from "vitest";
import {
  clampManualMediaHoldMinutes,
  manualMediaHoldPatch,
  manualMediaHoldSeconds,
  parseManualMediaHoldChoice,
} from "./manual-media-hold";

describe("losse clip: één keer, tot stop of een tijd lang", () => {
  it("zet de keuze van de regie om naar seconden", () => {
    expect(manualMediaHoldSeconds({ kind: "once" })).toBeNull();
    expect(manualMediaHoldSeconds({ kind: "loop" })).toBe(0);
    expect(manualMediaHoldSeconds({ kind: "timed", minutes: 5 })).toBe(300);
    expect(manualMediaHoldSeconds({ kind: "timed", minutes: 0 })).toBe(30);
    expect(clampManualMediaHoldMinutes(9999)).toBe(240);
  });

  it("houdt alleen een losse clip vast en wist het bij elke andere modus", () => {
    const now = 1_700_000_000_000;
    expect(manualMediaHoldPatch("SPONSOR", "m1", null, now)).toEqual({ activeMediaLoop: false, activeMediaUntilMs: null });
    expect(manualMediaHoldPatch("SPONSOR", "m1", 0, now)).toEqual({ activeMediaLoop: true, activeMediaUntilMs: null });
    expect(manualMediaHoldPatch("SPONSOR", "m1", 120, now)).toEqual({
      activeMediaLoop: true,
      activeMediaUntilMs: now + 120_000,
    });
    expect(manualMediaHoldPatch("SPONSOR", null, 0, now).activeMediaLoop).toBe(false);
    expect(manualMediaHoldPatch("MATCH", "m1", 0, now).activeMediaLoop).toBe(false);
  });

  it("leest een bewaarde keuze en valt anders terug op één keer", () => {
    expect(parseManualMediaHoldChoice({ kind: "loop" })).toEqual({ kind: "loop" });
    expect(parseManualMediaHoldChoice({ kind: "timed", minutes: 2 })).toEqual({ kind: "timed", minutes: 2 });
    expect(parseManualMediaHoldChoice("rommel")).toEqual({ kind: "once" });
  });
});
