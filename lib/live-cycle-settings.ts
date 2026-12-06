/** Seconden scorebord- vs. sponsorfase per wedstrijdfase (modus “Sponsors (Live)”). */

export type LiveCyclePhasing = {
  firstHalfScoreboardSec: number;
  firstHalfSponsorSec: number;
  halftimeScoreboardSec: number;
  halftimeSponsorSec: number;
  secondHalfScoreboardSec: number;
  secondHalfSponsorSec: number;
};

export const DEFAULT_LIVE_CYCLE_PHASING: LiveCyclePhasing = {
  firstHalfScoreboardSec: 45,
  firstHalfSponsorSec: 15,
  halftimeScoreboardSec: 30,
  halftimeSponsorSec: 15,
  secondHalfScoreboardSec: 45,
  secondHalfSponsorSec: 15,
};

export function liveCyclePhasingFromSettings(
  s: Partial<LiveCyclePhasing> | null | undefined,
): LiveCyclePhasing {
  const d = DEFAULT_LIVE_CYCLE_PHASING;
  const n = (v: unknown, fallback: number) =>
    typeof v === "number" && Number.isFinite(v) ? v : fallback;
  return {
    firstHalfScoreboardSec: n(s?.firstHalfScoreboardSec, d.firstHalfScoreboardSec),
    firstHalfSponsorSec: n(s?.firstHalfSponsorSec, d.firstHalfSponsorSec),
    halftimeScoreboardSec: n(s?.halftimeScoreboardSec, d.halftimeScoreboardSec),
    halftimeSponsorSec: n(s?.halftimeSponsorSec, d.halftimeSponsorSec),
    secondHalfScoreboardSec: n(s?.secondHalfScoreboardSec, d.secondHalfScoreboardSec),
    secondHalfSponsorSec: n(s?.secondHalfSponsorSec, d.secondHalfSponsorSec),
  };
}

/** Tijden voor de huidige wedstrijdstatus (verlenging = zelfde als 2e helft). */
export function cycleSecondsForStatus(
  status: string | undefined,
  p: LiveCyclePhasing,
): { sb: number; sp: number } {
  if (status === "HALF_TIME") {
    return { sb: p.halftimeScoreboardSec, sp: p.halftimeSponsorSec };
  }
  if (status === "SECOND_HALF" || status === "EXTRA_TIME") {
    return { sb: p.secondHalfScoreboardSec, sp: p.secondHalfSponsorSec };
  }
  return { sb: p.firstHalfScoreboardSec, sp: p.firstHalfSponsorSec };
}

export function minScoreboardSecForLiveCycle(status: string | undefined): number {
  return status === "HALF_TIME" ? 0 : 5;
}

/** Actieve speelhelft (incl. verlenging): sponsoren lopen via sponsorbudgetten, niet handmatig “één clip”. */
export function isLivePlayingMatchStatus(status: string | undefined): boolean {
  return (
    status === "FIRST_HALF" ||
    status === "SECOND_HALF" ||
    status === "EXTRA_TIME"
  );
}

/** Automatische reclame/rundown mag een expliciete keuze voor alleen scorebord niet overschrijven. */
export function automaticSponsorMediaAllowed(mode: string): boolean {
  return mode === "SPONSOR_ROTATION";
}

/**
 * Mag de rundown/geplande media een clip starten of laten doorlopen?
 * «Alleen scorebord» (MATCH) is altijd uit, ook bij volleybal zonder wedstrijdklok.
 * Rust-overlay (HALFTIME) mag een lopende wandklok-cue houden, maar alleen als het scherm
 * echt in rust-modus staat — niet als de operator MATCH heeft gekozen.
 */
export function scheduledCueLiveProgramActive(
  mode: string,
  holdLiveWallOnBreak = false,
): boolean {
  return automaticSponsorMediaAllowed(mode) || (holdLiveWallOnBreak && mode === "HALFTIME");
}

/** Operatorvoorkeur «Scorebord + sponsors» vs. alleen scorebord. */
export function preferredLiveDisplayMode(
  preferSponsorRotation: boolean | number | null | undefined,
): "MATCH" | "SPONSOR_ROTATION" {
  return preferSponsorRotation === false || preferSponsorRotation === 0 ? "MATCH" : "SPONSOR_ROTATION";
}

/**
 * Schermmodus na een faseknop (voor, 1e helft, rust, ...). Staat het scherm op «Scorebord» of
 * «Scorebord + sponsors», dan blijft die keuze staan: een fasewissel schakelt niet zelf tussen die
 * twee, anders stopt bv. de sponsorronde bij de rust. Toont het scherm iets anders (een clip,
 * opstelling, presentatie, ...), dan komt het scorebord terug zoals voorheen.
 */
export function displayModeAfterStatusChange(
  currentMode: string,
  status: string,
  preferSponsorRotation: boolean | number | null | undefined,
): "MATCH" | "SPONSOR_ROTATION" {
  if (currentMode === "MATCH" || currentMode === "SPONSOR_ROTATION") return currentMode;
  return isLivePlayingMatchStatus(status) ? preferredLiveDisplayMode(preferSponsorRotation) : "MATCH";
}

/** Wat het display toont als een eenmalige clip stopt of blackout afloopt. */
export function programmedDisplayMode(opts: {
  matchStatus?: string | null;
  automaticSponsorsAllowed?: boolean;
  preferSponsorRotation?: boolean | number | null;
}): "IDLE" | "MATCH" | "SPONSOR_ROTATION" {
  if (!opts.matchStatus) return "IDLE";
  if (!(opts.automaticSponsorsAllowed ?? true)) return "MATCH";
  return preferredLiveDisplayMode(opts.preferSponsorRotation ?? true);
}

/**
 * Naar welke modus het scherm terugkeert na iets tijdelijks (een clip met de hand, de spelerintro):
 * de modus die er stond, als dat een gewone schermkeuze was (alleen scorebord, scorebord met sponsors,
 * leeg). Stond er zelf iets tijdelijks, dan wat het programma voor deze fase voorschrijft.
 */
export function displayModeToResume(
  currentMode: string | null | undefined,
  programmed: "IDLE" | "MATCH" | "SPONSOR_ROTATION",
): "IDLE" | "MATCH" | "SPONSOR_ROTATION" {
  return currentMode === "MATCH" || currentMode === "SPONSOR_ROTATION" || currentMode === "IDLE"
    ? currentMode
    : programmed;
}

/**
 * Stilstaande klok aan het begin van een speelhelft: volledig scorebord, geen sponsorclips
 * tot de operator op Start drukt.
 */
export function periodStartHoldsFullScoreboard(opts: {
  matchStatus?: string | null;
  halfElapsedSec: number;
  timerRunning: boolean;
  /** Volleybal e.d.: set starten ís de start, geen aparte wedstrijdklok. */
  wallClockPlay?: boolean;
}): boolean {
  if (opts.wallClockPlay) return false;
  if (!isLivePlayingMatchStatus(opts.matchStatus ?? undefined)) return false;
  if (opts.timerRunning) return false;
  return opts.halfElapsedSec < 0.75;
}

/** Max. tijd dat een eenmalige clip op het scherm mag blijven (eind + hang-vangnet). */
export function oneOffMediaHoldMs(media: {
  type: string;
  durationSec?: number | null;
}): number {
  const sec = Number(media.durationSec);
  const catalog = Number.isFinite(sec) && sec > 0 ? sec : media.type === "VIDEO" ? 30 : 8;
  if (media.type === "IMAGE") return Math.max(2000, catalog * 1000);
  return Math.max(8000, Math.round(catalog * 1500) + 4000);
}
