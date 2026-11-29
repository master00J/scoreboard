/** Opgeslagen in AppSettings.scoreboardThemeJson (merge met defaults). */

import { CLUB_BRAND } from "./club-brand";
import {
  elementsFromFullSlots,
  elementsFromSlots,
  isClassicElementId,
  normalizeBox,
  normalizeElements,
  slotsFromElements,
  type ElementSurface,
  type LayoutElement,
  type LayoutElements,
  type LayoutRule,
} from "./scoreboard-elements";

export type LeftStripSegment = "home" | "timer" | "away";

export type ScoreboardLayoutMode = "auto" | "custom" | "left-l" | "full" | "bottom-strip";

export type FullSlotId = "home" | "homeScore" | "away" | "awayScore" | "clock" | "shotClock";
export type LayoutSlotId = FullSlotId | "sponsor";

/** Positie op het LED-canvas, in procent (0–100). Onafhankelijk van resolutie. */
export type LayoutSlot = { x: number; y: number; w: number; h: number };

export type ScoreboardSlots = Record<LayoutSlotId, LayoutSlot>;
export type FullScoreboardSlots = Record<FullSlotId, LayoutSlot>;

export const LAYOUT_SLOT_IDS: LayoutSlotId[] = [
  "home",
  "homeScore",
  "away",
  "awayScore",
  "clock",
  "shotClock",
  "sponsor",
];
export const FULL_SLOT_IDS: FullSlotId[] = ["home", "homeScore", "away", "awayScore", "clock", "shotClock"];

/**
 * Op een 16:9-LED-canvas is een vak 16:9 wanneer breedte% === hoogte%.
 * Grootste 16:9-rechthoek die in `area` past, gecentreerd.
 */
export const SCOREBOARD_CANVAS_W = 1920;
export const SCOREBOARD_CANVAS_H = 1080;

/**
 * Onderbalk zodat het contentvlak (1920−links) × (1080−onder) exact 16:9 is.
 * Video vult dat vak dan zonder extra letterbox.
 */
export function bottomBarForSixteenByNine(leftBarWidthPx: number): number {
  const left = clamp(Math.round(leftBarWidthPx), 180, 520);
  return clamp(Math.round((left * SCOREBOARD_CANVAS_H) / SCOREBOARD_CANVAS_W), 120, 600);
}

/** True als het gereserveerde contentvlak (binnen afronding) 16:9 is. */
export function reservedContentIsSixteenByNine(leftBarWidthPx: number, bottomBarHeightPx: number): boolean {
  const w = SCOREBOARD_CANVAS_W - leftBarWidthPx;
  const h = SCOREBOARD_CANVAS_H - bottomBarHeightPx;
  if (w <= 0 || h <= 0) return false;
  return Math.abs(w / h - 16 / 9) < 0.02;
}

export function largestSixteenByNineSlot(area: LayoutSlot): LayoutSlot {
  const side = Math.min(area.w, area.h);
  return {
    x: area.x + (area.w - side) / 2,
    y: area.y + (area.h - side) / 2,
    w: side,
    h: side,
  };
}

export function slotIsSixteenByNine(slot: LayoutSlot): boolean {
  return slot.w === slot.h;
}

export const DEFAULT_SLOTS: ScoreboardSlots = {
  home: { x: 2, y: 6, w: 18, h: 28 },
  homeScore: { x: 2, y: 35, w: 18, h: 12 },
  clock: { x: 38, y: 4, w: 24, h: 20 },
  shotClock: { x: 63, y: 4, w: 16, h: 20 },
  away: { x: 80, y: 6, w: 18, h: 28 },
  awayScore: { x: 80, y: 35, w: 18, h: 12 },
  sponsor: { x: 22, y: 26, w: 56, h: 56 },
};

/** Standaardpositie van het volledige scorebord (geen sponsorvak). */
export const DEFAULT_FULL_SLOTS: FullScoreboardSlots = {
  home: { x: 5, y: 14, w: 26, h: 44 },
  homeScore: { x: 5, y: 60, w: 26, h: 16 },
  clock: { x: 34, y: 22, w: 32, h: 56 },
  shotClock: { x: 34, y: 80, w: 32, h: 16 },
  away: { x: 69, y: 14, w: 26, h: 44 },
  awayScore: { x: 69, y: 60, w: 26, h: 16 },
};

/**
 * Livestream tijdens het spel: een scorebalk linksboven zoals op tv, de sponsorplaat rechtsboven.
 * Het canvas is altijd 1920×1080, dus een vak met w = h is 16:9.
 */
export const DEFAULT_STREAM_SLOTS: ScoreboardSlots = {
  home: { x: 2, y: 4, w: 4.5, h: 8 },
  homeScore: { x: 6.8, y: 4, w: 5, h: 8 },
  clock: { x: 12, y: 4, w: 9, h: 8 },
  awayScore: { x: 21.2, y: 4, w: 5, h: 8 },
  away: { x: 26.5, y: 4, w: 4.5, h: 8 },
  shotClock: { x: 31.3, y: 4, w: 5, h: 8 },
  sponsor: { x: 78, y: 4, w: 20, h: 20 },
};

/** Livestream in de pauze: stand groot in beeld, sponsorplaat eronder. */
export const DEFAULT_STREAM_BREAK_SLOTS: ScoreboardSlots = {
  home: { x: 12, y: 18, w: 18, h: 32 },
  homeScore: { x: 12, y: 52, w: 18, h: 16 },
  clock: { x: 38, y: 26, w: 24, h: 18 },
  shotClock: { x: 42, y: 46, w: 16, h: 8 },
  away: { x: 70, y: 18, w: 18, h: 32 },
  awayScore: { x: 70, y: 52, w: 18, h: 16 },
  sponsor: { x: 36, y: 58, w: 28, h: 28 },
};

