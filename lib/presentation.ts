/**
 * Presentatie: het stadionscherm speelt alleen media uit een presentatielijst, zonder scorebord.
 * Elke lijst is een afspeellijst: de eerste heeft slot `PRESENTATION`, extra lijsten
 * `PRESENTATION-<id>`. Welke lijst speelt staat in `DisplayState.presentationPlaylistId`
 * (leeg = de eerste), wat nu op het scherm staat in `DisplayState.presentationItemId`.
 */

export const PRESENTATION_SLOT = "PRESENTATION" as const;
const EXTRA_LIST_PREFIX = `${PRESENTATION_SLOT}-`;

/** Of een afspeellijst een presentatielijst is (de eerste of een extra lijst). */
export function isPresentationSlot(slot: string | null | undefined): boolean {
  if (slot === PRESENTATION_SLOT) return true;
  return typeof slot === "string" && slot.startsWith(EXTRA_LIST_PREFIX) && slot.length > EXTRA_LIST_PREFIX.length;
}

/** Slot voor een nieuwe extra lijst; alleen letters en cijfers, zodat het in een URL past. */
export function presentationListSlot(id: string): string {
  return `${EXTRA_LIST_PREFIX}${id.replace(/[^A-Za-z0-9]/g, "")}`;
}

/** Presentatielijsten in een vaste volgorde: de eerste lijst, dan de rest op naam. */
export function sortPresentationLists<T extends { slot: string; name: string }>(lists: readonly T[]): T[] {
  return lists
    .filter((list) => isPresentationSlot(list.slot))
    .sort((a, b) => {
      if (a.slot === PRESENTATION_SLOT) return -1;
      if (b.slot === PRESENTATION_SLOT) return 1;
      return (
        a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: "base" }) || a.slot.localeCompare(b.slot)
      );
    });
}

/** Naam van een lijst: spaties samengevoegd, max. 60 tekens. Leeg geeft null. */
export function normalizePresentationListName(raw: string): string | null {
  const name = raw.replace(/\s+/g, " ").trim().slice(0, 60);
  return name ? name : null;
}

/** Overgang tussen twee items op het scherm. */
export const PRESENTATION_TRANSITIONS = ["none", "fade", "black", "slide", "zoom"] as const;
export type PresentationTransition = (typeof PRESENTATION_TRANSITIONS)[number];
export const DEFAULT_PRESENTATION_TRANSITION: PresentationTransition = "fade";
export const DEFAULT_PRESENTATION_TRANSITION_MS = 800;
export const MIN_PRESENTATION_TRANSITION_MS = 100;
export const MAX_PRESENTATION_TRANSITION_MS = 5000;

/** Een onbekende waarde (bv. uit een nieuwere versie) wordt de standaard. */
export function normalizePresentationTransition(value: string | null | undefined): PresentationTransition {
  return (PRESENTATION_TRANSITIONS as readonly string[]).includes(value ?? "")
    ? (value as PresentationTransition)
    : DEFAULT_PRESENTATION_TRANSITION;
}

/** Duur van de overgang in ms, tussen 100 en 5000; `none` duurt altijd 0. */
export function presentationTransitionMs(transition: PresentationTransition, ms: number | null | undefined): number {
  if (transition === "none") return 0;
  const raw = typeof ms === "number" && Number.isFinite(ms) ? Math.round(ms) : DEFAULT_PRESENTATION_TRANSITION_MS;
  return Math.min(MAX_PRESENTATION_TRANSITION_MS, Math.max(MIN_PRESENTATION_TRANSITION_MS, raw));
}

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
