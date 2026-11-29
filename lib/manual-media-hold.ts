/**
 * Hoe lang een losse clip (snelle mediaknop) op het scherm blijft:
 * - "once": één keer afspelen en terug naar waar het scherm stond (zoals altijd);
 * - "loop": herhalen tot de operator "Stop media" kiest;
 * - "timed": herhalen tot de gekozen tijd om is, dan terug.
 */
export type ManualMediaHoldChoice =
  | { kind: "once" }
  | { kind: "loop" }
  | { kind: "timed"; minutes: number };

/** Langste tijd die een operator kan kiezen: vier uur. */
export const MAX_MANUAL_MEDIA_HOLD_MINUTES = 240;

export function clampManualMediaHoldMinutes(value: number): number {
  if (!Number.isFinite(value)) return 1;
  return Math.min(MAX_MANUAL_MEDIA_HOLD_MINUTES, Math.max(0.5, Math.round(value * 2) / 2));
}

/** Wat de regie meestuurt: null = één keer, 0 = tot stop, anders seconden. */
export function manualMediaHoldSeconds(choice: ManualMediaHoldChoice): number | null {
  if (choice.kind === "once") return null;
  if (choice.kind === "loop") return 0;
  return Math.round(clampManualMediaHoldMinutes(choice.minutes) * 60);
}

/**
 * De velden van de schermstand voor een nieuwe modus. Alleen een losse clip (SPONSOR met media)
 * kan blijven staan; elke andere modus wist het weer.
 */
export function manualMediaHoldPatch(
  mode: string,
  activeMediaId: string | null | undefined,
  holdSec: number | null | undefined,
  nowMs: number,
): { activeMediaLoop: boolean; activeMediaUntilMs: number | null } {
  if (mode !== "SPONSOR" || !activeMediaId || holdSec == null || !Number.isFinite(holdSec) || holdSec < 0) {
    return { activeMediaLoop: false, activeMediaUntilMs: null };
  }
  const sec = Math.floor(holdSec);
  return { activeMediaLoop: true, activeMediaUntilMs: sec > 0 ? nowMs + sec * 1000 : null };
}

export function parseManualMediaHoldChoice(raw: unknown): ManualMediaHoldChoice {
  if (raw && typeof raw === "object") {
    const value = raw as { kind?: unknown; minutes?: unknown };
    if (value.kind === "loop") return { kind: "loop" };
    if (value.kind === "timed" && typeof value.minutes === "number") {
      return { kind: "timed", minutes: clampManualMediaHoldMinutes(value.minutes) };
    }
  }
  return { kind: "once" };
}