/** Donkere vlakken achter score en klok: op camerabeeld is witte tekst anders niet te lezen. */
const STREAM_PLATE = "rgba(8,12,20,0.72)";

function defaultStreamElements(slots: ScoreboardSlots): LayoutElement[] {
  return elementsFromSlots(slots).map((element) =>
    element.type === "media" ? element : { ...element, style: { background: STREAM_PLATE } },
  );
}

export function defaultStreamSurfaceElements(surface: "stream" | "streamBreak"): LayoutElement[] {
  return defaultStreamElements(surface === "stream" ? DEFAULT_STREAM_SLOTS : DEFAULT_STREAM_BREAK_SLOTS);
}

export const SLOT_PRESETS: { id: string; slots: ScoreboardSlots }[] = [
  { id: "overlay", slots: DEFAULT_SLOTS },
  {
    id: "leftBar",
    slots: {
      home: { x: 0, y: 0, w: 16, h: 24 },
      homeScore: { x: 0, y: 24, w: 16, h: 12 },
      clock: { x: 0, y: 36, w: 16, h: 12 },
      shotClock: { x: 0, y: 48, w: 16, h: 10 },
      away: { x: 0, y: 58, w: 16, h: 26 },
      awayScore: { x: 0, y: 84, w: 16, h: 16 },
      sponsor: largestSixteenByNineSlot({ x: 16, y: 0, w: 84, h: 100 }),
    },
  },
  {
    id: "topBar",
    slots: {
      home: { x: 0, y: 0, w: 16, h: 18 },
      homeScore: { x: 16, y: 0, w: 12, h: 18 },
      clock: { x: 28, y: 0, w: 18, h: 18 },
      shotClock: { x: 46, y: 0, w: 16, h: 18 },
      awayScore: { x: 72, y: 0, w: 12, h: 18 },
      away: { x: 84, y: 0, w: 16, h: 18 },
      sponsor: largestSixteenByNineSlot({ x: 0, y: 18, w: 100, h: 82 }),
    },
  },
  {
    id: "bottomBar",
    slots: {
      sponsor: largestSixteenByNineSlot({ x: 0, y: 0, w: 100, h: 78 }),
      home: { x: 0, y: 78, w: 16, h: 22 },
      homeScore: { x: 16, y: 78, w: 12, h: 22 },
      clock: { x: 28, y: 78, w: 18, h: 22 },
      shotClock: { x: 46, y: 78, w: 16, h: 22 },
      awayScore: { x: 72, y: 78, w: 12, h: 22 },
      away: { x: 84, y: 78, w: 16, h: 22 },
    },
  },
];

export type TeamStackOrder = "logo-name-score" | "name-logo-score" | "logo-score-name" | "score-name-logo";

export const SCOREBOARD_LAYOUT_MODES: ScoreboardLayoutMode[] = [
  "custom",
  "auto",
  "left-l",
  "full",
  "bottom-strip",
];

export const TEAM_STACK_ORDERS: TeamStackOrder[] = [
  "logo-name-score",
  "name-logo-score",
  "logo-score-name",
  "score-name-logo",
];

export type ScoreboardTheme = {
  /** Breedte linkse L-balk (px) */
  leftBarWidthPx?: number;
  /** Hoogte onderbalk (px); default = leftBarWidthPx */
  bottomBarHeightPx?: number;
  /** Frame: drie kleuren voor verticale gradient op balken */
  frameColorTop?: string;
  frameColorMid?: string;
  frameColorBot?: string;
  /** Achtergrond contentvlak (rechts) */
  contentAreaBg?: string;
  /** Fallbackbeeld voor alle scoreboard-layouts (leeg = uit). */
  scoreboardBackgroundPath?: string;
  /** Beeld achter het volledige 16:9-scorebord (leeg = alleen kleuren). */
  fullBackgroundPath?: string;
  /** Beeld op de L-balk tijdens de wedstrijd (leeg = frame-gradient). */
  leftFrameBackgroundPath?: string;
  /** CSS font-family stack */
  fontFamily?: string;
  /** Schaduw achter scores, klok en tekst. Uit voor een vlakke huisstijl zonder schaduw. */
  textShadows?: boolean;
  /**
   * Doorzichtige rand rond ploeglogo's wegsnijden, zodat het logo zijn vak vult. Staat standaard
   * uit (bestaande indelingen blijven gelijk), behalve in een clubbuild met eigen huisstijl.
   */
  trimLogos?: boolean;
  /** Breedte per cijfer van de klok, in em. Brede letters (zoals Zalando Sans Expanded) hebben meer nodig. */
  clockDigitEm?: number;
  /**
   * Gewone cijfers in plaats van tabelcijfers. Sommige lettertypes (zoals Zalando Sans Expanded) tekenen
   * de nul als tabelcijfer met een schuine streep.
   */
  plainDigits?: boolean;
  /** Volgorde blokken in linkerkolom */
  leftColumnOrder?: LeftStripSegment[];
  /** Linker L-layout */
  leftLogoPx?: number;
  leftScorePx?: number;
  leftTimerPx?: number;
  leftPeriodPx?: number;
  leftTimerBlockHeightPx?: number;
  /** Fullscreen scorebord */
  fullLogoPx?: number;
  fullScorePx?: number;
  fullTimerPx?: number;
  fullPeriodPx?: number;
  /** Vaste breedte middenkolom (timer + periode), px */
  fullCenterWidthPx?: number;
  /** Horizontale padding aan de teamzijden (px) */
  fullSidePaddingPx?: number;
  /** Verticale ruimte tussen logo, optionele naam en score (px) */
  fullTeamStackGapPx?: number;
  /** Ruimte tussen periode, klok en extratijd in het midden (px) */
  fullCenterStackGapPx?: number;
  /** Twee hex-cijfers (00–ff): alpha van de team-radialen op de achtergrond */
  fullTeamRadialAlphaHex?: string;
  fullShowPeriod?: boolean;
  fullShowAddedTime?: boolean;
  fullShowTeamNames?: boolean;
  fullTeamNamePx?: number;
  fullTeamNameUppercase?: boolean;
  /** Welk frame het stadionscherm gebruikt. auto = L naast sponsors, anders fullscreen. */
  layoutMode?: ScoreboardLayoutMode;
  /** Volgorde logo / naam / score op het fullscreen-scorebord. */
  fullTeamStackOrder?: TeamStackOrder;
  showLogos?: boolean;
  showScores?: boolean;
  showClock?: boolean;
  scoreColor?: string;
  teamNameColor?: string;
  /** Vrije plaatsing van thuis, uit, klok en sponsors (procenten). */
  slots?: ScoreboardSlots;
  /** Vrije plaatsing op het volledige scorebord (zonder sponsorvak). */
  fullSlots?: FullScoreboardSlots;
  /**
   * Alle elementen per vlak, in laagvolgorde. De klassieke vakken staan hier ook in; `slots` en
   * `fullSlots` volgen hun plek. Ontbreekt dit (oudere indeling), dan komen de elementen uit de vakken.
   */
  elements?: LayoutElements;
  /** Onderstrip (indien later gebruikt) */
  stripHeightPx?: number;
  stripLogoPx?: number;
  stripScorePx?: number;
  stripTimerPx?: number;
  stripPeriodPx?: number;
  timerRunningColor?: string;
  timerPausedColor?: string;
  /**
   * Als true: sponsorrotatie met budget start een nieuwe tellerronde zodra iedereen zijn quotum
   * heeft gehaald (doorlopende loop tot de fase wisselt). Zie ook playlist voor losse video-loops.
   */
  sponsorRepeatBudgetCycles?: boolean;
  /**
   * Welke opgeslagen indeling bij welke sport of fase hoort. Geen vormgeving: blijft staan als je
   * een andere indeling toepast. Lezen via `layoutRulesFromThemeJson`.
   */
  layoutRules?: LayoutRule[];
};

