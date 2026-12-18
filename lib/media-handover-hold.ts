/**
 * Overgang tussen twee sponsorclips: het laatste beeld blijft staan tot de volgende clip echt op
 * het scherm staat.
 *
 * Tussen twee clips heeft de speler even niets te tonen: hij wacht op het rooster voor de
 * volgende clip, of die is nog aan het laden. In de rust ligt het volledige scorebord vlak
 * onder de sponsorlaag, dus elk moment zonder beeld is een scorebordflits. Daarom blijft het
 * laatste beeld (een afbeelding zelf, of het laatste frame van een video) staan, hooguit
 * `MEDIA_HANDOVER_HOLD_MS`. Zo kan een stilstaand beeld nooit blijven hangen.
 */
export const MEDIA_HANDOVER_HOLD_MS = 1500;

/** Wat er laatst op het scherm stond. */
export type ShownPicture = {
  /** Sleutel van de vertoning (zelfde als de React-key van de clip). */
  key: string;
  type: "IMAGE" | "VIDEO";
  /** Afbeelding: haar adres. Video: het laatste frame, pas bekend als de video eindigt. */
  src: string | null;
  /** Video: wanneer ze eindigde. */
  endedAtMs: number | null;
};

/**
 * Welk beeld blijft staan nu de speler van `prev` overgaat naar `nextKey` (null: even niets)?
 *
 * Alleen als het rooster nog een sponsor aanwijst (`holdAllowed`): begint er een scorebordpauze,
 * dan verschijnt het scorebord meteen, zoals voorheen. Een video die niet net eindigde (bv.
 * onderbroken) laat geen beeld achter.
 */
export function mediaHandoverHoldSrc(
  prev: ShownPicture | null,
  nextKey: string | null,
  nowMs: number,
  holdAllowed: boolean,
): string | null {
  if (!holdAllowed || !prev || prev.key === nextKey) return null;
  if (prev.type === "VIDEO") {
    if (prev.endedAtMs == null || nowMs - prev.endedAtMs > MEDIA_HANDOVER_HOLD_MS) return null;
  }
  return prev.src;
}
