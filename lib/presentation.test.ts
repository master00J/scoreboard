import { describe, expect, it } from "vitest";
import {
  isPresentationSlot,
  normalizePresentationListName,
  normalizePresentationTransition,
  presentationImageSeconds,
  presentationListSlot,
  presentationStep,
  presentationTransitionMs,
  sortPresentationLists,
} from "./presentation";

describe("presentatielijsten", () => {
  it("herkent de eerste lijst en extra lijsten, geen andere afspeellijsten", () => {
    expect(isPresentationSlot("PRESENTATION")).toBe(true);
    expect(isPresentationSlot(presentationListSlot("ab-12_cd"))).toBe(true);
    expect(presentationListSlot("ab-12_cd")).toBe("PRESENTATION-ab12cd");
    expect(isPresentationSlot("PRESENTATION-")).toBe(false);
    expect(isPresentationSlot("HALFTIME")).toBe(false);
    expect(isPresentationSlot(null)).toBe(false);
  });

  it("zet de eerste lijst vooraan en de rest op naam", () => {
    const lists = [
      { slot: "PRESENTATION-b", name: "Rust 10" },
      { slot: "GOAL", name: "Doelpunt" },
      { slot: "PRESENTATION-a", name: "rust 2" },
      { slot: "PRESENTATION", name: "Presentation" },
    ];
    expect(sortPresentationLists(lists).map((l) => l.slot)).toEqual(["PRESENTATION", "PRESENTATION-a", "PRESENTATION-b"]);
  });

  it("maakt een naam netjes en weigert een lege naam", () => {
    expect(normalizePresentationListName("  Voor   de match ")).toBe("Voor de match");
    expect(normalizePresentationListName("   ")).toBeNull();
    expect(normalizePresentationListName("x".repeat(80))).toHaveLength(60);
  });
});

describe("overgang", () => {
  it("valt terug op vervagen bij een onbekende overgang", () => {
    expect(normalizePresentationTransition("slide")).toBe("slide");
    expect(normalizePresentationTransition("wipe")).toBe("fade");
    expect(normalizePresentationTransition(null)).toBe("fade");
  });

  it("houdt de duur tussen 100 en 5000 ms, en geen overgang duurt 0", () => {
    expect(presentationTransitionMs("fade", 800)).toBe(800);
    expect(presentationTransitionMs("fade", 20)).toBe(100);
    expect(presentationTransitionMs("zoom", 99_999)).toBe(5000);
    expect(presentationTransitionMs("black", undefined)).toBe(800);
    expect(presentationTransitionMs("none", 800)).toBe(0);
  });
});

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