export type ResolvedScoreboardTheme = Required<
  Pick<
    ScoreboardTheme,
    | "leftBarWidthPx"
    | "bottomBarHeightPx"
    | "frameColorTop"
    | "frameColorMid"
    | "frameColorBot"
    | "contentAreaBg"
    | "scoreboardBackgroundPath"
    | "fullBackgroundPath"
    | "leftFrameBackgroundPath"
    | "fontFamily"
    | "textShadows"
    | "trimLogos"
    | "clockDigitEm"
    | "plainDigits"
    | "leftColumnOrder"
    | "leftLogoPx"
    | "leftScorePx"
    | "leftTimerPx"
    | "leftPeriodPx"
    | "leftTimerBlockHeightPx"
    | "fullLogoPx"
    | "fullScorePx"
    | "fullTimerPx"
    | "fullPeriodPx"
    | "fullCenterWidthPx"
    | "fullSidePaddingPx"
    | "fullTeamStackGapPx"
    | "fullCenterStackGapPx"
    | "fullTeamRadialAlphaHex"
    | "fullShowPeriod"
    | "fullShowAddedTime"
    | "fullShowTeamNames"
    | "fullTeamNamePx"
    | "fullTeamNameUppercase"
    | "layoutMode"
    | "fullTeamStackOrder"
    | "showLogos"
    | "showScores"
    | "showClock"
    | "scoreColor"
    | "teamNameColor"
    | "slots"
    | "fullSlots"
    | "elements"
    | "stripHeightPx"
    | "stripLogoPx"
    | "stripScorePx"
    | "stripTimerPx"
    | "stripPeriodPx"
    | "timerRunningColor"
    | "timerPausedColor"
  >
>;

const DEFAULT_ORDER: LeftStripSegment[] = ["home", "timer", "away"];

export const DEFAULT_SCOREBOARD_THEME: ResolvedScoreboardTheme = {
  leftBarWidthPx: 280,
  bottomBarHeightPx: 280,
  frameColorTop: "#dc2626",
  frameColorMid: "#b91c1c",
  frameColorBot: "#7f1d1d",
  contentAreaBg: "#050607",
  scoreboardBackgroundPath: "",
  fullBackgroundPath: "",
  leftFrameBackgroundPath: "",
  fontFamily:
    'ui-sans-serif, system-ui, -apple-system, "Segoe UI", Roboto, "Helvetica Neue", Arial, sans-serif',
  textShadows: true,
  trimLogos: false,
  clockDigitEm: 0.65,
  plainDigits: false,
  leftColumnOrder: [...DEFAULT_ORDER],
  leftLogoPx: 160,
  leftScorePx: 160,
  leftTimerPx: 58,
  leftPeriodPx: 15,
  leftTimerBlockHeightPx: 200,
  fullLogoPx: 320,
  fullScorePx: 200,
  fullTimerPx: 132,
  fullPeriodPx: 22,
  fullCenterWidthPx: 520,
  fullSidePaddingPx: 32,
  fullTeamStackGapPx: 24,
  fullCenterStackGapPx: 12,
  fullTeamRadialAlphaHex: "2a",
  fullShowPeriod: true,
  fullShowAddedTime: true,
  fullShowTeamNames: false,
  fullTeamNamePx: 28,
  fullTeamNameUppercase: true,
  layoutMode: "auto",
  fullTeamStackOrder: "logo-name-score",
  showLogos: true,
  showScores: true,
  showClock: true,
  scoreColor: "#ffffff",
  teamNameColor: "rgba(255,255,255,0.88)",
  slots: normalizeSlots(DEFAULT_SLOTS),
  fullSlots: DEFAULT_FULL_SLOTS,
  elements: {
    sponsor: elementsFromSlots(normalizeSlots(DEFAULT_SLOTS)),
    full: elementsFromFullSlots(DEFAULT_FULL_SLOTS),
    stream: defaultStreamElements(DEFAULT_STREAM_SLOTS),
    streamBreak: defaultStreamElements(DEFAULT_STREAM_BREAK_SLOTS),
  },
  stripHeightPx: 180,
  stripLogoPx: 120,
  stripScorePx: 120,
  stripTimerPx: 72,
  stripPeriodPx: 24,
  timerRunningColor: "#ffffff",
  timerPausedColor: "rgba(255,255,255,0.72)",
};

