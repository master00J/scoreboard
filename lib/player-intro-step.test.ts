import { describe, expect, it } from "vitest";
import { isLastIntroPlayer, playerIntroStep } from "./player-intro-step";

describe("playerIntroStep", () => {
  it("gaat met Volgende naar de volgende speler", () => {
    expect(playerIntroStep(0, 11, 1)).toEqual({ kind: "player", index: 1 });
    expect(playerIntroStep(9, 11, 1)).toEqual({ kind: "player", index: 10 });
  });

  it("sluit de intro af na de laatste speler in plaats van terug te springen naar de eerste", () => {
    expect(playerIntroStep(10, 11, 1)).toEqual({ kind: "end" });
    expect(playerIntroStep(0, 1, 1)).toEqual({ kind: "end" });
  });

  it("blijft met Vorige op de eerste speler staan", () => {
    expect(playerIntroStep(0, 11, -1)).toEqual({ kind: "player", index: 0 });
    expect(playerIntroStep(5, 11, -1)).toEqual({ kind: "player", index: 4 });
  });

  it("begint bij de eerste speler als er nog niemand op het scherm staat", () => {
    expect(playerIntroStep(-1, 11, 1)).toEqual({ kind: "player", index: 0 });
    expect(playerIntroStep(-1, 11, -1)).toEqual({ kind: "player", index: 0 });
  });

  it("doet niets zonder spelers", () => {
    expect(playerIntroStep(0, 0, 1)).toBeNull();
  });
});

describe("isLastIntroPlayer", () => {
  it("herkent de laatste speler", () => {
    expect(isLastIntroPlayer(10, 11)).toBe(true);
    expect(isLastIntroPlayer(9, 11)).toBe(false);
    expect(isLastIntroPlayer(-1, 11)).toBe(false);
    expect(isLastIntroPlayer(0, 0)).toBe(false);
  });
});
