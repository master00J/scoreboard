import { describe, expect, it } from "vitest";
import {
  displayModeToResume,
  automaticSponsorMediaAllowed,
  displayModeAfterStatusChange,
  oneOffMediaHoldMs,
  periodStartHoldsFullScoreboard,
  programmedDisplayMode,
  scheduledCueLiveProgramActive,
} from "./live-cycle-settings";

describe("automaticSponsorMediaAllowed", () => {
  it("laat automatische sponsors alleen toe in de expliciete sponsormodus", () => {
    expect(automaticSponsorMediaAllowed("SPONSOR_ROTATION")).toBe(true);
    for (const mode of ["MATCH", "IDLE", "SPONSOR", "HALFTIME", "BLACKOUT"]) {
      expect(automaticSponsorMediaAllowed(mode)).toBe(false);
    }
  });
});

describe("scheduledCueLiveProgramActive", () => {
  it("houdt rundown uit op alleen-scorebord, ook tijdens volleybal-rust", () => {
    expect(scheduledCueLiveProgramActive("MATCH")).toBe(false);
    expect(scheduledCueLiveProgramActive("MATCH", true)).toBe(false);
    expect(scheduledCueLiveProgramActive("IDLE")).toBe(false);
  });

  it("laat rundown toe in live-sponsors of echte rust-overlay", () => {
    expect(scheduledCueLiveProgramActive("SPONSOR_ROTATION")).toBe(true);
    expect(scheduledCueLiveProgramActive("HALFTIME", true)).toBe(true);
    expect(scheduledCueLiveProgramActive("HALFTIME")).toBe(false);
  });
});

describe("programmedDisplayMode", () => {
  it("kiest scorebord + sponsors tijdens een speelhelft", () => {
    expect(programmedDisplayMode({ matchStatus: "FIRST_HALF" })).toBe("SPONSOR_ROTATION");
    expect(programmedDisplayMode({ matchStatus: "SECOND_HALF" })).toBe("SPONSOR_ROTATION");
  });

  it("keert na een clip terug naar sponsors in rust, prematch en na de wedstrijd", () => {
    expect(programmedDisplayMode({ matchStatus: "PREMATCH" })).toBe("SPONSOR_ROTATION");
    expect(programmedDisplayMode({ matchStatus: "HALF_TIME" })).toBe("SPONSOR_ROTATION");
    expect(programmedDisplayMode({ matchStatus: "FULL_TIME" })).toBe("SPONSOR_ROTATION");
    expect(programmedDisplayMode({ matchStatus: "POST_MATCH" })).toBe("SPONSOR_ROTATION");
  });

  it("kiest alleen scorebord zonder licentie of zonder voorkeur", () => {
    expect(
      programmedDisplayMode({ matchStatus: "FIRST_HALF", automaticSponsorsAllowed: false }),
    ).toBe("MATCH");
    expect(
      programmedDisplayMode({ matchStatus: "HALF_TIME", preferSponsorRotation: false }),
    ).toBe("MATCH");
  });

  it("kiest idle zonder wedstrijd", () => {
    expect(programmedDisplayMode({})).toBe("IDLE");
  });
});

describe("periodStartHoldsFullScoreboard", () => {
  it("houdt het volledige scorebord bij 00:00 stilstaande klok", () => {
    expect(
      periodStartHoldsFullScoreboard({
        matchStatus: "FIRST_HALF",
        halfElapsedSec: 0,
        timerRunning: false,
      }),
    ).toBe(true);
  });

  it("laat sponsors toe zodra de klok loopt", () => {
    expect(
      periodStartHoldsFullScoreboard({
        matchStatus: "FIRST_HALF",
        halfElapsedSec: 0,
        timerRunning: true,
      }),
    ).toBe(false);
  });

  it("houdt volleybal niet vast: set starten is de start", () => {
    expect(
      periodStartHoldsFullScoreboard({
        matchStatus: "FIRST_HALF",
        halfElapsedSec: 0,
        timerRunning: false,
        wallClockPlay: true,
      }),
    ).toBe(false);
  });

  it("houdt niet midden in de helft", () => {
    expect(
      periodStartHoldsFullScoreboard({
        matchStatus: "FIRST_HALF",
        halfElapsedSec: 120,
        timerRunning: false,
      }),
    ).toBe(false);
  });
});

describe("oneOffMediaHoldMs", () => {
  it("houdt een beeld de catalogustijd", () => {
    expect(oneOffMediaHoldMs({ type: "IMAGE", durationSec: 8 })).toBe(8000);
  });

  it("geeft video extra marge als ended uitblijft", () => {
    expect(oneOffMediaHoldMs({ type: "VIDEO", durationSec: 15 })).toBe(15 * 1500 + 4000);
  });
});

describe("terug naar de vorige schermmodus", () => {
  it("gaat na de spelerintro of een clip terug naar wat er stond", () => {
    expect(displayModeToResume("SPONSOR_ROTATION", "MATCH")).toBe("SPONSOR_ROTATION");
    expect(displayModeToResume("MATCH", "SPONSOR_ROTATION")).toBe("MATCH");
    expect(displayModeToResume("IDLE", "MATCH")).toBe("IDLE");
  });

  it("valt terug op het programma als er zelf iets tijdelijks stond", () => {
    expect(displayModeToResume("GOAL", "SPONSOR_ROTATION")).toBe("SPONSOR_ROTATION");
    expect(displayModeToResume("PLAYER_INTRO", "MATCH")).toBe("MATCH");
    expect(displayModeToResume(undefined, "SPONSOR_ROTATION")).toBe("SPONSOR_ROTATION");
  });
});

describe("displayModeAfterStatusChange", () => {
  it("laat de keuze scorebord of scorebord + sponsors staan bij elke fase", () => {
    for (const status of ["PREMATCH", "FIRST_HALF", "HALF_TIME", "SECOND_HALF", "FULL_TIME", "POST_MATCH"]) {
      expect(displayModeAfterStatusChange("SPONSOR_ROTATION", status, false)).toBe("SPONSOR_ROTATION");
      expect(displayModeAfterStatusChange("MATCH", status, true)).toBe("MATCH");
    }
  });

  it("brengt vanuit een ander beeld het scorebord terug zoals voorheen", () => {
    expect(displayModeAfterStatusChange("SPONSOR", "FIRST_HALF", true)).toBe("SPONSOR_ROTATION");
    expect(displayModeAfterStatusChange("LINEUP", "SECOND_HALF", false)).toBe("MATCH");
    expect(displayModeAfterStatusChange("IDLE", "HALF_TIME", true)).toBe("MATCH");
  });
});