function clamp(n: number, lo: number, hi: number): number {
  return Math.min(hi, Math.max(lo, n));
}

function normalizeTeamRadialAlphaHex(raw: string | undefined, fallback: string): string {
  if (raw && /^[0-9a-fA-F]{2}$/.test(raw.trim())) return raw.trim().toLowerCase();
  return fallback;
}

function normalizeMediaPath(raw: unknown): string {
  if (typeof raw !== "string") return "";
  const trimmed = raw.trim();
  if (!trimmed || trimmed.length > 4096) return "";
  if (/[\r\n]/.test(trimmed)) return "";
  return trimmed;
}

function normalizeLayoutMode(raw: unknown): ScoreboardLayoutMode {
  if (raw === "left-l" || raw === "full" || raw === "bottom-strip" || raw === "auto" || raw === "custom") {
    return raw;
  }
  return "auto";
}

function clampPct(n: number, lo: number, hi: number): number {
  return Math.round(Math.min(hi, Math.max(lo, n)));
}

/** Plek van een vak op één decimaal (2 px op een scherm van 1920 breed), minstens 2 % groot. */
export function normalizeSlot(raw: Partial<LayoutSlot> | undefined, fallback: LayoutSlot): LayoutSlot {
  return normalizeBox(raw, fallback);
}

/**
 * Hele procenten, minstens 8 %: zo rekenden de oude frames (L-balk, onderstrip) hun vakken uit.
 * Blijft zo, zodat een bestaande L-balk in de editor op exact dezelfde plek uitkomt als voorheen.
 */
function wholeSlot(raw: LayoutSlot): LayoutSlot {
  const w = clampPct(raw.w, 8, 100);
  const h = clampPct(raw.h, 8, 100);
  return { x: clampPct(raw.x, 0, 100 - w), y: clampPct(raw.y, 0, 100 - h), w, h };
}

function wholeSlots(raw: ScoreboardSlots): ScoreboardSlots {
  return {
    home: wholeSlot(raw.home),
    homeScore: wholeSlot(raw.homeScore),
    away: wholeSlot(raw.away),
    awayScore: wholeSlot(raw.awayScore),
    clock: wholeSlot(raw.clock),
    shotClock: wholeSlot(raw.shotClock),
    sponsor: wholeSlot(raw.sponsor),
  };
}

/**
 * Oude thema's hadden logo+score in één vak. Splits dat in een logo-vak en een
 * score-vak eronder, zodat de cijfers onafhankelijk versleepbaar zijn.
 */
export function splitTeamSlot(slot: LayoutSlot): { logo: LayoutSlot; score: LayoutSlot } {
  const scoreH = clampPct(Math.round(slot.h * 0.3), 8, 40);
  const gap = slot.h >= scoreH + 9 ? 1 : 0;
  const logoH = slot.h - scoreH - gap;
  if (logoH < 8) {
    return {
      logo: slot,
      score: {
        x: slot.x,
        y: clampPct(slot.y + Math.max(0, slot.h - scoreH), 0, 100 - scoreH),
        w: slot.w,
        h: scoreH,
      },
    };
  }
  return {
    logo: { x: slot.x, y: slot.y, w: slot.w, h: logoH },
    score: { x: slot.x, y: slot.y + logoH + gap, w: slot.w, h: scoreH },
  };
}

function hasOwnSlot(raw: Partial<LayoutSlot> | undefined): boolean {
  return raw != null && typeof raw === "object";
}

function pairFrom(
  rawSlot: Partial<LayoutSlot> | undefined,
  rawScore: Partial<LayoutSlot> | undefined,
  defaultLogo: LayoutSlot,
  defaultScore: LayoutSlot,
): { logo: LayoutSlot; score: LayoutSlot } {
  if (hasOwnSlot(rawScore)) {
    return {
      logo: normalizeSlot(rawSlot, defaultLogo),
      score: normalizeSlot(rawScore, defaultScore),
    };
  }
  if (hasOwnSlot(rawSlot)) {
    return splitTeamSlot(normalizeSlot(rawSlot, defaultLogo));
  }
  return { logo: defaultLogo, score: defaultScore };
}

export function normalizeSlots(raw: Partial<ScoreboardSlots> | undefined): ScoreboardSlots {
  const home = pairFrom(raw?.home, raw?.homeScore, DEFAULT_SLOTS.home, DEFAULT_SLOTS.homeScore);
  const away = pairFrom(raw?.away, raw?.awayScore, DEFAULT_SLOTS.away, DEFAULT_SLOTS.awayScore);
  return {
    home: home.logo,
    homeScore: home.score,
    away: away.logo,
    awayScore: away.score,
    clock: normalizeSlot(raw?.clock, DEFAULT_SLOTS.clock),
    shotClock: normalizeSlot(raw?.shotClock, DEFAULT_SLOTS.shotClock),
    sponsor: normalizeSlot(raw?.sponsor, DEFAULT_SLOTS.sponsor),
  };
}

