/**
 * Presentatie: het stadionscherm speelt alleen media uit de afspeellijst `PRESENTATION`, zonder
 * scorebord. De volgorde staat in die afspeellijst; wat nu op het scherm staat in
 * `DisplayState.presentationItemId`.
 */

export const PRESENTATION_SLOT = "PRESENTATION" as const;

export type PresentationDirection = "next" | "prev";

/**
 * Het item na (of voor) het huidige. `null` betekent zwart: de lijst is leeg, of de presentatie
 * is aan het einde en herhaalt niet.
 *
 * - Staat er niets (of een item dat niet meer in de lijst zit), dan begint Volgende bij het eerste.
 * - Vorige op het eerste item blijft op het eerste, tenzij de lijst herhaalt.
 */
export function presentationStep(
  itemIds: readonly string[],
  currentId: string | null | undefined,
  direction: PresentationDirection,
  loop: boolean,
): string | null {
  if (itemIds.length === 0) return null;
  const index = currentId ? itemIds.indexOf(currentId) : -1;
  if (index < 0) return direction === "next" ? itemIds[0] : itemIds[itemIds.length - 1];
  if (direction === "next") {
    if (index + 1 < itemIds.length) return itemIds[index + 1];
    return loop ? itemIds[0] : null;
  }
  if (index > 0) return itemIds[index - 1];
  return loop ? itemIds[itemIds.length - 1] : itemIds[0];
}

/** Hoe lang een foto blijft staan: de eigen duur in de presentatie, anders die van het bestand. */
export function presentationImageSeconds(item: {
  durationOverrideSec?: number | null;
  media: { durationSec: number };
}): number {
  const raw = item.durationOverrideSec ?? item.media.durationSec;
  return Number.isFinite(raw) && raw > 0 ? Math.min(raw, 86_400) : 10;
}
