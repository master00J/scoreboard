import { describe, expect, it } from "vitest";
import { presentationImageSeconds, presentationStep } from "./presentation";

const ids = ["a", "b", "c"];

describe("presentationStep", () => {
  it("gaat naar het volgende en vorige item", () => {
    expect(presentationStep(ids, "a", "next", false)).toBe("b");
    expect(presentationStep(ids, "c", "prev", false)).toBe("b");
  });

  it("begint bij het eerste item als er niets op het scherm staat", () => {
    expect(presentationStep(ids, null, "next", false)).toBe("a");
    expect(presentationStep(ids, "weg", "next", true)).toBe("a");
  });

  it("wordt zwart na het laatste item, of begint opnieuw bij herhalen", () => {
    expect(presentationStep(ids, "c", "next", false)).toBeNull();
    expect(presentationStep(ids, "c", "next", true)).toBe("a");
  });

  it("blijft bij Vorige op het eerste item, of springt naar het laatste bij herhalen", () => {
    expect(presentationStep(ids, "a", "prev", false)).toBe("a");
    expect(presentationStep(ids, "a", "prev", true)).toBe("c");
  });

  it("geeft zwart bij een lege lijst", () => {
    expect(presentationStep([], null, "next", true)).toBeNull();
    expect(presentationStep([], "a", "prev", true)).toBeNull();
  });

  it("herhaalt één item door hetzelfde item opnieuw te geven", () => {
    expect(presentationStep(["a"], "a", "next", true)).toBe("a");
  });
});

describe("presentationImageSeconds", () => {
  it("gebruikt de eigen duur in de presentatie, anders die van het bestand", () => {
    expect(presentationImageSeconds({ durationOverrideSec: 25, media: { durationSec: 10 } })).toBe(25);
    expect(presentationImageSeconds({ durationOverrideSec: null, media: { durationSec: 8 } })).toBe(8);
    expect(presentationImageSeconds({ media: { durationSec: 0 } })).toBe(10);
  });
});