export function normalizeFullSlots(raw: Partial<FullScoreboardSlots> | undefined): FullScoreboardSlots {
  const home = pairFrom(raw?.home, raw?.homeScore, DEFAULT_FULL_SLOTS.home, DEFAULT_FULL_SLOTS.homeScore);
  const away = pairFrom(raw?.away, raw?.awayScore, DEFAULT_FULL_SLOTS.away, DEFAULT_FULL_SLOTS.awayScore);
  return {
    home: home.logo,
    homeScore: home.score,
    away: away.logo,
    awayScore: away.score,
    clock: normalizeSlot(raw?.clock, DEFAULT_FULL_SLOTS.clock),
    shotClock: normalizeSlot(raw?.shotClock, DEFAULT_FULL_SLOTS.shotClock),
  };
}

function pctOf(px: number, canvas: number): number {
  return (px / canvas) * 100;
}

/** Vrije vakken die een L-frame benaderen, zodat je die daarna kunt verslepen. */
export function slotsFromLeftFrame(leftBarWidthPx: number, bottomBarHeightPx: number): ScoreboardSlots {
  const leftW = Math.max(12, pctOf(leftBarWidthPx, SCOREBOARD_CANVAS_W));
  const botH = Math.max(10, pctOf(bottomBarHeightPx, SCOREBOARD_CANVAS_H));
  const colH = Math.max(30, 100 - botH);
  const homeH = colH * 0.36;
  const clockH = colH * 0.24;
  const home = splitTeamSlot({ x: 0, y: 0, w: leftW, h: homeH });
  const away = splitTeamSlot({
    x: 0,
    y: homeH + clockH,
    w: leftW,
    h: colH - homeH - clockH,
  });
  return wholeSlots({
    home: home.logo,
    homeScore: home.score,
    clock: { x: 0, y: homeH, w: leftW, h: Math.max(8, clockH * 0.58) },
    shotClock: {
      x: 0,
      y: homeH + Math.max(8, clockH * 0.58),
      w: leftW,
      h: Math.max(8, clockH - Math.max(8, clockH * 0.58)),
    },
    away: away.logo,
    awayScore: away.score,
    sponsor: largestSixteenByNineSlot({ x: leftW, y: 0, w: 100 - leftW, h: 100 - botH }),
  });
}

/** Vrije vakken die een onderstrip benaderen. */
export function slotsFromStrip(stripHeightPx: number): ScoreboardSlots {
  const h = Math.max(12, pctOf(stripHeightPx, SCOREBOARD_CANVAS_H));
  const y = 100 - h;
  return wholeSlots({
    sponsor: largestSixteenByNineSlot({ x: 0, y: 0, w: 100, h: 100 - h }),
    home: { x: 0, y, w: 16, h },
    homeScore: { x: 16, y, w: 12, h },
    clock: { x: 30, y, w: 16, h },
    shotClock: { x: 46, y, w: 14, h },
    awayScore: { x: 60, y, w: 12, h },
    away: { x: 76, y, w: 24, h },
  });
}

/**
 * Zet elk thema om naar sleepbare vakken. `auto` volgt de L-balk: zo staat het stadionscherm
 * tijdens een sponsorclip (logo's onder elkaar), niet de vrije overlay.
 */
export function slotsFromTheme(theme: Pick<ResolvedScoreboardTheme, "layoutMode" | "slots" | "leftBarWidthPx" | "bottomBarHeightPx" | "stripHeightPx">): ScoreboardSlots {
  if (theme.layoutMode === "left-l" || theme.layoutMode === "auto") {
    return slotsFromLeftFrame(theme.leftBarWidthPx, theme.bottomBarHeightPx);
  }
  if (theme.layoutMode === "bottom-strip") {
    return slotsFromStrip(theme.stripHeightPx);
  }
  return normalizeSlots(theme.slots);
}

/** Zelfde L-balk als het stadionscherm bij een sponsorclip (`auto`) of een vast L-frame. */
export function scoreboardEditorShowsLeftFrame(
  theme: Pick<ResolvedScoreboardTheme, "layoutMode">,
): boolean {
  return theme.layoutMode === "auto" || theme.layoutMode === "left-l";
}

function boxesClose(a: LayoutSlot, b: LayoutSlot, eps = 1.5): boolean {
  return (
    Math.abs(a.x - b.x) <= eps &&
    Math.abs(a.y - b.y) <= eps &&
    Math.abs(a.w - b.w) <= eps &&
    Math.abs(a.h - b.h) <= eps
  );
}

function sponsorElementsMatchSlots(
  elements: ResolvedScoreboardTheme["elements"]["sponsor"],
  slots: ScoreboardSlots,
): boolean {
  for (const id of LAYOUT_SLOT_IDS) {
    const el = elements.find((item) => item.id === id);
    if (!el || !boxesClose(el, slots[id])) return false;
  }
  return true;
}

/**
 * Vrije canvas-vakken die geen standaard overlay, L-balk of onderstrip zijn.
 * Clubs slaan die soms op met `layoutMode: auto`; de editor toont ze wel, het stadionscherm
 * negeerde ze tot nu toe.
 */
export function themeHasDesignedSponsorLayout(
  theme: Pick<
    ResolvedScoreboardTheme,
    "elements" | "leftBarWidthPx" | "bottomBarHeightPx" | "stripHeightPx"
  >,
): boolean {
  const sponsor = theme.elements.sponsor;
  if (!sponsor.length) return false;
  if (sponsor.some((el) => !isClassicElementId(el.id))) return true;
  if (sponsorElementsMatchSlots(sponsor, normalizeSlots(DEFAULT_SLOTS))) return false;
  if (sponsorElementsMatchSlots(sponsor, slotsFromLeftFrame(theme.leftBarWidthPx, theme.bottomBarHeightPx))) {
    return false;
  }
  if (sponsorElementsMatchSlots(sponsor, slotsFromStrip(theme.stripHeightPx))) return false;
  return true;
}

