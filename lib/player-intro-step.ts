/**
 * Eén stap in de spelersintro, met de hand of automatisch.
 *
 * Na de laatste speler is de intro afgelopen: het scherm gaat dan terug naar wat er vóór de
 * intro stond. "Vorige" op de eerste speler blijft op de eerste staan. Zo springt de intro nooit
 * rond naar het begin van de lijst.
 */
export type PlayerIntroStep = { kind: "player"; index: number } | { kind: "end" };

export function playerIntroStep(currentIndex: number, count: number, dir: -1 | 1): PlayerIntroStep | null {
  if (count <= 0) return null;
  if (currentIndex < 0) return { kind: "player", index: 0 };
  if (dir === 1) {
    return currentIndex + 1 >= count ? { kind: "end" } : { kind: "player", index: currentIndex + 1 };
  }
  return { kind: "player", index: Math.max(0, Math.min(count - 1, currentIndex - 1)) };
}

/** Staat de laatste speler op het scherm? Dan sluit "Volgende" de intro af. */
export function isLastIntroPlayer(currentIndex: number, count: number): boolean {
  return count > 0 && currentIndex === count - 1;
}