/** JSON voor opslaan: geen meegesleepte `layoutRules` uit een oud thema. */
export function scoreboardThemeSavePayload(
  theme: ResolvedScoreboardTheme,
  opts: { rules?: LayoutRule[]; repeatSponsorBudgetCycles?: boolean } = {},
): Record<string, unknown> {
  const payload: Record<string, unknown> = {
    ...theme,
    layoutMode: themeHasDesignedSponsorLayout(theme) ? "custom" : theme.layoutMode,
  };
  delete payload.layoutRules;
  if (opts.repeatSponsorBudgetCycles) payload.sponsorRepeatBudgetCycles = true;
  else delete payload.sponsorRepeatBudgetCycles;
  if (opts.rules && opts.rules.length > 0) payload.layoutRules = opts.rules;
  return payload;
}

/**
 * Draft voor de canvas-editor: vakken die het huidige frame volgen.
 * `auto` en `left-l` blijven dat frame tot je een vak versleept (`withSurfaceElements` maakt dan custom).
 * Een al ontworpen canvas onder auto/L wordt niet meer overschreven door de L-balk.
 */
export function themeForFreeformEdit(theme: ResolvedScoreboardTheme): ResolvedScoreboardTheme {
  if (theme.layoutMode === "custom") {
    return { ...theme, slots: slotsFromTheme(theme) };
  }
  if (themeHasDesignedSponsorLayout(theme)) {
    return {
      ...theme,
      layoutMode: "custom",
      slots: slotsFromElements(theme.elements.sponsor, theme.slots),
    };
  }
  const slots = slotsFromTheme(theme);
  return {
    ...theme,
    slots,
    // Een oud frame kent geen vrije elementen: begin met de klassieke vakken op de plek van dat frame.
    elements: { ...theme.elements, sponsor: elementsFromSlots(slots) },
    // De kleuren blijven zoals ze zijn. `contentAreaBg` is ook de achtergrond van het volledige
    // scorebord: wie de editor opent en opslaat, mag dat scherm niet in de framekleur terugvinden.
  };
}

/**
 * Zet de elementen van één vlak in het thema en laat de klassieke vakken volgen.
 * Bewerken van het sponsorvlak maakt de indeling "vrij plaatsen".
 */
export function withSurfaceElements(
  theme: ResolvedScoreboardTheme,
  surface: ElementSurface,
  list: LayoutElements["sponsor"],
): ResolvedScoreboardTheme {
  // De livestream-overlay raakt het stadionscherm niet: geen vakken, geen indelingsmodus.
  if (surface === "stream" || surface === "streamBreak") {
    return { ...theme, elements: { ...theme.elements, [surface]: list } };
  }
  if (surface === "full") {
    return {
      ...theme,
      elements: { ...theme.elements, full: list },
      fullSlots: slotsFromElements(list, theme.fullSlots),
    };
  }
  return {
    ...theme,
    layoutMode: "custom",
    elements: { ...theme.elements, sponsor: list },
    slots: slotsFromElements(list, theme.slots),
  };
}

export function slotStyle(slot: LayoutSlot): { left: string; top: string; width: string; height: string } {
  return {
    left: `${slot.x}%`,
    top: `${slot.y}%`,
    width: `${slot.w}%`,
    height: `${slot.h}%`,
  };
}

function normalizeTeamStackOrder(raw: unknown): TeamStackOrder {
  if (
    raw === "logo-name-score" ||
    raw === "name-logo-score" ||
    raw === "logo-score-name" ||
    raw === "score-name-logo"
  ) {
    return raw;
  }
  return "logo-name-score";
}

function normalizeOrder(order: unknown): LeftStripSegment[] {
  if (!Array.isArray(order)) return [...DEFAULT_ORDER];
  const allowed = new Set<LeftStripSegment>(["home", "timer", "away"]);
  const picked = order.filter((x): x is LeftStripSegment => allowed.has(x as LeftStripSegment));
  const out: LeftStripSegment[] = [];
  for (const seg of picked) {
    if (!out.includes(seg)) out.push(seg);
  }
  for (const seg of DEFAULT_ORDER) {
    if (!out.includes(seg)) out.push(seg);
  }
  return out;
}

/** Leest optionele display-voorkeuren uit dezelfde JSON als het scorebordthema. */
export function sponsorRepeatBudgetCyclesFromThemeJson(
  raw: string | null | undefined,
): boolean {
  if (!raw || typeof raw !== "string" || !raw.trim()) return false;
  try {
    const patch = JSON.parse(raw) as ScoreboardTheme;
    return patch.sponsorRepeatBudgetCycles === true;
  } catch {
    return false;
  }
}

export function mergeScoreboardTheme(raw: string | null | undefined): ResolvedScoreboardTheme {
  let patch: ScoreboardTheme = {};
  if (raw && typeof raw === "string" && raw.trim()) {
    try {
      patch = JSON.parse(raw) as ScoreboardTheme;
    } catch {
      patch = {};
    }
  }
  const slots = normalizeSlots(patch.slots);
  const fullSlots = normalizeFullSlots(patch.fullSlots);
  const elements: LayoutElements = {
    sponsor: normalizeElements(patch.elements?.sponsor, "sponsor", slots),
    full: normalizeElements(patch.elements?.full, "full", fullSlots),
    // Nog niet ingedeeld: de standaard livestream-overlay, met leesbare vlakken achter de score.
    stream: Array.isArray(patch.elements?.stream)
      ? normalizeElements(patch.elements?.stream, "stream", DEFAULT_STREAM_SLOTS)
      : defaultStreamElements(DEFAULT_STREAM_SLOTS),
    streamBreak: Array.isArray(patch.elements?.streamBreak)
      ? normalizeElements(patch.elements?.streamBreak, "streamBreak", DEFAULT_STREAM_BREAK_SLOTS)
      : defaultStreamElements(DEFAULT_STREAM_BREAK_SLOTS),
  };
  const bar = clamp(Math.round(patch.leftBarWidthPx ?? DEFAULT_SCOREBOARD_THEME.leftBarWidthPx), 180, 520);
  const bottom = patch.bottomBarHeightPx != null
    ? clamp(Math.round(patch.bottomBarHeightPx), 120, 600)
    : bar;
  const stripHeightPx = clamp(
    Math.round(patch.stripHeightPx ?? DEFAULT_SCOREBOARD_THEME.stripHeightPx),
    120,
    280,
  );
  const resolvedMode = normalizeLayoutMode(patch.layoutMode);
  const layoutMode =
    resolvedMode !== "bottom-strip" &&
    themeHasDesignedSponsorLayout({
      elements,
      leftBarWidthPx: bar,
      bottomBarHeightPx: bottom,
      stripHeightPx,
    })
      ? "custom"
      : resolvedMode;
  const { layoutRules: _omitLayoutRules, ...patchVisual } = patch;
  return {
    ...DEFAULT_SCOREBOARD_THEME,
    ...patchVisual,
    leftBarWidthPx: bar,
    bottomBarHeightPx: bottom,
    leftColumnOrder: normalizeOrder(patch.leftColumnOrder),
    leftLogoPx: clamp(Math.round(patch.leftLogoPx ?? DEFAULT_SCOREBOARD_THEME.leftLogoPx), 64, 280),
    leftScorePx: clamp(Math.round(patch.leftScorePx ?? DEFAULT_SCOREBOARD_THEME.leftScorePx), 48, 220),
    leftTimerPx: clamp(Math.round(patch.leftTimerPx ?? DEFAULT_SCOREBOARD_THEME.leftTimerPx), 28, 120),
    leftPeriodPx: clamp(Math.round(patch.leftPeriodPx ?? DEFAULT_SCOREBOARD_THEME.leftPeriodPx), 10, 28),
    leftTimerBlockHeightPx: clamp(
      Math.round(patch.leftTimerBlockHeightPx ?? DEFAULT_SCOREBOARD_THEME.leftTimerBlockHeightPx),
      120,
      400,
    ),
    fullLogoPx: clamp(Math.round(patch.fullLogoPx ?? DEFAULT_SCOREBOARD_THEME.fullLogoPx), 160, 480),
    fullScorePx: clamp(Math.round(patch.fullScorePx ?? DEFAULT_SCOREBOARD_THEME.fullScorePx), 96, 280),
    fullTimerPx: clamp(Math.round(patch.fullTimerPx ?? DEFAULT_SCOREBOARD_THEME.fullTimerPx), 64, 200),
    fullPeriodPx: clamp(Math.round(patch.fullPeriodPx ?? DEFAULT_SCOREBOARD_THEME.fullPeriodPx), 14, 40),
    fullCenterWidthPx: clamp(
      Math.round(patch.fullCenterWidthPx ?? DEFAULT_SCOREBOARD_THEME.fullCenterWidthPx),
      280,
      960,
    ),
    fullSidePaddingPx: clamp(
      Math.round(patch.fullSidePaddingPx ?? DEFAULT_SCOREBOARD_THEME.fullSidePaddingPx),
      8,
      120,
    ),
    fullTeamStackGapPx: clamp(
      Math.round(patch.fullTeamStackGapPx ?? DEFAULT_SCOREBOARD_THEME.fullTeamStackGapPx),
      4,
      64,
    ),
    fullCenterStackGapPx: clamp(
      Math.round(patch.fullCenterStackGapPx ?? DEFAULT_SCOREBOARD_THEME.fullCenterStackGapPx),
      4,
      48,
    ),
    fullTeamRadialAlphaHex: normalizeTeamRadialAlphaHex(
      patch.fullTeamRadialAlphaHex,
      DEFAULT_SCOREBOARD_THEME.fullTeamRadialAlphaHex,
    ),
    fullShowPeriod: patch.fullShowPeriod !== false,
    fullShowAddedTime: patch.fullShowAddedTime !== false,
    fullShowTeamNames: patch.fullShowTeamNames === true,
    fullTeamNamePx: clamp(
      Math.round(patch.fullTeamNamePx ?? DEFAULT_SCOREBOARD_THEME.fullTeamNamePx),
      14,
      72,
    ),
    fullTeamNameUppercase: patch.fullTeamNameUppercase !== false,
    layoutMode,
    fullTeamStackOrder: normalizeTeamStackOrder(patch.fullTeamStackOrder),
    showLogos: patch.showLogos !== false,
    showScores: patch.showScores !== false,
    showClock: patch.showClock !== false,
    scoreColor: patch.scoreColor?.trim() || DEFAULT_SCOREBOARD_THEME.scoreColor,
    teamNameColor: patch.teamNameColor?.trim() || DEFAULT_SCOREBOARD_THEME.teamNameColor,
    slots: slotsFromElements(elements.sponsor, slots),
    fullSlots: slotsFromElements(elements.full, fullSlots),
    elements,
    stripHeightPx,
    stripLogoPx: clamp(Math.round(patch.stripLogoPx ?? DEFAULT_SCOREBOARD_THEME.stripLogoPx), 64, 200),
    stripScorePx: clamp(Math.round(patch.stripScorePx ?? DEFAULT_SCOREBOARD_THEME.stripScorePx), 48, 200),
    stripTimerPx: clamp(Math.round(patch.stripTimerPx ?? DEFAULT_SCOREBOARD_THEME.stripTimerPx), 36, 120),
    stripPeriodPx: clamp(Math.round(patch.stripPeriodPx ?? DEFAULT_SCOREBOARD_THEME.stripPeriodPx), 12, 36),
    frameColorTop: patch.frameColorTop ?? DEFAULT_SCOREBOARD_THEME.frameColorTop,
    frameColorMid: patch.frameColorMid ?? DEFAULT_SCOREBOARD_THEME.frameColorMid,
    frameColorBot: patch.frameColorBot ?? DEFAULT_SCOREBOARD_THEME.frameColorBot,
    contentAreaBg: patch.contentAreaBg ?? DEFAULT_SCOREBOARD_THEME.contentAreaBg,
    scoreboardBackgroundPath: normalizeMediaPath(patch.scoreboardBackgroundPath),
    fullBackgroundPath: normalizeMediaPath(patch.fullBackgroundPath),
    leftFrameBackgroundPath: normalizeMediaPath(patch.leftFrameBackgroundPath),
    fontFamily: patch.fontFamily?.trim() || DEFAULT_SCOREBOARD_THEME.fontFamily,
    textShadows: patch.textShadows !== false,
    // Clubbuild (bv. RAFC): standaard aan, ook voor een indeling die al opgeslagen was.
    trimLogos: typeof patch.trimLogos === "boolean" ? patch.trimLogos : CLUB_BRAND != null,
    clockDigitEm:
      typeof patch.clockDigitEm === "number" && Number.isFinite(patch.clockDigitEm)
        ? clamp(Math.round(patch.clockDigitEm * 100) / 100, 0.5, 1.2)
        : DEFAULT_SCOREBOARD_THEME.clockDigitEm,
    plainDigits: patch.plainDigits === true,
    timerRunningColor: patch.timerRunningColor ?? DEFAULT_SCOREBOARD_THEME.timerRunningColor,
    timerPausedColor: patch.timerPausedColor ?? DEFAULT_SCOREBOARD_THEME.timerPausedColor,
  };
}

export function frameGradientCss(t: ResolvedScoreboardTheme): string {
  return `linear-gradient(180deg, ${t.frameColorTop} 0%, ${t.frameColorMid} 55%, ${t.frameColorBot} 100%)`;
}

type LayoutModeTheme = Pick<
  ResolvedScoreboardTheme,
  "layoutMode" | "elements" | "leftBarWidthPx" | "bottomBarHeightPx" | "stripHeightPx"
>;

/** L-frame: geforceerd, of automatisch naast sponsors/interrupts. */
export function scoreboardUsesLeftFrame(theme: LayoutModeTheme, autoLeft: boolean): boolean {
  if (scoreboardUsesCustom(theme) || theme.layoutMode === "bottom-strip") return false;
  if (theme.layoutMode === "left-l") return true;
  return autoLeft;
}

export function scoreboardUsesStrip(theme: Pick<ResolvedScoreboardTheme, "layoutMode">): boolean {
  return theme.layoutMode === "bottom-strip";
}

export function scoreboardUsesCustom(theme: LayoutModeTheme): boolean {
  if (theme.layoutMode === "custom") return true;
  if (theme.layoutMode === "bottom-strip") return false;
  return themeHasDesignedSponsorLayout(theme);
}

/** Zelfde keuze als "Probeer op scherm" voor het vlak naast de sponsorclip. */
/**
 * Welke indeling de club koos, los van de vraag of het frame nu getoond mag worden.
 *
 * Die twee liepen door elkaar. Het stadionscherm koos zijn component uit `useCustomLayout`
 * en vrienden, en die dragen `allowScoreFrame` in zich. Valt die weg, dan worden alle drie
 * false en valt de ternary terug op de L-balk.
 *
 * Meestal maakt dat niets uit: waar `allowScoreFrame` false is, is het ook een exclusieve
 * fullscreen-modus, en dan slaan de twee sponsor-naast-blokken het frame sowieso over. Eén
 * geval blijft over: SPONSOR_ROTATION of SPONSOR met een status die geen spelende helft is
 * (rust, voor de wedstrijd) terwijl er een geplande clip loopt. Dan tekent het tweede blok
 * wel, en kreeg de clip de L-balk met `leftBarWidthPx` in plaats van het mediavak van de club.
 *
 * Welke indeling het is, hangt alleen van het thema af. Of hij getoond wordt, is een andere vraag.
 */
export function scoreboardFrameKind(
  theme: LayoutModeTheme,
  autoLeft: boolean,
): "custom" | "strip" | "left" {
  if (scoreboardUsesCustom(theme)) return "custom";
  if (scoreboardUsesStrip(theme)) return "strip";
  void autoLeft;
  return "left";
}

export function scoreboardLiveBesideKind(
  theme: LayoutModeTheme,
): "custom" | "strip" | "left" {
  if (scoreboardUsesCustom(theme)) return "custom";
  if (theme.layoutMode === "bottom-strip") return "strip";
  return "left";
}

/**
 * Het deel van het canvas dat de L-balk bedekt: de linkerkolom en de onderrail. De achtergrond van
 * het L-frame wordt hierop geknipt, zodat hij boven de framekleuren ligt maar nooit over de sponsorclip.
 */
export function leftFrameClipPath(barWidthPx: number, bottomBarHeightPx: number): string {
  const w = Math.max(0, Math.round(barWidthPx));
  const h = Math.max(0, Math.round(bottomBarHeightPx));
  return `polygon(0 0, ${w}px 0, ${w}px calc(100% - ${h}px), 100% calc(100% - ${h}px), 100% 100%, 0 100%)`;
}

/**
 * Beeld achter een vlak. Eerst het beeld van dat vlak, daarna de algemene, daarna het andere
 * vlak. Zo blijft een achtergrond die alleen bij “volledig scorebord / tijdens de set” staat
 * ook zichtbaar zodra scorebord + sponsor het andere frame tekent.
 */
export function scoreboardSurfaceBackgroundPath(
  theme: Pick<
    ResolvedScoreboardTheme,
    "scoreboardBackgroundPath" | "fullBackgroundPath" | "leftFrameBackgroundPath"
  >,
  surface: "full" | "sponsor",
): string {
  const shared = theme.scoreboardBackgroundPath;
  if (surface === "full") {
    return theme.fullBackgroundPath || shared || theme.leftFrameBackgroundPath;
  }
  return theme.leftFrameBackgroundPath || shared || theme.fullBackgroundPath;
}
