import type { BrowserWindow } from "electron";
import fs from "fs";
import path from "path";
import { prisma } from "../lib/prisma";
import {
  clearBreakClock,
  clearTimeoutClock,
  computeBreakSeconds,
  computeElapsedSeconds,
  computePenaltySeconds,
  computeShotClockSeconds,
  computeTimeoutSeconds,
  pausePenaltyAt,
  pauseShotClockAt,
  penaltyStateFor,
  runBreakFrom,
  runFrom,
  runShotClockFrom,
  serializeDisplayState,
  stopAt,
} from "../lib/timer";
import {
  basketballIntervalBreak,
  formatSportClock,
  getSportProfile,
  normalizeSport,
  periodDurationSecFor,
  sportPeriodLabel,
} from "../lib/sports";
import { normalizeVolleyballFormat, normalizeVolleyballMatchRules, parseTechnicalTimeoutScores, parseSetHistory } from "../lib/volleyball";
import { checkpointSqlite, ensureSqliteSchema } from "../server/db-init";
import {
  emptyLiveWallCueClock,
  isPostMatchCuePhase,
  isPrematchCuePhase,
  liveWallCueClockFromPersisted,
  liveWallCuePersistPatch,
  nextLiveWallCueClock,
} from "../lib/scheduled-media-cue";
import { CommandSchema, type Command } from "../lib/validation/commands";
import type {
  CommandAck,
  DesktopApiRequest,
  DesktopApiResponse,
  ExportFormat,
  HornPayload,
  TickPayload,
} from "../lib/desktop-bridge";
import type { MediaItem, Sponsor } from "../lib/types";
import type {
  SponsorLedgerPayload,
  SponsorTelemetryClipEnd,
  SponsorTelemetryClipProgress,
  SponsorTelemetryClipStart,
} from "../lib/sponsor-telemetry";
import {
  normalizeSponsorPlaySource,
  sponsorPlayLogIdentity,
  sponsorTelemetrySegmentKey,
} from "../lib/sponsor-telemetry";
import {
  SPONSOR_PLAY_SOURCE_LAYER,
  applyVisibleProgress,
  createPlaySessionState,
  ledgerSecondsFromRows,
  playLogVisibleSec,
  playRowActualMs,
  playSourceCounts,
  shouldPersistPlayProgress,
  type PlayRowState,
  type PlaySessionState,
} from "../lib/sponsor-play-ledger";
import {
  defaultSponsorGuaranteeSettings,
  parseSponsorGuaranteeSettings,
  serializeSponsorGuaranteeSettings,
  type SponsorGuaranteeSettings,
} from "../lib/sponsor-guarantee-settings";
import { sectionForStatus } from "../lib/sponsor-display-helpers";
import { normalizePrematchAnnouncerSec } from "../lib/prematch-match-sponsor";
import {
  mergeBookingsIntoSummary,
  snapshotPhaseBookings,
  sponsorGuaranteeLive,
  summarizeSponsorBookings,
} from "../server/sponsor-guarantees";
import { normalizeCueGuarantee, parseSponsorGuarantee, serializeSponsorGuarantee } from "../lib/sponsor-guarantee";
import {
  applyTemplateToThemeJson,
  builtInTemplateRows,
  sanitizeTemplateThemeJson,
} from "../lib/scoreboard-templates";
import { displayExtrasFromJson, serializeDisplayExtras } from "../lib/display-extras";
import { isMatchInPlay } from "../lib/match-in-play";
import { finishPendingRestore, listExternalFileReferences, type RestoreFinishResult } from "../server/venue-backup";
import {
  applyMatchImport,
  collectMatchPackage,
  planMatchImport,
  type MatchImportPlan,
  type MatchImportResult,
  type MatchPackage,
} from "../server/match-package";
import { isCommandUserError } from "../lib/command-user-error";
import { nextStateUpdatedAt } from "../lib/state-updated-at";
import { handleCommand } from "../server/handlers";
import {
  buildSponsorPlayWhere,
  listSponsorPlays,
  parseSponsorPlayFilters,
  sponsorPlayListLimit,
  summarizeSponsorPlays,
} from "../server/sponsor-plays";
import type { Prisma } from "@prisma/client";
import {
  markCloudCommandAcked as markLedgerAcked,
  pruneAppliedCloudCommands,
  runCloudCommandOnce,
} from "../server/cloud-command-ledger";
import { ensureDefaultMatchFieldLineups } from "../server/match-lineup";
import { parsePlayerIdArrayJson } from "../lib/match-field-lineup";
import { startupDisplayStatePatch } from "../lib/display-startup";
import {
  isCurrentStadiumCompatPath,
  isDisplayPlaybackRisk,
  isStadiumPlaybackHangEvent,
  playbackWarningForReason,
} from "../lib/media-playback-compat";
import {
  checkMediaFile,
  inspectVideoForDisplay,
  makeDisplayCopy,
  mediaFileVersion,
  prepareVideoForDisplay,
  resolveMediaFile,
} from "./media-transcode";
import {
  isPlayableMedia,
  mediaHealthFor,
  nextMediaCheckId,
  parseMediaCheckRecord,
  type MediaCheckRecord,
  type MediaHealth,
} from "../lib/media-health";
import {
  applyMediaSequences,
  isSequenceRotationSponsorId,
  normalizeMediaSequences,
  parseMediaSequencesJson,
  sequencedMediaIds,
  serializeMediaSequences,
  type MediaSequence,
  type SequenceMember,
} from "../lib/media-sequences";
import { CLUB_BRAND } from "../lib/club-brand";
import {
  displayCopyKey,
  displayCopyMap,
  displayCopyNotNeededKey,
  displayCopyProgress,
  normalizeDisplayCopyHeight,
  type DisplayCopyHeight,
} from "../lib/display-copy";
import { writeScheduledCues } from "../server/scheduled-cue-writes";
import {
  isClubRotationSponsorId,
  mergeSponsorsWithClubMedia,
  parseClubPhaseBudgetJson,
  serializeClubPhaseBudgetJson,
} from "../lib/club-media-rotation";
import { quickMediaButtons } from "../lib/quick-media-button";
import {
  gameSyncHasWork,
  planGameClockSync,
  planShotClockSync,
  type OfficialClockTargets,
} from "../lib/official-clock/sync";
import type { OfficialClockHoldReason } from "../lib/official-clock/types";

type RuntimeOptions = {
  getControlWindow: () => BrowserWindow | null;
  getDisplayWindow: () => BrowserWindow | null;
  getStreamWindow: () => BrowserWindow | null;
  log: (line: string) => void;
  onUiLocaleChanged?: (locale: "nl" | "en" | "fr" | "it" | "de") => void;
};

let opts: RuntimeOptions | null = null;
let tickInterval: NodeJS.Timeout | null = null;

function requireOpts() {
  if (!opts) throw new Error("Desktop runtime is not initialized");
  return opts;
}



function windows() {
  const { getControlWindow, getDisplayWindow, getStreamWindow } = requireOpts();
  return [getControlWindow(), getDisplayWindow(), getStreamWindow()].filter(
    (win): win is BrowserWindow => !!win && !win.isDestroyed(),
  );
}

function sendAll(channel: string, payload: unknown) {
  for (const win of windows()) {
    win.webContents.send(channel, payload);
  }
}

function sendControl(channel: string, payload: unknown) {
  const win = requireOpts().getControlWindow();
  if (win && !win.isDestroyed()) {
    win.webContents.send(channel, payload);
  }
}

let sponsorLedgerSnapshot: SponsorLedgerPayload | null = null;

/**
 * Vertoningen die het stadionscherm meldt, per clipSessionId. De zichtbare tijd is monotoon:
 * React Strict Mode kan een effect-cleanup direct na mount laten lopen met ~0s; de echte
 * clipEnd komt daarna met de juiste waarde — dan tellen we enkel het verschil bij. Niet
 * afronden: elk fragment van 0,6 s telde vroeger als 1 s. Afronden gebeurt pas bij tonen.
 *
 * Elke vertoning krijgt bij de start meteen een rij (`state = running`) en de voortgang wordt
 * om de paar seconden bewaard. Een herstart midden in een clip verliest zo hoogstens die paar
 * seconden, en de lopende stand per fase wordt na de start opnieuw uit de rijen opgebouwd.
 */
type RuntimePlaySession = PlaySessionState & {
  matchId: string;
  segmentKey: string;
  sponsorId: string;
  mediaId: string;
  expectedSec: number;
  startedAtMs: number;
  /** Deel van `countedMs` dat al in `sponsorLedgerSnapshot.bySponsorSec` staat. */
  ledgerAddedMs: number;
  lastPersistAtMs: number;
  rowState: PlayRowState | null;
  persist: Promise<void>;
  endedAtMs: number | null;
};

const playSessions = new Map<string, RuntimePlaySession>();
/** Vertoningen waarvan de tijd al in de lopende stand van deze fase zit (voor de heropbouw). */
const ledgerSessionIds = new Set<string>();

let sponsorGuaranteeSettings: SponsorGuaranteeSettings = defaultSponsorGuaranteeSettings();

export function getSponsorLedgerSnapshot(): SponsorLedgerPayload | null {
  return sponsorLedgerSnapshot;
}

function ensureSponsorLedger(matchId: string, segmentKey: string): SponsorLedgerPayload {
  const now = Date.now();
  if (
    !sponsorLedgerSnapshot ||
    sponsorLedgerSnapshot.matchId !== matchId ||
    sponsorLedgerSnapshot.segmentKey !== segmentKey
  ) {
    sponsorLedgerSnapshot = {
      matchId,
      segmentKey,
      bySponsorSec: {},
      activeClip: null,
      updatedAtMs: now,
    };
    ledgerSessionIds.clear();
    // Vangnet: de geboekte tijd van deze fase vastleggen als dat bij de fasewissel niet lukte.
    void snapshotPhaseBookingsFor(matchId);
  }
  return sponsorLedgerSnapshot;
}

function prunePlaySessions(now: number) {
  if (playSessions.size < 300) return;
  for (const [id, s] of playSessions) {
    if (s.endedAtMs != null && now - s.endedAtMs > 10 * 60_000) playSessions.delete(id);
  }
}

function playSessionFor(payload: {
  clipSessionId: string;
  matchId: string;
  segmentKey: string;
  sponsorId: string;
  mediaId: string;
  startedAtMs: number;
  source?: unknown;
  expectedPlaySec?: number;
  paused?: boolean;
}): RuntimePlaySession {
  const existing = playSessions.get(payload.clipSessionId);
  if (existing) return existing;
  const source = normalizeSponsorPlaySource(payload.source);
  const session: RuntimePlaySession = {
    ...createPlaySessionState({
      clipSessionId: payload.clipSessionId,
      source,
      counted: playSourceCounts(source, sponsorGuaranteeSettings.countManualPlays),
      paused: payload.paused,
    }),
    matchId: payload.matchId,
    segmentKey: payload.segmentKey,
    sponsorId: payload.sponsorId,
    mediaId: payload.mediaId,
    expectedSec: Math.max(0, payload.expectedPlaySec ?? 0),
    startedAtMs: payload.startedAtMs,
    ledgerAddedMs: 0,
    lastPersistAtMs: 0,
    rowState: null,
    persist: Promise.resolve(),
    endedAtMs: null,
  };
  playSessions.set(payload.clipSessionId, session);
  prunePlaySessions(Date.now());
  return session;
}

/** De HUD toont de clip die bovenaan op het scherm ligt; een lagere laag neemt die plek niet over. */
function mayTakeActiveClip(ledger: SponsorLedgerPayload, session: RuntimePlaySession): boolean {
  const ac = ledger.activeClip;
  if (!ac || ac.clipSessionId === session.clipSessionId) return true;
  const other = playSessions.get(ac.clipSessionId);
  if (!other || other.endedAtMs != null) return true;
  return SPONSOR_PLAY_SOURCE_LAYER[session.source] >= SPONSOR_PLAY_SOURCE_LAYER[other.source];
}

function feedVisibleMs(session: RuntimePlaySession, visibleMs: number, now: number): void {
  applyVisibleProgress(playSessions.values(), session, visibleMs, now);
}

/** Bewaart de stand van een vertoning; schrijfacties per vertoning lopen na elkaar. */
function queuePlayRowWrite(session: RuntimePlaySession, state: PlayRowState | "delete"): void {
  session.lastPersistAtMs = Date.now();
  session.persist = session.persist
    .then(() => writePlayRow(session, state))
    .catch((err) => {
      console.warn("[runtime] kon proof-of-play niet opslaan", err);
    });
}

export function sponsorTelemetryClipStart(payload: SponsorTelemetryClipStart): SponsorLedgerPayload {
  const ledger = ensureSponsorLedger(payload.matchId, payload.segmentKey);
  const now = Date.now();
  const isNew = !playSessions.has(payload.clipSessionId);
  const session = playSessionFor(payload);
  session.paused = !!payload.paused;
  if (payload.expectedPlaySec > session.expectedSec) session.expectedSec = payload.expectedPlaySec;
  if (payload.visibleMs != null) feedVisibleMs(session, payload.visibleMs, now);
  if (mayTakeActiveClip(ledger, session)) {
    ledger.activeClip = {
      sponsorId: payload.sponsorId,
      mediaId: payload.mediaId,
      startedAtMs: payload.startedAtMs,
      expectedPlaySec: payload.expectedPlaySec,
      clipSessionId: payload.clipSessionId,
      playbackPositionMs: payload.playbackPositionMs,
      paused: payload.paused,
    };
  }
  ledger.updatedAtMs = now;
  sponsorLedgerSnapshot = ledger;
  sendAll("display:sponsorLedger", ledger);
  // Het begin van een vertoning meteen vastleggen: een herstart verliest hem dan niet.
  if (isNew) queuePlayRowWrite(session, "running");
  return ledger;
}

export function sponsorTelemetryClipProgress(
  payload: SponsorTelemetryClipProgress,
): SponsorLedgerPayload | null {
  const now = Date.now();
  const session = playSessions.get(payload.clipSessionId);
  if (session && session.endedAtMs == null) {
    if (payload.paused != null) session.paused = payload.paused;
    if (payload.visibleMs != null) {
      feedVisibleMs(session, payload.visibleMs, now);
      if (shouldPersistPlayProgress(session.lastPersistAtMs, now)) queuePlayRowWrite(session, "running");
    }
  }
  const ledger = sponsorLedgerSnapshot;
  if (!ledger || ledger.matchId !== payload.matchId || ledger.segmentKey !== payload.segmentKey) {
    return null;
  }
  const ac = ledger.activeClip;
  if (!ac || ac.clipSessionId !== payload.clipSessionId) return null;
  if (payload.expectedPlaySec != null && payload.expectedPlaySec > (ac.expectedPlaySec || 0)) {
    ac.expectedPlaySec = payload.expectedPlaySec;
  }
  ac.playbackPositionMs = Math.max(0, payload.playbackPositionMs);
  if (payload.paused != null) ac.paused = payload.paused;
  if (payload.startedAtMs != null) ac.startedAtMs = payload.startedAtMs;
  ledger.updatedAtMs = now;
  sponsorLedgerSnapshot = ledger;
  sendAll("display:sponsorLedger", ledger);
  return ledger;
}

export function sponsorTelemetryClipEnd(payload: SponsorTelemetryClipEnd): SponsorLedgerPayload {
  const now = Date.now();
  const sessionId = payload.clipSessionId;
  const reported = Number.isFinite(payload.actualSec) ? Math.max(0, payload.actualSec) : 0;
  const session = playSessionFor(payload);
  const prevVisibleMs = session.visibleMs;
  if (!payload.discard) feedVisibleMs(session, reported * 1000, now);

  // The previous phase can finish after the new phase has already started reporting.
  // Persist that last fragment without replacing the live ledger of the new phase.
  if (sponsorLedgerSnapshot && (sponsorLedgerSnapshot.matchId !== payload.matchId ||
      sponsorLedgerSnapshot.segmentKey !== payload.segmentKey)) {
    session.endedAtMs = now;
    queuePlayRowWrite(session, playRowActualMs(session) > 0 ? "done" : "delete");
    return sponsorLedgerSnapshot;
  }
  const ledger = ensureSponsorLedger(payload.matchId, payload.segmentKey);
  const ledgerDeltaMs = session.countedMs - session.ledgerAddedMs;
  if (ledgerDeltaMs > 0) {
    session.ledgerAddedMs = session.countedMs;
    ledger.bySponsorSec[payload.sponsorId] =
      (ledger.bySponsorSec[payload.sponsorId] ?? 0) + ledgerDeltaMs / 1000;
  }
  ledgerSessionIds.add(sessionId);

  const ac = ledger.activeClip;
  const clipMatches =
    ac &&
    ac.clipSessionId === sessionId &&
    ac.sponsorId === payload.sponsorId &&
    ac.mediaId === payload.mediaId;
  if (clipMatches) {
    if (ac.expectedPlaySec > session.expectedSec) session.expectedSec = ac.expectedPlaySec;
    // Geen activeClip wissen op een spuriëne 0s-melding direct na mount (Strict Mode).
    // Wél wissen als er na enige tijd nog steeds 0s binnenkomt: anders blijft de HUD "Bezig"
    // terwijl het display al op scorebord-fallback staat.
    const allowStaleZeroClear =
      reported === 0 && prevVisibleMs === 0 && now - ac.startedAtMs >= 2000;
    if (payload.discard || reported > 0 || allowStaleZeroClear) {
      ledger.activeClip = null;
    }
  }

  ledger.updatedAtMs = now;
  sponsorLedgerSnapshot = ledger;
  sendAll("display:sponsorLedger", ledger);

  if (playRowActualMs(session) === 0) {
    // Niets zichtbaar gespeeld: geen vertoning. Een al aangemaakte rij verdwijnt weer.
    queuePlayRowWrite(session, "delete");
    if (payload.discard || reported > 0 || now - session.startedAtMs >= 2000) session.endedAtMs = now;
    return ledger;
  }

  session.endedAtMs = now;
  queuePlayRowWrite(session, "done");
  return ledger;
}

async function writePlayRow(session: RuntimePlaySession, state: PlayRowState | "delete"): Promise<void> {
  if (state === "delete") {
    await prisma.sponsorPlayLog.deleteMany({ where: { clipSessionId: session.clipSessionId } });
    session.rowState = null;
    return;
  }
  const actualMs = playRowActualMs(session);
  /** Oude kolom in hele seconden voor oudere lezers; optellen gebeurt op `actualMs`. */
  const actualSec = Math.round(actualMs / 1000);
  const endedAt = new Date();
  if (session.rowState != null) {
    await prisma.sponsorPlayLog.updateMany({
      where: { clipSessionId: session.clipSessionId },
      data: { actualMs, actualSec, endedAt, state, counted: session.counted },
    });
    session.rowState = state;
    return;
  }
  const clubClip = isClubRotationSponsorId(session.sponsorId);
  /** Een reeks is geen sponsor: elk bestand telt onder de sponsor waar het bij hoort. */
  const sequenceClip = isSequenceRotationSponsorId(session.sponsorId);
  const [ownerSponsor, media, match] = await Promise.all([
    clubClip || sequenceClip
      ? Promise.resolve(null)
      : prisma.sponsor.findUnique({
          where: { id: session.sponsorId },
          select: { id: true, name: true },
        }),
    prisma.mediaItem.findUnique({
      where: { id: session.mediaId },
      select: { title: true, durationSec: true, sponsor: { select: { id: true, name: true } } },
    }),
    prisma.match.findUnique({
      where: { id: session.matchId },
      select: { status: true },
    }),
  ]);
  const expected = Math.round(session.expectedSec > 0 ? session.expectedSec : (media?.durationSec ?? 0));
  const sponsor = sequenceClip ? (media?.sponsor ?? null) : ownerSponsor;
  const identity = sponsorPlayLogIdentity({
    sponsorId: sponsor?.id ?? session.sponsorId,
    sponsorRowName: sponsor?.name,
    mediaTitle: media?.title,
  });
  await prisma.sponsorPlayLog.upsert({
    where: { clipSessionId: session.clipSessionId },
    create: {
      matchId: match ? session.matchId : null,
      sponsorId: identity.sponsorId,
      mediaId: media ? session.mediaId : null,
      sponsorName: identity.sponsorName,
      mediaTitle: media?.title ?? "(verwijderd)",
      segmentKey: session.segmentKey,
      matchStatus: match?.status ?? null,
      expectedSec: expected,
      actualSec,
      actualMs,
      startedAt: new Date(session.startedAtMs),
      endedAt,
      clipSessionId: session.clipSessionId,
      source: session.source,
      state,
      counted: session.counted,
      ledgerSponsorId: session.sponsorId,
    },
    update: { actualMs, actualSec, endedAt, state, counted: session.counted },
  });
  session.rowState = state;
}

/**
 * Bij de start: rijen die nog op `running` stonden, zijn vertoningen die een herstart of crash
 * onderbrak. Wat zichtbaar was (de laatst bewaarde voortgang) blijft als `interrupted`; een rij
 * die nooit zichtbare tijd kreeg, is geen vertoning.
 */
async function recoverSponsorPlaysOnStartup(): Promise<void> {
  try {
    await prisma.sponsorPlayLog.deleteMany({ where: { state: "running", actualMs: 0 } });
    const r = await prisma.sponsorPlayLog.updateMany({
      where: { state: "running" },
      data: { state: "interrupted" },
    });
    if (r.count > 0) requireOpts().log(`[sponsor] ${r.count} onderbroken vertoning(en) na herstart bewaard`);
  } catch (err) {
    console.warn("[runtime] kon onderbroken vertoningen niet herstellen", err);
  }
}

/**
 * Bouwt de lopende stand van de huidige fase opnieuw op uit de bewaarde rijen, zodat de
 * tellers in "Sponsors live" na een herstart niet op 0 beginnen.
 */
async function restoreSponsorLedgerOnStartup(): Promise<void> {
  try {
    const state = await prisma.displayState.findUnique({ where: { id: 1 }, select: { matchId: true } });
    if (!state?.matchId) return;
    const match = await prisma.match.findUnique({
      where: { id: state.matchId },
      select: { id: true, status: true },
    });
    if (!match) return;
    const segmentKey = sponsorTelemetrySegmentKey(match.id, match.status, sectionForStatus(match.status));
    if (!segmentKey) return;
    const rows = await prisma.sponsorPlayLog.findMany({
      where: { matchId: match.id, segmentKey },
      select: {
        clipSessionId: true,
        matchId: true,
        segmentKey: true,
        sponsorId: true,
        ledgerSponsorId: true,
        actualSec: true,
        actualMs: true,
        counted: true,
      },
    });
    const ledger = ensureSponsorLedger(match.id, segmentKey);
    const restored = ledgerSecondsFromRows(rows, {
      matchId: match.id,
      segmentKey,
      skipSessionIds: new Set([...ledgerSessionIds, ...playSessions.keys()]),
    });
    for (const [id, sec] of Object.entries(restored)) {
      ledger.bySponsorSec[id] = (ledger.bySponsorSec[id] ?? 0) + sec;
    }
    for (const r of rows) ledgerSessionIds.add(r.clipSessionId);
    ledger.updatedAtMs = Date.now();
    broadcastSponsorLedger();
  } catch (err) {
    console.warn("[runtime] kon sponsorstand niet herstellen", err);
  }
}

/** Legt de geboekte sponsortijd van de lopende fase vast (idempotent). */
async function snapshotPhaseBookingsFor(matchId: string | null | undefined): Promise<void> {
  if (!matchId) return;
  try {
    await snapshotPhaseBookings(prisma, matchId);
  } catch (err) {
    console.warn("[runtime] kon geboekte sponsortijd niet vastleggen", err);
  }
}

async function snapshotPhaseBookingsForCurrentMatch(): Promise<void> {
  try {
    const state = await prisma.displayState.findUnique({ where: { id: 1 }, select: { matchId: true } });
    await snapshotPhaseBookingsFor(state?.matchId);
  } catch {
    /* geen stand: niets vast te leggen */
  }
}

async function refreshSponsorGuaranteeSettings(): Promise<SponsorGuaranteeSettings> {
  try {
    const s = await getAppSettings();
    sponsorGuaranteeSettings = parseSponsorGuaranteeSettings(s.sponsorGuaranteeJson);
  } catch {
    /* tabel/kolom nog niet klaar: standaard houden */
  }
  return sponsorGuaranteeSettings;
}

function broadcastSponsorLedger() {
  sendAll("display:sponsorLedger", sponsorLedgerSnapshot);
}

/**
 * Wist de telemetrie-ledger volledig — bedoeld voor match-resets en fasewissels:
 * dan moet "schermtijd verbruikt" weer op 0 starten i.p.v. opgespaarde waarden tonen.
 */
export function resetSponsorLedger(): void {
  sponsorLedgerSnapshot = null;
  ledgerSessionIds.clear();
  sendAll("display:sponsorLedger", null);
}

/** Eénmalig oude matchLive*-kolommen naar per-fase velden kopiëren. */
async function migrateAppSettingsLiveCycleFromLegacy() {
  const cols = await prisma.$queryRawUnsafe<Array<{ name: string }>>(
    `PRAGMA table_info("AppSettings")`,
  );
  const names = new Set(cols.map((c) => c.name));
  if (!names.has("liveCycleLegacyImported")) return;

  const flagRows = await prisma.$queryRawUnsafe<Array<{ v: number | null }>>(
    `SELECT "liveCycleLegacyImported" AS v FROM "AppSettings" WHERE "id" = 1`,
  );
  if ((flagRows[0]?.v ?? 0) !== 0) return;

  if (!names.has("matchLiveScoreboardSec")) {
    await prisma.$executeRawUnsafe(
      `UPDATE "AppSettings" SET "liveCycleLegacyImported" = 1 WHERE "id" = 1`,
    );
    return;
  }

  await prisma.$executeRawUnsafe(`
    UPDATE "AppSettings" SET
      "firstHalfScoreboardSec" = COALESCE("matchLiveScoreboardSec", 45),
      "firstHalfSponsorSec" = COALESCE("matchLiveSponsorSec", 15),
      "secondHalfScoreboardSec" = COALESCE("matchLiveScoreboardSec", 45),
      "secondHalfSponsorSec" = COALESCE("matchLiveSponsorSec", 15),
      "halftimeScoreboardSec" = 30,
      "halftimeSponsorSec" = COALESCE("matchLiveSponsorSec", 15),
      "liveCycleLegacyImported" = 1
    WHERE "id" = 1
  `);
}

async function ensureBaseData() {
  await prisma.displayState.upsert({
    where: { id: 1 },
    create: { id: 1, mode: "IDLE" },
    update: {},
  });

  const slots = [
    { slot: "IDLE", name: "Idle" },
    { slot: "PREMATCH", name: "Pre-match" },
    { slot: "HALFTIME", name: "Half-time" },
    { slot: "POSTMATCH", name: "Post-match" },
    { slot: "GOAL", name: "Goal celebrations" },
    { slot: "PRESENTATION", name: "Presentation" },
  ] as const;

  for (const slot of slots) {
    await prisma.playlist.upsert({
      where: { slot: slot.slot },
      create: { slot: slot.slot, name: slot.name },
      // De eerste presentatielijst mag de club een eigen naam geven.
      update: slot.slot === "PRESENTATION" ? {} : { name: slot.name },
    });
  }

  await prisma.$executeRawUnsafe(
    `INSERT OR IGNORE INTO "AppSettings" ("id", "homeTeamId") VALUES (1, NULL)`,
  );
}

async function getStateRow() {
  const state = await prisma.displayState.findUnique({ where: { id: 1 } });
  if (state) return state;
  return prisma.displayState.create({ data: { id: 1, mode: "IDLE" } });
}

type LiveCycleStored = {
  firstHalfScoreboardSec: number;
  firstHalfSponsorSec: number;
  halftimeScoreboardSec: number;
  halftimeSponsorSec: number;
  secondHalfScoreboardSec: number;
  secondHalfSponsorSec: number;
};

type AppSettingsRow = {
  id: number;
  homeTeamId: string | null;
  goalIntroVideoPath: string | null;
  goalVisualHomeEnabled?: boolean | number | null;
  goalVisualAwayEnabled?: boolean | number | null;
  firstHalfScoreboardSec?: number | null;
  firstHalfSponsorSec?: number | null;
  halftimeScoreboardSec?: number | null;
  halftimeSponsorSec?: number | null;
  secondHalfScoreboardSec?: number | null;
  secondHalfSponsorSec?: number | null;
  scoreboardThemeJson?: string | null;
  proofOfPlayBrandJson?: string | null;
  displayCanvasWidth?: number | null;
  displayCanvasHeight?: number | null;
  displayScalingMode?: string | null;
  displaySafeZoneVisible?: boolean | number | null;
  displaySafeZoneMarginPx?: number | null;
  idleFallbackMediaId?: string | null;
  uiLocale?: string | null;
  sponsorLayoutsJson?: string | null;
  interfaceProfilesJson?: string | null;
  displayExtrasJson?: string | null;
  sponsorGuaranteeJson?: string | null;
};

function defaultLiveCycle(): LiveCycleStored {
  return {
    firstHalfScoreboardSec: 45,
    firstHalfSponsorSec: 15,
    halftimeScoreboardSec: 30,
    halftimeSponsorSec: 15,
    secondHalfScoreboardSec: 45,
    secondHalfSponsorSec: 15,
  };
}

function clampLiveCyclePhasing(p: LiveCycleStored): LiveCycleStored {
  const sbPlay = (n: number) => Math.max(5, Math.min(600, Math.floor(n)));
  const sbHt = (n: number) => Math.max(0, Math.min(600, Math.floor(n)));
  const sp = (n: number) => Math.max(3, Math.min(300, Math.floor(n)));
  return {
    firstHalfScoreboardSec: sbPlay(p.firstHalfScoreboardSec),
    firstHalfSponsorSec: sp(p.firstHalfSponsorSec),
    halftimeScoreboardSec: sbHt(p.halftimeScoreboardSec),
    halftimeSponsorSec: sp(p.halftimeSponsorSec),
    secondHalfScoreboardSec: sbPlay(p.secondHalfScoreboardSec),
    secondHalfSponsorSec: sp(p.secondHalfSponsorSec),
  };
}

function normalizeUiLocale(raw: string | null | undefined): "nl" | "en" | "fr" | "it" | "de" {
  return raw === "en" || raw === "fr" || raw === "it" || raw === "de" ? raw : "nl";
}

async function getAppSettings(): Promise<{
  id: number;
  homeTeamId: string | null;
  idleFallbackMediaId: string | null;
  goalIntroVideoPath: string | null;
  goalVisualHomeEnabled: boolean;
  goalVisualAwayEnabled: boolean;
  scoreboardThemeJson: string | null;
  proofOfPlayBrandJson: string | null;
  displayCanvasWidth: number;
  displayCanvasHeight: number;
  displayScalingMode: "cover" | "contain" | "exact";
  displaySafeZoneVisible: boolean;
  displaySafeZoneMarginPx: number;
  uiLocale: "nl" | "en" | "fr" | "it" | "de";
  sponsorLayoutsJson: string | null;
  interfaceProfilesJson: string | null;
  displayExtrasJson: string | null;
  sponsorGuaranteeJson: string | null;
} & LiveCycleStored> {
  const defaults = defaultLiveCycle();
  const rows = await prisma.$queryRawUnsafe<Array<AppSettingsRow>>(
    `SELECT "id", "homeTeamId", "idleFallbackMediaId", "goalIntroVideoPath",
      "goalVisualHomeEnabled", "goalVisualAwayEnabled",
      "firstHalfScoreboardSec", "firstHalfSponsorSec",
      "halftimeScoreboardSec", "halftimeSponsorSec",
      "secondHalfScoreboardSec", "secondHalfSponsorSec",
      "scoreboardThemeJson", "proofOfPlayBrandJson",
      "displayCanvasWidth", "displayCanvasHeight",
      "displayScalingMode", "displaySafeZoneVisible", "displaySafeZoneMarginPx",
      "uiLocale", "sponsorLayoutsJson", "interfaceProfilesJson", "displayExtrasJson",
      "sponsorGuaranteeJson"
     FROM "AppSettings" WHERE "id" = 1`,
  );
  const row = rows[0];
  const normalizeMode = (raw: string | null | undefined): "cover" | "contain" | "exact" =>
    raw === "contain" || raw === "exact" ? raw : "cover";
  if (row) {
    return {
      id: row.id,
      homeTeamId: row.homeTeamId,
      idleFallbackMediaId: row.idleFallbackMediaId ?? null,
      goalIntroVideoPath: row.goalIntroVideoPath,
      goalVisualHomeEnabled: row.goalVisualHomeEnabled == null ? true : Boolean(row.goalVisualHomeEnabled),
      goalVisualAwayEnabled: row.goalVisualAwayEnabled == null ? false : Boolean(row.goalVisualAwayEnabled),
      scoreboardThemeJson: row.scoreboardThemeJson ?? null,
      proofOfPlayBrandJson: row.proofOfPlayBrandJson ?? null,
      firstHalfScoreboardSec: row.firstHalfScoreboardSec ?? defaults.firstHalfScoreboardSec,
      firstHalfSponsorSec: row.firstHalfSponsorSec ?? defaults.firstHalfSponsorSec,
      halftimeScoreboardSec: row.halftimeScoreboardSec ?? defaults.halftimeScoreboardSec,
      halftimeSponsorSec: row.halftimeSponsorSec ?? defaults.halftimeSponsorSec,
      secondHalfScoreboardSec: row.secondHalfScoreboardSec ?? defaults.secondHalfScoreboardSec,
      secondHalfSponsorSec: row.secondHalfSponsorSec ?? defaults.secondHalfSponsorSec,
      displayCanvasWidth: row.displayCanvasWidth ?? 1920,
      displayCanvasHeight: row.displayCanvasHeight ?? 1080,
      displayScalingMode: normalizeMode(row.displayScalingMode),
      displaySafeZoneVisible:
        row.displaySafeZoneVisible == null ? false : Boolean(row.displaySafeZoneVisible),
      displaySafeZoneMarginPx: row.displaySafeZoneMarginPx ?? 40,
      uiLocale: normalizeUiLocale(row.uiLocale),
      sponsorLayoutsJson: row.sponsorLayoutsJson ?? null,
      interfaceProfilesJson: row.interfaceProfilesJson ?? null,
      displayExtrasJson: row.displayExtrasJson ?? null,
      sponsorGuaranteeJson: row.sponsorGuaranteeJson ?? null,
    };
  }
  await prisma.$executeRawUnsafe(
    `INSERT OR IGNORE INTO "AppSettings" ("id", "homeTeamId") VALUES (1, NULL)`,
  );
  return {
    id: 1,
    homeTeamId: null,
    idleFallbackMediaId: null,
    goalIntroVideoPath: null,
    goalVisualHomeEnabled: true,
    goalVisualAwayEnabled: false,
    scoreboardThemeJson: null,
    proofOfPlayBrandJson: null,
    displayCanvasWidth: 1920,
    displayCanvasHeight: 1080,
    displayScalingMode: "cover",
    displaySafeZoneVisible: false,
    displaySafeZoneMarginPx: 40,
    uiLocale: "nl",
    sponsorLayoutsJson: null,
    interfaceProfilesJson: null,
    displayExtrasJson: null,
    sponsorGuaranteeJson: null,
    ...defaults,
  };
}

/** Reeksen uit `AppSettings.mediaSequencesJson` (lib/media-sequences.ts). */
async function readMediaSequences(): Promise<MediaSequence[]> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ v: string | null }>>(
      `SELECT "mediaSequencesJson" AS v FROM "AppSettings" WHERE "id" = 1`,
    );
    return parseMediaSequencesJson(rows[0]?.v ?? null);
  } catch {
    return [];
  }
}

async function writeMediaSequences(sequences: MediaSequence[]): Promise<MediaSequence[]> {
  await prisma.$executeRawUnsafe(`INSERT OR IGNORE INTO "AppSettings" ("id", "homeTeamId") VALUES (1, NULL)`);
  const serialized = serializeMediaSequences(sequences);
  await prisma.$executeRawUnsafe(`UPDATE "AppSettings" SET "mediaSequencesJson" = ? WHERE "id" = 1`, serialized);
  return parseMediaSequencesJson(serialized);
}

/**
 * Zet de reeksen in de rotatie: haalt hun bestanden op (alleen speelbare), met de fotoduur van hun
 * sponsor, en laat `applyMediaSequences` de rest doen.
 */
async function withMediaSequences(participants: Sponsor[]): Promise<Sponsor[]> {
  const sequences = await readMediaSequences();
  const ids = [...sequencedMediaIds(sequences)];
  if (ids.length === 0) return participants;
  const items = await prisma.mediaItem.findMany({
    where: { id: { in: ids } },
    include: { sponsor: { select: { name: true, imageDefaultSec: true } } },
  });
  const members = new Map<string, SequenceMember>();
  for (const item of items) {
    if (!item.active || !availableForPlayback(item)) continue;
    const { sponsor, ...media } = item;
    members.set(item.id, {
      media: { ...(media as unknown as MediaItem), sponsorName: sponsor?.name ?? null },
      imageDefaultSec: sponsor?.imageDefaultSec ?? undefined,
    });
  }
  return applyMediaSequences(participants, sequences, members);
}

async function setHomeTeamId(homeTeamId: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "homeTeamId" = ? WHERE "id" = 1`,
    homeTeamId,
  );
}

async function setIdleFallbackMediaId(mediaId: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "idleFallbackMediaId" = ? WHERE "id" = 1`,
    mediaId,
  );
}

/**
 * Zorgt dat de meegeleverde templates bestaan. Naam/label worden bijgewerkt zodat
 * updates van de app doorkomen, maar gebruikers-templates blijven ongemoeid en een
 * verwijderde built-in komt terug (ze zijn bedoeld als vertrekpunt).
 */
async function ensureBuiltInScoreboardTemplates(): Promise<void> {
  for (const row of builtInTemplateRows()) {
    await prisma.scoreboardTemplate.upsert({
      where: { id: row.id },
      update: {
        name: row.name,
        label: row.label,
        themeJson: row.themeJson,
        sortIndex: row.sortIndex,
        isBuiltIn: true,
      },
      create: row,
    });
  }
}

/**
 * "Probeer op scherm": een indeling die het stadionscherm tijdelijk toont zonder dat ze opgeslagen
 * is. Alleen in het geheugen; na de ingestelde tijd of een herstart is het scherm vanzelf terug.
 */
const THEME_PREVIEW_MAX_CHARS = 200_000;
let themePreview: { json: string; until: number; timer: ReturnType<typeof setTimeout> } | null = null;

function activeThemePreview(): { json: string; until: number } | null {
  if (!themePreview) return null;
  if (themePreview.until <= Date.now()) return null;
  return { json: themePreview.json, until: themePreview.until };
}

async function clearThemePreview(): Promise<void> {
  if (!themePreview) return;
  clearTimeout(themePreview.timer);
  themePreview = null;
  await touchState();
  await broadcastDisplayState();
}

/**
 * De opgeslagen schermindeling, in het geheugen, zodat ze op élke `display:state` mee kan.
 *
 * Het stadionscherm haalde haar alleen via `fetch("/api/settings")`, aangezwengeld door een
 * wissel van `DisplayState.updatedAt`. Drie stappen die allemaal moeten lukken, en die fetch
 * slikt zijn eigen fout: valt er één weg, dan blijft de wand stil op de oude indeling zonder
 * dat iemand iets ziet. De proef ("Probeer op scherm") ging altijd goed omdat ze deze korte
 * route al nam. Vandaar dat een club haar proef zag werken en haar opslag niet.
 *
 * `seeded` blijft false tot de indeling één keer uit SQLite gelezen is; tot dan laten we het
 * veld weg en valt het scherm terug op zijn eigen fetch.
 */
let liveThemeJson: string | null = null;
let liveThemeJsonSeeded = false;

function rememberThemeJson(json: string | null): void {
  liveThemeJson = json;
  liveThemeJsonSeeded = true;
}

/** Synchroon: de tick-loop zendt elke seconde uit en mag daar geen SQLite-lezing bij doen. */
function themeJsonForBroadcast(): { scoreboardThemeJson?: string | null } {
  return liveThemeJsonSeeded ? { scoreboardThemeJson: liveThemeJson } : {};
}

async function seedThemeJson(): Promise<void> {
  if (liveThemeJsonSeeded) return;
  try {
    const settings = await getAppSettings();
    rememberThemeJson(settings.scoreboardThemeJson ?? null);
  } catch {
    /** Lukt de lezing niet, dan blijft het veld weg en doet het scherm het op de oude manier. */
  }
}

/**
 * Na een schrijving de indeling teruglézen in plaats van onthouden wat we stuurden.
 *
 * Kruisen twee opslagen elkaar, dan bepaalt SQLite wie het laatst was, en de kopie moet die
 * volgen — niet degene wiens eigen waarde het laatst in het geheugen landde. Terugleggen is
 * ook zelfherstellend: elke volgende schrijving zet een afwijking weer recht. Opslagen zijn
 * zeldzaam (iemand klikt op Opslaan), dus de extra lezing kost niets waar het op aankomt.
 */
async function refreshThemeJsonFromDb(): Promise<void> {
  try {
    rememberThemeJson((await getAppSettings()).scoreboardThemeJson ?? null);
  } catch {
    /** Mislukt de lezing, dan laten we de kopie staan; de volgende schrijving leest opnieuw. */
  }
}

async function startThemePreview(json: string, seconds: number): Promise<number> {
  if (themePreview) clearTimeout(themePreview.timer);
  const until = Date.now() + seconds * 1000;
  const timer = setTimeout(() => {
    void clearThemePreview().catch(() => {});
  }, seconds * 1000);
  themePreview = { json, until, timer };
  await touchState();
  await broadcastDisplayState();
  return until;
}

/** Bestand van het logo van de eigen club, voor de overgangskaart in de livestream. */
export async function clubLogoFilePath(): Promise<string | null> {
  const s = await getAppSettings();
  if (!s.homeTeamId) return null;
  const team = await prisma.team.findUnique({ where: { id: s.homeTeamId }, select: { logoPath: true } });
  const stored = team?.logoPath?.trim();
  if (!stored) return null;
  const resolved = resolveMediaFile(stored);
  if (!resolved) return null;
  return path.isAbsolute(resolved) && fs.existsSync(resolved) ? resolved : null;
}

async function buildSettingsApiJson() {
  const s = await getAppSettings();
  const preview = activeThemePreview();
  let idleFallbackMedia: unknown = null;
  if (s.idleFallbackMediaId) {
    const m = await prisma.mediaItem.findUnique({ where: { id: s.idleFallbackMediaId } });
    if (m?.active) {
      idleFallbackMedia = {
        id: m.id,
        type: m.type,
        path: m.path,
        title: m.title,
        durationSec: m.durationSec,
        sponsorName: m.sponsorName,
        sponsorId: m.sponsorId,
        active: m.active,
        playAudio: m.playAudio,
        sponsorPhaseTagsJson: m.sponsorPhaseTagsJson,
        hideFromLibrary: m.hideFromLibrary,
        createdAt: m.createdAt.toISOString(),
      };
    }
  }
  let homeTeamBranding: {
    name: string;
    logoPath: string | null;
    primaryColor: string;
    secondaryColor: string;
  } | null = null;
  if (s.homeTeamId) {
    const t = await prisma.team.findUnique({
      where: { id: s.homeTeamId },
      select: { name: true, logoPath: true, primaryColor: true, secondaryColor: true },
    });
    if (t) {
      homeTeamBranding = {
        name: t.name,
        logoPath: t.logoPath,
        primaryColor: t.primaryColor,
        secondaryColor: t.secondaryColor,
      };
    }
  }
  return {
    homeTeamId: s.homeTeamId,
    goalIntroVideoPath: s.goalIntroVideoPath,
    goalVisualHomeEnabled: s.goalVisualHomeEnabled,
    goalVisualAwayEnabled: s.goalVisualAwayEnabled,
    firstHalfScoreboardSec: s.firstHalfScoreboardSec,
    firstHalfSponsorSec: s.firstHalfSponsorSec,
    halftimeScoreboardSec: s.halftimeScoreboardSec,
    halftimeSponsorSec: s.halftimeSponsorSec,
    secondHalfScoreboardSec: s.secondHalfScoreboardSec,
    secondHalfSponsorSec: s.secondHalfSponsorSec,
    scoreboardThemeJson: s.scoreboardThemeJson,
    scoreboardThemePreviewJson: preview?.json ?? null,
    scoreboardThemePreviewUntil: preview?.until ?? null,
    proofOfPlayBrandJson: s.proofOfPlayBrandJson,
    displayCanvasWidth: s.displayCanvasWidth,
    displayCanvasHeight: s.displayCanvasHeight,
    displayScalingMode: s.displayScalingMode,
    displaySafeZoneVisible: s.displaySafeZoneVisible,
    displaySafeZoneMarginPx: s.displaySafeZoneMarginPx,
    idleFallbackMediaId: s.idleFallbackMediaId,
    idleFallbackMedia,
    homeTeamBranding,
    uiLocale: s.uiLocale,
    sponsorLayoutsJson: s.sponsorLayoutsJson,
    interfaceProfilesJson: s.interfaceProfilesJson,
    displayExtrasJson: s.displayExtrasJson,
    sponsorGuaranteeJson: serializeSponsorGuaranteeSettings(
      parseSponsorGuaranteeSettings(s.sponsorGuaranteeJson),
    ),
  };
}

async function setUiLocale(locale: "nl" | "en" | "fr" | "it" | "de") {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "uiLocale" = ? WHERE "id" = 1`,
    locale,
  );
  try {
    opts?.onUiLocaleChanged?.(locale);
  } catch {
    /* menu rebuild best-effort */
  }
}

export async function getUiLocale(): Promise<"nl" | "en" | "fr" | "it" | "de"> {
  const s = await getAppSettings();
  return normalizeUiLocale(s.uiLocale);
}

async function setGoalIntroVideoPath(videoPath: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "goalIntroVideoPath" = ? WHERE "id" = 1`,
    videoPath,
  );
}

async function setGoalVisualEnabled(side: "home" | "away", enabled: boolean) {
  const column = side === "home" ? "goalVisualHomeEnabled" : "goalVisualAwayEnabled";
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "${column}" = ? WHERE "id" = 1`,
    enabled ? 1 : 0,
  );
}

async function setDisplayCanvas(patch: {
  width?: number;
  height?: number;
  mode?: "cover" | "contain" | "exact";
  safeZoneVisible?: boolean;
  safeZoneMarginPx?: number;
}) {
  const columns: string[] = [];
  const values: (number | string)[] = [];
  if (typeof patch.width === "number" && Number.isFinite(patch.width)) {
    columns.push(`"displayCanvasWidth" = ?`);
    values.push(Math.max(320, Math.round(patch.width)));
  }
  if (typeof patch.height === "number" && Number.isFinite(patch.height)) {
    columns.push(`"displayCanvasHeight" = ?`);
    values.push(Math.max(240, Math.round(patch.height)));
  }
  if (patch.mode === "cover" || patch.mode === "contain" || patch.mode === "exact") {
    columns.push(`"displayScalingMode" = ?`);
    values.push(patch.mode);
  }
  if (typeof patch.safeZoneVisible === "boolean") {
    columns.push(`"displaySafeZoneVisible" = ?`);
    values.push(patch.safeZoneVisible ? 1 : 0);
  }
  if (
    typeof patch.safeZoneMarginPx === "number" &&
    Number.isFinite(patch.safeZoneMarginPx)
  ) {
    columns.push(`"displaySafeZoneMarginPx" = ?`);
    values.push(Math.max(0, Math.round(patch.safeZoneMarginPx)));
  }
  if (columns.length === 0) return;
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET ${columns.join(", ")} WHERE "id" = 1`,
    ...values,
  );
}

async function setLiveCyclePhasing(next: LiveCycleStored) {
  const c = clampLiveCyclePhasing(next);
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET
      "firstHalfScoreboardSec" = ?,
      "firstHalfSponsorSec" = ?,
      "halftimeScoreboardSec" = ?,
      "halftimeSponsorSec" = ?,
      "secondHalfScoreboardSec" = ?,
      "secondHalfSponsorSec" = ?
     WHERE "id" = 1`,
    c.firstHalfScoreboardSec,
    c.firstHalfSponsorSec,
    c.halftimeScoreboardSec,
    c.halftimeSponsorSec,
    c.secondHalfScoreboardSec,
    c.secondHalfSponsorSec,
  );
}

/**
 * Clubbuild (bv. RAFC): een database zonder eigen schermindeling krijgt de indeling van de club. Een
 * indeling die de club al bewaarde, blijft staan; de clubindeling staat dan in de bibliotheek.
 */
async function seedClubLayoutIfMissing() {
  const template = CLUB_BRAND?.layoutTemplate;
  if (!template) return;
  try {
    const settings = await getAppSettings();
    if (settings.scoreboardThemeJson) return;
    await setScoreboardThemeJson(JSON.stringify(template.theme));
    requireOpts().log(`[layout] standaardindeling ${template.name} gezet`);
  } catch (err) {
    requireOpts().log(`[layout] clubindeling zetten mislukt: ${String(err)}`);
  }
}

async function setScoreboardThemeJson(json: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "scoreboardThemeJson" = ? WHERE "id" = 1`,
    json,
  );
  await refreshThemeJsonFromDb();
}

async function setProofOfPlayBrandJson(json: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "proofOfPlayBrandJson" = ? WHERE "id" = 1`,
    json,
  );
}

async function setSponsorLayoutsJson(json: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "sponsorLayoutsJson" = ? WHERE "id" = 1`,
    json,
  );
}

async function setInterfaceProfilesJson(json: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "interfaceProfilesJson" = ? WHERE "id" = 1`,
    json,
  );
}

async function setDisplayExtrasJson(json: string | null) {
  await prisma.$executeRawUnsafe(
    `UPDATE "AppSettings" SET "displayExtrasJson" = ? WHERE "id" = 1`,
    json,
  );
}

/**
 * Een mededeling die bij het afsluiten nog aan stond, hoort na een herstart niet opnieuw op het
 * stadionscherm te verschijnen: de operator weet niet meer dat ze er staat.
 */
async function resetAnnouncementOnStartup(): Promise<void> {
  const settings = await getAppSettings();
  const extras = displayExtrasFromJson(settings.displayExtrasJson);
  if (!extras.announcement.active) return;
  await setDisplayExtrasJson(
    serializeDisplayExtras({ ...extras, announcement: { ...extras.announcement, active: false, until: null } }),
  );
}

/**
 * Ververst alleen `updatedAt`: clients (Match-tab, display) hangen daaraan voor hun refetch.
 *
 * Loopt in de commandowachtrij en schrijft niets anders terug. Vroeger las dit de stand, en schreef
 * het daarna `mode` opnieuw weg: een commando dat er net tussen viel (bv. een moduswissel) werd zo
 * teruggedraaid.
 */
async function touchState() {
  await enqueueStateWrite(async () => {
    const state = await getStateRow();
    await prisma.displayState.update({
      where: { id: 1 },
      data: { updatedAt: nextStateUpdatedAt(state.updatedAt) },
    });
  });
}

/** Bij herstart: als een volleybalset al loopt zonder opgeslagen cue-klok, start vanaf nu. */
async function seedLiveWallCueClockIfMissing(): Promise<void> {
  const state = await getStateRow();
  if (!state.matchId) return;
  if (state.liveWallCueOrigin != null || state.liveWallCueBlock != null) return;
  const match = await prisma.match.findUnique({
    where: { id: state.matchId },
    select: { id: true, status: true, sport: true },
  });
  if (!match) return;
  const clock = nextLiveWallCueClock(
    liveWallCueClockFromPersisted({
      matchId: state.matchId,
      block: state.liveWallCueBlock,
      origin: state.liveWallCueOrigin,
      frozenSec: state.liveWallCueFrozenSec,
    }),
    {
      matchId: match.id,
      status: match.status,
      timerMode: getSportProfile(match.sport).timerMode,
      nowMs: Date.now(),
    },
  );
  if (clock.block == null && clock.originMs == null) return;
  await prisma.displayState.update({
    where: { id: 1 },
    data: liveWallCuePersistPatch(clock),
  });
}

/** Bij herstart: time-cues Voor/Na wedstrijd mogen niet op 0:00 blijven hangen. */
async function seedCuePhaseClocksIfMissing(): Promise<void> {
  const state = await getStateRow();
  if (!state.matchId) return;
  const match = await prisma.match.findUnique({
    where: { id: state.matchId },
    select: { status: true },
  });
  if (!match) return;
  const now = new Date();
  const data: { preMatchStartedAt?: Date; postMatchStartedAt?: Date } = {};
  if (isPrematchCuePhase(match.status) && state.preMatchStartedAt == null) {
    data.preMatchStartedAt = now;
  }
  if (isPostMatchCuePhase(match.status) && state.postMatchStartedAt == null) {
    data.postMatchStartedAt = now;
  }
  if (Object.keys(data).length === 0) return;
  await prisma.displayState.update({ where: { id: 1 }, data });
}

/** Bij app-opstart laatste Scorebord+sponsors-voorkeur herstellen; geen eenmalige clips. */
async function resetAutoSponsorModeOnStartup(): Promise<void> {
  const state = await getStateRow();
  let matchStatus: string | null = null;
  if (state.matchId) {
    const match = await prisma.match.findUnique({
      where: { id: state.matchId },
      select: { status: true },
    });
    matchStatus = match?.status ?? null;
  }
  const patch = startupDisplayStatePatch({
    matchId: state.matchId,
    mode: state.mode,
    activeMediaId: state.activeMediaId,
    preferSponsorRotation: state.preferSponsorRotation,
    matchStatus,
  });
  if (!patch) return;
  await prisma.displayState.update({
    where: { id: 1 },
    data: {
      mode: patch.mode,
      activeMediaId: patch.activeMediaId,
      activePlayerId: null,
      activeGoalScorerId: null,
      activeCardColor: null,
      activeSubInId: null,
      activeSubOutId: null,
      substitutionQueueJson: "[]",
    },
  });
}

/** Display loskoppelen wanneer een wedstrijd wordt afgesloten of verwijderd. */
async function detachDisplayStateForMatchId(matchId: string): Promise<void> {
  const state = await prisma.displayState.findUnique({ where: { id: 1 } });
  if (!state?.matchId || state.matchId !== matchId) return;
  await prisma.displayState.update({
    where: { id: 1 },
    data: {
      updatedAt: nextStateUpdatedAt(state.updatedAt),
      matchId: null,
      mode: "IDLE",
      activePlayerId: null,
      activeSubOutId: null,
      activeSubInId: null,
      substitutionQueueJson: "[]",
      activeGoalScorerId: null,
      activeMediaId: null,
      timerRunning: false,
      timerStartedAt: null,
      timerBaseSec: 0,
      shotClockRunning: false,
      shotClockStartedAt: null,
      shotClockBaseSec: 0,
      ...pausePenaltyAt("home", 0),
      ...pausePenaltyAt("away", 0),
      ...clearTimeoutClock(),
      ...liveWallCuePersistPatch(emptyLiveWallCueClock()),
      preMatchStartedAt: null,
      postMatchStartedAt: null,
    },
  });
  resetSponsorLedger();
}

/** If DisplayState still points at a deleted match, clear it so the UI never 404-loops. */
async function repairOrphanDisplayMatchId(): Promise<void> {
  const state = await prisma.displayState.findUnique({ where: { id: 1 } });
  if (!state?.matchId) return;
  const exists = await prisma.match.findUnique({
    where: { id: state.matchId },
    select: { id: true, closedAt: true },
  });
  if (exists && !exists.closedAt) return;
  await prisma.displayState.update({
    where: { id: 1 },
    data: {
      matchId: null,
      mode: "IDLE",
      activePlayerId: null,
      activeSubOutId: null,
      activeSubInId: null,
      substitutionQueueJson: "[]",
      activeGoalScorerId: null,
      activeMediaId: null,
      timerRunning: false,
      timerStartedAt: null,
      timerBaseSec: 0,
      ...pausePenaltyAt("home", 0),
      ...pausePenaltyAt("away", 0),
      ...clearTimeoutClock(),
      ...liveWallCuePersistPatch(emptyLiveWallCueClock()),
      preMatchStartedAt: null,
      postMatchStartedAt: null,
    },
  });
  resetSponsorLedger();
}

type DisplayStateRow = Awaited<ReturnType<typeof getStateRow>>;

/**
 * In-memory kopie van DisplayState voor de tick-loop. Elke broadcast (na elk commando en elke
 * API-mutatie die `touchState`/`broadcastDisplayState` aanroept) verst hem; als vangnet leest de
 * tick-loop hem hoogstens elke seconde opnieuw uit SQLite.
 */
let cachedState: DisplayStateRow | null = null;
let cachedStateAt = 0;
const STATE_CACHE_MAX_AGE_MS = 1000;

async function getStateRowCached(): Promise<DisplayStateRow> {
  const now = Date.now();
  if (cachedState && now - cachedStateAt < STATE_CACHE_MAX_AGE_MS) return cachedState;
  const fresh = await getStateRow();
  cachedState = fresh;
  cachedStateAt = now;
  return fresh;
}

function rememberState(state: DisplayStateRow) {
  cachedState = state;
  cachedStateAt = Date.now();
}

export async function getDisplaySnapshot() {
  const state = await getStateRow();
  rememberState(state);
  await seedThemeJson();
  const preview = activeThemePreview();
  return {
    ...serializeDisplayState(state),
    themePreviewJson: preview?.json ?? null,
    themePreviewUntil: preview?.until ?? null,
    ...themeJsonForBroadcast(),
  };
}

/**
 * Schermtoestand voor de Stream Deck-knoppen. Die kijken een paar keer per seconde, dus dit leest de
 * gedeelde kopie (elk commando en elke tick ververst die) en niet telkens de database.
 */
export async function getDeckState() {
  return serializeDisplayState(await getStateRowCached());
}

/** Wat een Stream Deck-knop van de wedstrijd moet weten: stand, periode en tellers, zonder spelers of events. */
export async function getMatchForDeck(matchId: string) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    select: {
      sport: true,
      status: true,
      currentPeriod: true,
      periodDurationSec: true,
      homeScore: true,
      awayScore: true,
      homeFouls: true,
      awayFouls: true,
      homeTimeouts: true,
      awayTimeouts: true,
      setsToWin: true,
      timeoutsPerSet: true,
      homeTeam: { select: { shortName: true } },
      awayTeam: { select: { shortName: true } },
    },
  });
  if (!match) return null;
  const { homeTeam, awayTeam, ...rest } = match;
  return { ...rest, homeName: homeTeam?.shortName ?? "", awayName: awayTeam?.shortName ?? "" };
}

/**
 * De snelle mediaknoppen voor de Stream Deck: de vastgepinde media uit de regie, in haar volgorde.
 * Zelfde selectie als het regiepaneel: alleen media die aan staan en in de bibliotheek zichtbaar zijn.
 */
export async function getQuickButtonsForDeck(pinnedMediaIds: string[]) {
  if (pinnedMediaIds.length === 0) return [];
  const media = await prisma.mediaItem.findMany({
    where: { id: { in: pinnedMediaIds }, active: true, hideFromLibrary: false },
    select: { id: true, title: true, quickButtonLabel: true },
  });
  return quickMediaButtons(pinnedMediaIds, media);
}

export async function broadcastDisplayState() {
  const state = await getDisplaySnapshot();
  sendAll("display:state", state);
  return state;
}

function broadcastHorn(reason: HornPayload["reason"]) {
  const payload: HornPayload = { reason, atMs: Date.now() };
  sendAll("display:horn", payload);
}

type TickMatchInfo = {
  id: string;
  sport: string;
  currentPeriod: number;
  periodDurationSec: number;
  halfBreakSec: number;
  shortBreakSec: number;
  status: string;
};

let tickMatchCache: { key: string; match: TickMatchInfo | null } | null = null;

/** Match-gegevens voor de tick-loop; cache-sleutel = matchId + DisplayState.updatedAt (elk commando bumpt die). */
async function tickMatchInfo(state: DisplayStateRow): Promise<TickMatchInfo | null> {
  if (!state.matchId) return null;
  const key = `${state.matchId}:${state.updatedAt.getTime()}`;
  if (tickMatchCache && tickMatchCache.key === key) return tickMatchCache.match;
  const match = await prisma.match.findUnique({
    where: { id: state.matchId },
    select: {
      id: true,
      sport: true,
      currentPeriod: true,
      periodDurationSec: true,
      halfBreakSec: true,
      shortBreakSec: true,
      status: true,
    },
  });
  tickMatchCache = { key, match };
  return match;
}

/**
 * Wall-clock vs. monotone klok. Windows-tijdsync of een handmatige klokwijziging verschuift
 * `Date.now()`; `performance.now()` niet. Springt de wall-clock meer dan een seconde weg van de
 * monotone klok terwijl de wedstrijdklok loopt, dan verankeren we de klok opnieuw op de monotone tijd.
 */
let clockGuardWallMs = Date.now();
let clockGuardMonoMs = performance.now();

function detectWallClockJumpMs(): number {
  const wall = Date.now();
  const mono = performance.now();
  const jump = (wall - clockGuardWallMs) - (mono - clockGuardMonoMs);
  clockGuardWallMs = wall;
  clockGuardMonoMs = mono;
  return jump;
}

type TickStateWrite = (
  state: DisplayStateRow,
  data: Record<string, unknown>,
) => Promise<DisplayStateRow>;

type TickOutcome = {
  state: DisplayStateRow;
  mutated: boolean;
  horns: HornPayload["reason"][];
  logs: string[];
};

/** De voorcontrole van de tick-loop gooit dit zodra er iets te schrijven valt. */
const TICK_NEEDS_WRITE = Symbol("tick-needs-write");

const tickProbeWrite: TickStateWrite = async () => {
  throw TICK_NEEDS_WRITE;
};

const tickDatabaseWrite: TickStateWrite = (state, data) =>
  prisma.displayState.update({
    where: { id: 1 },
    data: { ...data, updatedAt: nextStateUpdatedAt(state.updatedAt) },
  });

/**
 * Wat de tick-loop aan de stand verandert: klokken opnieuw verankeren na een sprong van de
 * systeemklok, de wedstrijdklok stoppen op 00:00, en aflopende shotclock, straftijd, time-out en
 * pauze afsluiten. Schrijven gaat via `write`; claxons en logregels komen terug zodat de aanroeper
 * ze pas geeft als de schrijfactie echt gebeurd is.
 */
async function applyTickStateChanges(
  initial: DisplayStateRow,
  now: number,
  jumpMs: number,
  write: TickStateWrite,
): Promise<TickOutcome> {
  let state = initial;
  let mutated = false;
  const horns: HornPayload["reason"][] = [];
  const logs: string[] = [];

  if (Math.abs(jumpMs) > 1000) {
    const anyRunning =
      state.timerRunning || state.shotClockRunning || state.homePenaltyRunning ||
      state.awayPenaltyRunning || state.timeoutRunning || state.breakRunning;
    logs.push(`[clock-guard] systeemklok sprong ${Math.round(jumpMs)} ms${anyRunning ? " — lopende klokken opnieuw verankerd" : ""}`);
    if (anyRunning) {
      // Elke lopende klok krijgt de waarde van vóór de sprong (elapsed op basis van de tijd vóór de sprong)
      // en start opnieuw vanaf nu, zodat er geen seconden bijkomen of verdwijnen.
      const before = now - jumpMs;
      const data: Record<string, unknown> = {};
      if (state.timerRunning) Object.assign(data, runFrom(computeElapsedSeconds(state, before)));
      if (state.shotClockRunning) Object.assign(data, runShotClockFrom(computeShotClockSeconds(state, before)));
      if (state.homePenaltyRunning) {
        const rem = computePenaltySeconds(penaltyStateFor(state, "home"), before);
        Object.assign(data, { homePenaltyStartedAt: new Date(now), homePenaltyBaseSec: rem });
      }
      if (state.awayPenaltyRunning) {
        const rem = computePenaltySeconds(penaltyStateFor(state, "away"), before);
        Object.assign(data, { awayPenaltyStartedAt: new Date(now), awayPenaltyBaseSec: rem });
      }
      if (state.timeoutRunning) {
        const rem = computeTimeoutSeconds(state, before);
        Object.assign(data, { timeoutStartedAt: new Date(now), timeoutBaseSec: rem });
      }
      if (state.breakRunning) {
        const rem = computeBreakSeconds(state, before);
        Object.assign(data, { breakStartedAt: new Date(now), breakBaseSec: rem });
      }
      state = await write(state, data);
      mutated = true;
    }
  }

  // Aftellende wedstrijdklok: automatisch stoppen op 00:00 en horn.
  if (state.timerRunning) {
    const match = await tickMatchInfo(state);
    if (match) {
      const profile = getSportProfile(match.sport);
      if (profile.timerMode === "COUNT_DOWN") {
        const duration = periodDurationSecFor(match.sport, match.currentPeriod, match.periodDurationSec);
        if (duration > 0 && computeElapsedSeconds(state, now) >= duration) {
          const data: Record<string, unknown> = { ...stopAt(duration) };
          if (state.shotClockRunning) Object.assign(data, pauseShotClockAt(computeShotClockSeconds(state, now)));
          if (profile.penaltyFollowsClock) {
            if (state.homePenaltyRunning) {
              Object.assign(data, pausePenaltyAt("home", computePenaltySeconds(penaltyStateFor(state, "home"), now)));
            }
            if (state.awayPenaltyRunning) {
              Object.assign(data, pausePenaltyAt("away", computePenaltySeconds(penaltyStateFor(state, "away"), now)));
            }
          }
          const interval = basketballIntervalBreak(match);
          if (interval) Object.assign(data, runBreakFrom(interval.seconds, interval.warnAt30));
          state = await write(state, data);
          mutated = true;
          if (!officialClockHornMute.game) horns.push("period_end");
          logs.push(`[tick] periode-einde: klok gestopt op 00:00 (${match.sport} periode ${match.currentPeriod})`);
        }
      }
    }
  }

  if (state.shotClockRunning && computeShotClockSeconds(state, now) <= 0) {
    state = await write(state, pauseShotClockAt(0));
    mutated = true;
    if (!officialClockHornMute.shot) horns.push("shot_clock");
  }
  if (state.homePenaltyRunning && computePenaltySeconds(penaltyStateFor(state, "home"), now) <= 0) {
    state = await write(state, pausePenaltyAt("home", 0));
    mutated = true;
  }
  if (state.awayPenaltyRunning && computePenaltySeconds(penaltyStateFor(state, "away"), now) <= 0) {
    state = await write(state, pausePenaltyAt("away", 0));
    mutated = true;
  }
  if (state.timeoutRunning) {
    const timeoutLeft = computeTimeoutSeconds(state, now);
    if (timeoutLeft <= 0) {
      state = await write(state, clearTimeoutClock());
      mutated = true;
      horns.push("timeout_end");
    } else if (!state.timeoutWarnSent && state.timeoutBaseSec - timeoutLeft >= 50) {
      state = await write(state, { timeoutWarnSent: true });
      mutated = true;
      horns.push("timeout_warning");
    }
  }
  if (state.breakRunning) {
    const breakLeft = computeBreakSeconds(state, now);
    if (breakLeft <= 0) {
      state = await write(state, clearBreakClock());
      mutated = true;
      horns.push("break_end");
    } else if (state.breakWarnArmed && !state.breakWarnSent && breakLeft <= 30) {
      state = await write(state, { breakWarnSent: true });
      mutated = true;
      horns.push("break_warning");
    }
  }

  return { state, mutated, horns, logs };
}

function startTickLoop() {
  if (tickInterval) return;
  let tickInFlight = false;
  let lastTickBroadcastAt = 0;
  clockGuardWallMs = Date.now();
  clockGuardMonoMs = performance.now();
  tickInterval = setInterval(async () => {
    if (tickInFlight) return;
    tickInFlight = true;
    try {
      const cached = await getStateRowCached();
      const now = Date.now();
      const jumpMs = detectWallClockJumpMs();

      // Voorcontrole op de gecachte stand: meestal valt er niets te schrijven en blijft de database
      // met rust. Is er wel iets, dan gebeurt het in de commandowachtrij op de stand van dát moment.
      // Zo overschrijft de tick-loop geen commando dat net is uitgevoerd, bv. een shotclock-reset
      // op het ogenblik dat de oude shotclock op 0 kwam.
      let outcome: TickOutcome;
      try {
        outcome = await applyTickStateChanges(cached, now, jumpMs, tickProbeWrite);
      } catch (err) {
        if (err !== TICK_NEEDS_WRITE) throw err;
        outcome = await enqueueStateWrite(async () =>
          applyTickStateChanges(await getStateRow(), Date.now(), jumpMs, tickDatabaseWrite),
        );
        // Ook zonder wijziging is dit de verse stand: de cache liep kennelijk achter.
        rememberState(outcome.state);
      }
      const state = outcome.state;
      const mutated = outcome.mutated;
      for (const line of outcome.logs) requireOpts().log(line);
      for (const horn of outcome.horns) broadcastHorn(horn);

      if (mutated) {
        rememberState(state);
        const preview = activeThemePreview();
        sendAll("display:state", {
          ...serializeDisplayState(state),
          themePreviewJson: preview?.json ?? null,
          themePreviewUntil: preview?.until ?? null,
          ...themeJsonForBroadcast(),
        });
      }
      const clocksLive =
        state.timerRunning ||
        state.shotClockRunning ||
        state.homePenaltyRunning ||
        state.awayPenaltyRunning ||
        state.timeoutRunning ||
        state.breakRunning;
      if (!clocksLive && now - lastTickBroadcastAt < 2000) return;
      const tick: TickPayload = {
        elapsed: computeElapsedSeconds(state),
        running: state.timerRunning,
        startedAt: state.timerStartedAt ? state.timerStartedAt.toISOString() : null,
        baseSec: state.timerBaseSec,
        serverNow: Date.now(),
      };
      sendAll("display:tick", tick);
      lastTickBroadcastAt = now;
    } catch (err) {
      requireOpts().log(`[tick] ${String(err)}`);
    } finally {
      tickInFlight = false;
    }
  }, 250);
}

/** Vóór een bestandskopie van stadium.db: WAL leegschrijven zodat de kopie compleet is. */
export async function checkpointDatabaseForBackup(): Promise<void> {
  await checkpointSqlite();
}

/** Media en beelden die buiten de uploads-map staan: die moeten mee in een venue-back-up. */
export async function listExternalFilesForBackup(): Promise<string[]> {
  return listExternalFileReferences(prisma);
}

/**
 * Na het terugzetten van een back-up: verwijs naar de teruggezette kopieën in uploads en kijk na of
 * alle media opent. Zie `finishPendingRestore`.
 */
export async function finishVenueRestore(opts: { userDataDir: string; uploadsDir: string }): Promise<RestoreFinishResult> {
  const result = await finishPendingRestore(prisma, {
    ...opts,
    canOpen: async (file, kind) => (await checkMediaFile(file, kind)).record?.status === "ok",
  });
  // Ook na een onderbroken padwijziging: een deel van de paden kan al nieuw zijn.
  if (result.kind !== "none" && Object.keys(result.followup.remap).length > 0) {
    await touchState();
    await broadcastDisplayState();
  }
  return result;
}

/** Loopt er nu een wedstrijd? Dan geen ingrepen die de app herstarten. */
export async function isMatchInPlayNow(): Promise<boolean> {
  const state = await getStateRow();
  if (!state.matchId) return false;
  const match = await prisma.match.findUnique({
    where: { id: state.matchId },
    select: { status: true, closedAt: true },
  });
  return isMatchInPlay(
    match ? { status: match.status, closedAt: match.closedAt ? match.closedAt.toISOString() : null } : null,
  );
}

/** Gegevens van één wedstrijd voor een wedstrijdpakket, en de bestanden waarnaar ze verwijzen. */
export async function collectMatchPackageForExport(matchId: string, appVersion: string) {
  return collectMatchPackage(prisma, matchId, { appVersion });
}

/**
 * Wat inlezen van een wedstrijdpakket zou doen. `inPlay`: dezelfde wedstrijd speelt nu op het
 * scherm; die mag een pakket niet overschrijven.
 */
export async function planMatchPackageImport(pkg: MatchPackage): Promise<{ plan: MatchImportPlan; inPlay: boolean }> {
  const plan = await planMatchImport(prisma, pkg);
  const state = await getStateRow();
  const inPlay = plan.matchExists && state.matchId === plan.matchId && (await isMatchInPlayNow());
  return { plan, inPlay };
}

/** Voegt een wedstrijdpakket samen met de database, in één transactie. */
export async function applyMatchPackageImport(pkg: MatchPackage, remap: Record<string, string>): Promise<MatchImportResult> {
  const { inPlay } = await planMatchPackageImport(pkg);
  if (inPlay) throw new Error("match_in_play");
  const result = await prisma.$transaction((tx) => applyMatchImport(tx, pkg, remap), {
    maxWait: 10_000,
    timeout: 60_000,
  });
  await touchState();
  await broadcastDisplayState();
  return result;
}

export async function initDesktopRuntime(runtimeOptions: RuntimeOptions) {
  opts = runtimeOptions;
  await ensureSqliteSchema(runtimeOptions.log);
  await ensureBaseData();
  await seedClubLayoutIfMissing();
  await migrateAppSettingsLiveCycleFromLegacy();
  await repairOrphanDisplayMatchId();
  await resetAutoSponsorModeOnStartup();
  await resetAnnouncementOnStartup();
  await seedLiveWallCueClockIfMissing();
  await seedCuePhaseClocksIfMissing();
  await refreshSponsorGuaranteeSettings();
  await recoverSponsorPlaysOnStartup();
  await restoreSponsorLedgerOnStartup();
  await snapshotPhaseBookingsForCurrentMatch();
  startTickLoop();
  await broadcastDisplayState();
  broadcastSponsorLedger();
  // Niet afwachten: elke video krijgt een probe en risicovideo's worden omgezet (tot minuten per
  // stuk). Wie daarop wacht, houdt de vensters tegen, ook bij een herstart midden in een wedstrijd.
  // De omzetting meldt zelf een nieuwe stand zodra er een pad veranderd is.
  void prepareRiskyVideosInBackground();
  // Kopieën voor het stadionscherm bijwerken als de club die koos (wacht zelf tot na een wedstrijd).
  void queueAllDisplayCopies();
}

async function persistPreparedVideo(
  item: { id: string; title: string; path: string; durationSec: number },
  opts?: { force?: boolean },
): Promise<boolean> {
  const prepared = await prepareVideoForDisplay(item.path, opts);
  if (!prepared.transcoded) {
    if (prepared.reason === "ok" && item.path) {
      await prisma.mediaItem.update({
        where: { id: item.id },
        data: { playbackWarning: null },
      });
    }
    if (prepared.validationFailed) {
      requireOpts().log(
        `[media] omgezette kopie van ${item.title} niet volledig afspeelbaar (${prepared.validationFailed}): origineel blijft`,
      );
    }
    return false;
  }
  await prisma.mediaItem.update({
    where: { id: item.id },
    data: {
      path: prepared.path,
      durationSec: prepared.durationSec
        ? Math.max(1, Math.round(prepared.durationSec))
        : item.durationSec,
      playbackWarning: null,
      // De kopie is net volledig gedecodeerd: niet nog eens controleren.
      mediaCheckJson: prepared.check ? JSON.stringify(prepared.check) : null,
    },
  });
  requireOpts().log(
    `[media] omgezet voor display ${item.title} → ${path.basename(prepared.path)} (${prepared.reason})`,
  );
  return true;
}

async function prepareRiskyVideosInBackground() {
  try {
    const videos = await prisma.mediaItem.findMany({
      where: { type: "VIDEO" },
      select: { id: true, title: true, path: true, durationSec: true, playbackWarning: true },
    });
    let changed = 0;
    for (const listed of videos) {
      // Dit loopt terwijl de app al in gebruik is: lees het item opnieuw, want het kan intussen
      // verwijderd zijn of een ander pad hebben. Eén item dat mislukt, houdt de rest niet tegen.
      try {
        const item = await prisma.mediaItem.findUnique({
          where: { id: listed.id },
          select: { id: true, title: true, path: true, durationSec: true, playbackWarning: true, type: true },
        });
        if (!item || item.type !== "VIDEO") continue;
        const inspect = await inspectVideoForDisplay(item.path);
        if (!isDisplayPlaybackRisk(inspect.reason)) {
          const warning = playbackWarningForReason(inspect.reason);
          if ((item.playbackWarning ?? null) !== warning) {
            await prisma.mediaItem.update({
              where: { id: item.id },
              data: { playbackWarning: warning },
            });
          }
          continue;
        }
        if (await persistPreparedVideo(item)) changed += 1;
      } catch (err) {
        requireOpts().log(`[media] automatische omzetting ${listed.title} mislukt: ${String(err)}`);
      }
    }
    if (changed > 0) {
      await touchState();
      await broadcastDisplayState();
    }
  } catch (err) {
    requireOpts().log(`[media] automatische omzetting mislukt: ${String(err)}`);
  }
  // Daarna elk bestand volledig decoderen; wat sinds de vorige keer niet veranderde, wordt overgeslagen.
  try {
    const all = await prisma.mediaItem.findMany({ select: { id: true } });
    queueMediaCheck(...all.map((m) => m.id));
  } catch (err) {
    requireOpts().log(`[media] controle plannen mislukt: ${String(err)}`);
  }
}

/** Media die nog volledig gedecodeerd moet worden (na import, vervangen of bij het opstarten). */
const mediaCheckQueue = new Set<string>();
/**
 * Bestanden die in deze sessie zijn toegevoegd of vervangen en nog niet gecontroleerd zijn. Ze
 * spelen pas na hun controle (zie `isPlayableMedia`), en de controle wacht niet op het einde van
 * de wedstrijd: zo kan een club tijdens de wedstrijd clips toevoegen zonder dat er een haperende
 * clip op het scherm komt.
 */
const urgentMediaChecks = new Set<string>();
let mediaCheckWorkerRunning = false;
let mediaCheckRetryTimer: ReturnType<typeof setTimeout> | null = null;
/** Tijdens een wedstrijd wachten we; zo vaak kijken we of hij voorbij is. */
const MEDIA_CHECK_RETRY_MS = 60_000;

function queueMediaCheck(...ids: string[]) {
  for (const id of ids) if (id) mediaCheckQueue.add(id);
  startMediaCheckWorker();
}

/** Nieuw of vervangen bestand: meteen controleren, ook tijdens een wedstrijd, en pas daarna afspelen. */
// --- Kleinere kopieën voor het stadionscherm (lib/display-copy.ts) ---------------------------------

async function readDisplayCopyHeight(): Promise<DisplayCopyHeight | null> {
  try {
    const rows = await prisma.$queryRawUnsafe<Array<{ v: number | null }>>(
      `SELECT "displayCopyHeight" AS v FROM "AppSettings" WHERE "id" = 1`,
    );
    return normalizeDisplayCopyHeight(rows[0]?.v ?? null);
  } catch {
    return null;
  }
}

/** Video's die nog een kopie moeten krijgen. Nooit tijdens een wedstrijd: omzetten kost veel rekenwerk. */
const displayCopyQueue = new Set<string>();
let displayCopyWorkerRunning = false;
let displayCopyRetryTimer: ReturnType<typeof setTimeout> | null = null;

function queueDisplayCopy(...ids: string[]) {
  for (const id of ids) if (id) displayCopyQueue.add(id);
  startDisplayCopyWorker();
}

async function queueAllDisplayCopies() {
  try {
    const videos = await prisma.mediaItem.findMany({ where: { type: "VIDEO" }, select: { id: true } });
    queueDisplayCopy(...videos.map((v) => v.id));
  } catch (err) {
    requireOpts().log(`[media] kopieën plannen mislukt: ${String(err)}`);
  }
}

function startDisplayCopyWorker() {
  if (displayCopyWorkerRunning || displayCopyRetryTimer || displayCopyQueue.size === 0) return;
  displayCopyWorkerRunning = true;
  void (async () => {
    try {
      while (displayCopyQueue.size > 0) {
        const height = await readDisplayCopyHeight();
        if (height == null) {
          displayCopyQueue.clear();
          return;
        }
        if (await isMatchInPlayNow()) {
          displayCopyRetryTimer = setTimeout(() => {
            displayCopyRetryTimer = null;
            startDisplayCopyWorker();
          }, MEDIA_CHECK_RETRY_MS);
          return;
        }
        const id = displayCopyQueue.values().next().value as string;
        displayCopyQueue.delete(id);
        try {
          const item = await prisma.mediaItem.findUnique({
            where: { id },
            select: { id: true, title: true, type: true, path: true, displayCopyPath: true, displayCopyKey: true },
          });
          if (!item || item.type !== "VIDEO") continue;
          const version = mediaFileVersion(item.path);
          if (!version.key) continue;
          const copyOk =
            item.displayCopyKey === displayCopyKey(height, version.key) &&
            !!item.displayCopyPath &&
            mediaFileVersion(item.displayCopyPath).exists;
          if (copyOk || item.displayCopyKey === displayCopyNotNeededKey(height, version.key)) continue;
          const result = await makeDisplayCopy(item.path, height);
          if (result.kind === "failed") {
            requireOpts().log(`[media] ${height}p-kopie van ${item.title} mislukt (${result.reason}); het scherm speelt het origineel`);
            continue;
          }
          // Alleen bewaren als het item nog naar hetzelfde bestand wijst (niet intussen vervangen).
          await prisma.mediaItem.updateMany({
            where: { id: item.id, path: item.path },
            data:
              result.kind === "copy"
                ? { displayCopyPath: result.path, displayCopyKey: displayCopyKey(height, result.sourceKey) }
                : { displayCopyPath: null, displayCopyKey: displayCopyNotNeededKey(height, result.sourceKey) },
          });
        } catch (err) {
          requireOpts().log(`[media] kopie ${id} mislukt: ${String(err)}`);
        }
      }
    } finally {
      displayCopyWorkerRunning = false;
    }
  })();
}

/** Welke kopieën het stadionscherm nu kan spelen, en hoeveel video's klaar zijn. */
async function displayCopyStatus() {
  const height = await readDisplayCopyHeight();
  const rows = await prisma.mediaItem.findMany({
    where: { type: "VIDEO" },
    select: { path: true, type: true, displayCopyPath: true, displayCopyKey: true },
  });
  const currentKey = (p: string) => mediaFileVersion(p).key;
  const exists = (p: string) => mediaFileVersion(p).exists;
  return {
    height,
    copies: displayCopyMap(rows, height, currentKey, exists),
    ...displayCopyProgress(rows, height, currentKey, exists),
    busy: displayCopyWorkerRunning || displayCopyQueue.size > 0,
    waitingForMatch: displayCopyRetryTimer != null,
  };
}

function queueUrgentMediaCheck(id: string) {
  queueDisplayCopy(id);
  urgentMediaChecks.add(id);
  mediaCheckQueue.add(id);
  if (mediaCheckRetryTimer) {
    clearTimeout(mediaCheckRetryTimer);
    mediaCheckRetryTimer = null;
  }
  startMediaCheckWorker();
}

function startMediaCheckWorker() {
  if (mediaCheckWorkerRunning || mediaCheckRetryTimer || mediaCheckQueue.size === 0) return;
  mediaCheckWorkerRunning = true;
  void (async () => {
    try {
      while (mediaCheckQueue.size > 0) {
        // Een volledige decode kost CPU. Tijdens een wedstrijd speelt het scherm op deze pc:
        // dan alleen nieuwe of vervangen bestanden (één tegelijk, lage prioriteit), de rest erna.
        const id = nextMediaCheckId(mediaCheckQueue, urgentMediaChecks, await isMatchInPlayNow());
        if (!id) {
          mediaCheckRetryTimer = setTimeout(() => {
            mediaCheckRetryTimer = null;
            startMediaCheckWorker();
          }, MEDIA_CHECK_RETRY_MS);
          return;
        }
        mediaCheckQueue.delete(id);
        const urgent = urgentMediaChecks.has(id);
        try {
          const item = await prisma.mediaItem.findUnique({ where: { id } });
          if (!item) continue;
          const health = await mediaHealthForItem(item, { runDecode: true, duringMatch: urgent });
          if (health.status === "broken") {
            requireOpts().log(`[media] ${item.title} kan niet volledig afspelen (${health.reason})`);
          }
        } catch (err) {
          requireOpts().log(`[media] controle ${id} mislukt: ${String(err)}`);
        } finally {
          // Ook als de controle niet kon (geen FFmpeg, fout): dan speelt het bestand zoals vroeger.
          if (urgentMediaChecks.delete(id)) {
            await touchState().catch(() => undefined);
            await broadcastDisplayState().catch(() => undefined);
          }
        }
      }
    } finally {
      mediaCheckWorkerRunning = false;
    }
  })();
}

function availableForPlayback(item: { id: string; path: string; mediaCheckJson: string | null }): boolean {
  return isPlayableMedia({
    record: parseMediaCheckRecord(item.mediaCheckJson),
    awaitingCheck: urgentMediaChecks.has(item.id),
    version: () => mediaFileVersion(item.path),
  });
}

type MediaItemForCheck = {
  id: string;
  type: string;
  path: string;
  durationSec: number;
  playbackWarning: string | null;
  mediaCheckJson: string | null;
};

export type MediaItemHealth = MediaHealth & { id: string; fileName: string };

function storedFileName(stored: string): string {
  return stored.split(/[\\/]/).filter(Boolean).pop() ?? stored;
}

/**
 * Status van één mediabestand voor de media-check. Met `runDecode` wordt een bestand dat sinds de
 * vorige controle veranderde volledig gedecodeerd, behalve tijdens een wedstrijd: dan komt het in
 * de wachtrij en meldt de check "na de wedstrijd".
 */
async function mediaHealthForItem(
  item: MediaItemForCheck,
  opts: { runDecode: boolean; duringMatch?: boolean },
): Promise<MediaItemHealth> {
  const kind = item.type === "VIDEO" ? "VIDEO" : "IMAGE";
  const previous = parseMediaCheckRecord(item.mediaCheckJson);
  const version = mediaFileVersion(item.path);
  let record: MediaCheckRecord | null = previous && previous.key === version.key ? previous : null;
  let deferred = false;
  let ffmpegMissing = false;
  const urgent = urgentMediaChecks.has(item.id);
  if (version.exists && !record) {
    const inPlay = await isMatchInPlayNow();
    if (opts.runDecode && (!inPlay || opts.duringMatch)) {
      const result = await checkMediaFile(item.path, kind, {
        fallbackDurationSec: item.durationSec,
        previous,
      });
      ffmpegMissing = result.ffmpegMissing;
      if (result.record) {
        record = result.record;
        // Alleen bewaren als het item nog naar hetzelfde bestand wijst (niet intussen vervangen).
        await prisma.mediaItem.updateMany({
          where: { id: item.id, path: item.path },
          data: { mediaCheckJson: JSON.stringify(result.record) },
        });
      }
    } else {
      deferred = inPlay && !urgent;
      mediaCheckQueue.add(item.id);
      if (!deferred) startMediaCheckWorker();
    }
  }
  const health = mediaHealthFor({
    fileExists: version.exists,
    currentKey: version.key,
    record,
    probeReason: ffmpegMissing ? "ffmpeg_missing" : kind === "VIDEO" ? item.playbackWarning : null,
    deferred,
    checking: urgent && !record && !ffmpegMissing,
  });
  return { ...health, id: item.id, fileName: storedFileName(item.path) };
}

/** Eén omzetpoging per media-id per sessie — voorkomt een ffmpeg-storm als de watchdog blijft vuren. */
const hangingPrepareQueued = new Set<string>();

/**
 * Clip hing op het stadionscherm (t=0, geen metadata, decoderfout). Zet hem om naar
 * Chromium-H.264, ook als de probe “ok” was — sponsors exporteren allemaal anders.
 */
export function queuePrepareAfterPlaybackFault(mediaId: string | undefined, event: string): void {
  if (!mediaId || !isStadiumPlaybackHangEvent(event)) return;
  if (hangingPrepareQueued.has(mediaId)) return;
  hangingPrepareQueued.add(mediaId);
  void (async () => {
    try {
      const item = await prisma.mediaItem.findUnique({
        where: { id: mediaId },
        select: { id: true, title: true, path: true, durationSec: true, type: true },
      });
      if (!item || item.type !== "VIDEO") return;
      if (isCurrentStadiumCompatPath(item.path)) return;
      requireOpts().log(`[media] hang op scherm (${event}) — omzetten ${item.title}`);
      if (await persistPreparedVideo(item, { force: true })) {
        await touchState();
        await broadcastDisplayState();
        return;
      }
      hangingPrepareQueued.delete(mediaId);
    } catch (err) {
      hangingPrepareQueued.delete(mediaId);
      requireOpts().log(`[media] omzetting na hang mislukt: ${String(err)}`);
    }
  })();
}

export function disposeDesktopRuntime() {
  if (tickInterval) {
    clearInterval(tickInterval);
    tickInterval = null;
  }
  hangingPrepareQueued.clear();
  mediaCheckQueue.clear();
  if (mediaCheckRetryTimer) {
    clearTimeout(mediaCheckRetryTimer);
    mediaCheckRetryTimer = null;
  }
  sponsorLedgerSnapshot = null;
  playSessions.clear();
  ledgerSessionIds.clear();
  cachedState = null;
  tickMatchCache = null;
}

async function handleSponsorPlaysList(
  params: URLSearchParams,
): Promise<DesktopApiResponse> {
  const filters = parseSponsorPlayFilters(params);
  const rows = await listSponsorPlays(prisma, filters, sponsorPlayListLimit(params));
  return json(200, { rows });
}

async function handleSponsorPlaysSummary(
  params: URLSearchParams,
): Promise<DesktopApiResponse> {
  const filters = parseSponsorPlayFilters(params);
  const [plays, bookings] = await Promise.all([
    summarizeSponsorPlays(prisma, filters),
    summarizeSponsorBookings(prisma, filters),
  ]);
  return json(200, { rows: mergeBookingsIntoSummary(plays, bookings) });
}

function csvEscape(value: unknown): string {
  if (value == null) return "";
  const s = String(value);
  if (/[",\n;]/.test(s)) return `"${s.replace(/"/g, '""')}"`;
  return s;
}

async function handleSponsorPlaysCsv(
  params: URLSearchParams,
): Promise<DesktopApiResponse> {
  const filters = parseSponsorPlayFilters(params);
  const rows = await prisma.sponsorPlayLog.findMany({
    where: buildSponsorPlayWhere(filters),
    orderBy: { endedAt: "asc" },
    include: {
      match: {
        select: {
          kickoffAt: true,
          homeTeam: { select: { name: true } },
          awayTeam: { select: { name: true } },
        },
      },
    },
  });

  const header = [
    "Sponsor",
    "Media",
    "Wedstrijd",
    "Kickoff",
    "Match-fase",
    "Match-status",
    "Verwacht (s)",
    "Werkelijk (s)",
    "Gestart op",
    "Beëindigd op",
    "Sessie-id",
    "Bron",
    "Status",
    "Telt mee",
  ];
  const lines: string[] = [header.map(csvEscape).join(",")];
  for (const r of rows) {
    const matchLabel = r.match
      ? `${r.match.homeTeam.name} vs ${r.match.awayTeam.name}`
      : "";
    const kickoff = r.match?.kickoffAt ? r.match.kickoffAt.toISOString() : "";
    lines.push(
      [
        r.sponsorName,
        r.mediaTitle,
        matchLabel,
        kickoff,
        r.segmentKey,
        r.matchStatus ?? "",
        r.expectedSec,
        Math.round(playLogVisibleSec(r) * 10) / 10,
        r.startedAt.toISOString(),
        r.endedAt.toISOString(),
        r.clipSessionId,
        r.source,
        r.state,
        r.counted ? "ja" : "nee",
      ]
        .map(csvEscape)
        .join(","),
    );
  }
  // BOM zodat Excel/Numbers UTF-8 correct interpreteert.
  const csv = "\ufeff" + lines.join("\r\n");
  return text(200, csv, "text/csv; charset=utf-8");
}

function readLocalImageAsDataUrl(rawPath: string | null): string | null {
  if (!rawPath?.trim()) return null;
  const stored = rawPath.trim();
  const ext = path.extname(stored).toLowerCase();
  const mime =
    ext === ".png"
      ? "image/png"
      : ext === ".jpg" || ext === ".jpeg"
        ? "image/jpeg"
        : ext === ".webp"
          ? "image/webp"
          : ext === ".gif"
            ? "image/gif"
            : null;
  if (!mime) return null;
  const resolved = resolveMediaFile(stored);
  if (!resolved || !path.isAbsolute(resolved)) return null;
  try {
    const buf = fs.readFileSync(resolved);
    if (buf.length < 8 || buf.length > 4_000_000) return null;
    return `data:${mime};base64,${buf.toString("base64")}`;
  } catch {
    return null;
  }
}

function json(status: number, value: unknown): DesktopApiResponse {
  return {
    status,
    contentType: "application/json; charset=utf-8",
    json: value,
  };
}

function text(status: number, value: string, contentType = "text/plain; charset=utf-8") {
  return {
    status,
    contentType,
    text: value,
  } satisfies DesktopApiResponse;
}

function parseJsonBody(req: DesktopApiRequest) {
  if (!req.bodyText) return undefined;
  return JSON.parse(req.bodyText);
}

function appReleaseFeedUrl(): string {
  const configured =
    process.env.APP_RELEASE_FEED_URL?.trim() ||
    process.env.NEXT_PUBLIC_APP_RELEASE_URL?.trim() ||
    "";
  if (configured && /^https?:\/\//i.test(configured)) {
    return configured;
  }
  return "https://arenacue.be/api/app/release";
}

async function fetchAppReleaseFeed(): Promise<DesktopApiResponse> {
  const feedUrl = new URL(appReleaseFeedUrl());
  feedUrl.searchParams.set("_", String(Date.now()));
  const res = await fetch(feedUrl);
  let payload: unknown = null;
  try {
    payload = await res.json();
  } catch {
    payload = { error: "Release-feed gaf geen JSON terug." };
  }
  return json(res.ok ? 200 : res.status, payload);
}

function presentMatchTeam<T extends { players?: Array<{ listId?: string | null }>; activePlayerListId?: string | null }>(
  team: T,
): T {
  if (!team.activePlayerListId || !team.players) return team;
  return {
    ...team,
    players: team.players.filter((player) => player.listId === team.activePlayerListId),
  };
}

export async function apiRequest(req: DesktopApiRequest): Promise<DesktopApiResponse> {
  try {
    const method = req.method.toUpperCase();
    const url = new URL(`http://desktop${req.path}${req.search ?? ""}`);
    const { pathname, searchParams } = url;

    if (method === "GET" && pathname === "/api/app/release") {
      return await fetchAppReleaseFeed();
    }

    if (method === "GET" && pathname === "/api/teams") {
      const teams = await prisma.team.findMany({
        include: {
          players: { orderBy: { number: "asc" } },
          playerLists: { orderBy: { name: "asc" } },
        },
        orderBy: { name: "asc" },
      });
      return json(200, teams);
    }

    if (method === "POST" && pathname === "/api/teams") {
      const body = parseJsonBody(req);
      const team = await prisma.team.create({ data: body });
      await touchState();
      await broadcastDisplayState();
      return json(200, team);
    }

    const teamId = pathname.match(/^\/api\/teams\/([^/]+)$/)?.[1];
    if (teamId && method === "GET") {
      const team = await prisma.team.findUnique({
        where: { id: teamId },
        include: {
          players: { orderBy: { number: "asc" } },
          playerLists: { orderBy: { name: "asc" } },
        },
      });
      return team ? json(200, team) : json(404, { error: "Not found" });
    }
    if (teamId && method === "PATCH") {
      const team = await prisma.team.update({
        where: { id: teamId },
        data: parseJsonBody(req),
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, team);
    }

    if (method === "POST" && pathname === "/api/player-lists") {
      const body = (parseJsonBody(req) as { teamId?: string; name?: string }) ?? {};
      const name = body.name?.trim() ?? "";
      if (!body.teamId || !name) return json(400, { error: "teamId en naam zijn verplicht" });
      const team = await prisma.team.findUnique({ where: { id: body.teamId }, select: { id: true } });
      if (!team) return json(404, { error: "Team niet gevonden" });
      const list = await prisma.playerList.create({
        data: { teamId: body.teamId, name: name.slice(0, 40) },
      });
      await touchState();
      return json(200, list);
    }

    const playerListId = pathname.match(/^\/api\/player-lists\/([^/]+)$/)?.[1];
    if (playerListId && method === "DELETE") {
      const list = await prisma.playerList.findUnique({ where: { id: playerListId } });
      if (!list) return json(404, { error: "Lijst niet gevonden" });
      await prisma.$transaction([
        prisma.player.updateMany({ where: { listId: playerListId }, data: { listId: null } }),
        prisma.team.updateMany({
          where: { activePlayerListId: playerListId },
          data: { activePlayerListId: null },
        }),
        prisma.playerList.delete({ where: { id: playerListId } }),
      ]);
      await touchState();
      return json(200, { ok: true });
    }

    const activeListTeamId = pathname.match(/^\/api\/teams\/([^/]+)\/active-player-list$/)?.[1];
    if (activeListTeamId && method === "PATCH") {
      const body = (parseJsonBody(req) as { playerListId?: string | null }) ?? {};
      const nextId = body.playerListId ?? null;
      if (nextId) {
        const list = await prisma.playerList.findUnique({ where: { id: nextId } });
        if (!list || list.teamId !== activeListTeamId) return json(404, { error: "Lijst niet gevonden" });
      }
      const team = await prisma.team.update({
        where: { id: activeListTeamId },
        data: { activePlayerListId: nextId },
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, team);
    }

    if (teamId && method === "DELETE") {
      const stillThere = await prisma.team.findUnique({
        where: { id: teamId },
        select: { id: true },
      });
      if (!stillThere) return json(404, { error: "Team niet gevonden" });
      // Match verwijst naar Team zonder onDelete — verwijder eerst wedstrijden met dit team.
      await prisma.$transaction(async (tx) => {
        await tx.match.deleteMany({
          where: {
            OR: [{ homeTeamId: teamId }, { awayTeamId: teamId }],
          },
        });
        await tx.team.delete({ where: { id: teamId } });
      });
      const settings = await getAppSettings();
      if (settings.homeTeamId === teamId) {
        await setHomeTeamId(null);
      }
      await repairOrphanDisplayMatchId();
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/settings" && method === "GET") {
      return json(200, await buildSettingsApiJson());
    }

    if (pathname === "/api/settings" && method === "PATCH") {
      const body =
        (parseJsonBody(req) as {
          homeTeamId?: string | null;
          goalIntroVideoPath?: string | null;
          goalVisualHomeEnabled?: boolean;
          goalVisualAwayEnabled?: boolean;
          matchLiveScoreboardSec?: number;
          matchLiveSponsorSec?: number;
          firstHalfScoreboardSec?: number;
          firstHalfSponsorSec?: number;
          halftimeScoreboardSec?: number;
          halftimeSponsorSec?: number;
          secondHalfScoreboardSec?: number;
          secondHalfSponsorSec?: number;
          scoreboardThemeJson?: string | null;
          proofOfPlayBrandJson?: string | null;
          displayCanvasWidth?: number;
          displayCanvasHeight?: number;
          displayScalingMode?: "cover" | "contain" | "exact";
          displaySafeZoneVisible?: boolean;
          displaySafeZoneMarginPx?: number;
          idleFallbackMediaId?: string | null;
          uiLocale?: "nl" | "en" | "fr" | "it" | "de";
          sponsorLayoutsJson?: string | null;
          interfaceProfilesJson?: string | null;
          displayExtrasJson?: string | null;
          sponsorGuaranteeJson?: string | null;
        }) ?? {};
      if ("uiLocale" in body && body.uiLocale) {
        await setUiLocale(normalizeUiLocale(body.uiLocale));
      }
      if ("homeTeamId" in body) {
        const homeTeamId = body.homeTeamId ?? null;
        if (homeTeamId) {
          const homeTeam = await prisma.team.findUnique({ where: { id: homeTeamId } });
          if (!homeTeam) {
            return json(404, { error: "Home team not found" });
          }
        }
        await setHomeTeamId(homeTeamId);
      }
      if ("idleFallbackMediaId" in body) {
        const mid = body.idleFallbackMediaId ?? null;
        if (mid) {
          const m = await prisma.mediaItem.findUnique({ where: { id: mid } });
          if (!m) {
            return json(404, { error: "Media niet gevonden" });
          }
        }
        await setIdleFallbackMediaId(mid);
      }
      if ("goalIntroVideoPath" in body) {
        await setGoalIntroVideoPath(body.goalIntroVideoPath ?? null);
      }
      if (typeof body.goalVisualHomeEnabled === "boolean") {
        await setGoalVisualEnabled("home", body.goalVisualHomeEnabled);
      }
      if (typeof body.goalVisualAwayEnabled === "boolean") {
        await setGoalVisualEnabled("away", body.goalVisualAwayEnabled);
      }
      if ("scoreboardThemeJson" in body) {
        const raw = body.scoreboardThemeJson;
        await setScoreboardThemeJson(
          raw === null || raw === undefined ? null : String(raw),
        );
        await clearThemePreview();
      }
      if ("proofOfPlayBrandJson" in body) {
        const raw = body.proofOfPlayBrandJson;
        await setProofOfPlayBrandJson(
          raw === null || raw === undefined ? null : String(raw),
        );
      }
      if ("sponsorLayoutsJson" in body) {
        const raw = body.sponsorLayoutsJson;
        await setSponsorLayoutsJson(
          raw === null || raw === undefined ? null : String(raw),
        );
      }
      if ("interfaceProfilesJson" in body) {
        const raw = body.interfaceProfilesJson;
        if (raw != null && String(raw).length > 20000) {
          return json(400, { error: "Interfaceprofiel is te groot" });
        }
        await setInterfaceProfilesJson(raw === null || raw === undefined ? null : String(raw));
      }
      if ("sponsorGuaranteeJson" in body) {
        const raw = body.sponsorGuaranteeJson;
        // Altijd genormaliseerd opslaan; het hoofdproces leest dit bij elke nieuwe vertoning.
        await prisma.$executeRawUnsafe(
          `UPDATE "AppSettings" SET "sponsorGuaranteeJson" = ? WHERE "id" = 1`,
          serializeSponsorGuaranteeSettings(parseSponsorGuaranteeSettings(raw == null ? null : String(raw))),
        );
        await refreshSponsorGuaranteeSettings();
      }
      if ("displayExtrasJson" in body) {
        const raw = body.displayExtrasJson;
        // Altijd genormaliseerd opslaan: het stadionscherm leest dit bij elke wijziging.
        await setDisplayExtrasJson(
          raw === null || raw === undefined ? null : serializeDisplayExtras(displayExtrasFromJson(String(raw))),
        );
      }
      const patchLiveCycle =
        "firstHalfScoreboardSec" in body ||
        "firstHalfSponsorSec" in body ||
        "halftimeScoreboardSec" in body ||
        "halftimeSponsorSec" in body ||
        "secondHalfScoreboardSec" in body ||
        "secondHalfSponsorSec" in body ||
        "matchLiveScoreboardSec" in body ||
        "matchLiveSponsorSec" in body;
      if (
        "displayCanvasWidth" in body ||
        "displayCanvasHeight" in body ||
        "displayScalingMode" in body ||
        "displaySafeZoneVisible" in body ||
        "displaySafeZoneMarginPx" in body
      ) {
        await setDisplayCanvas({
          width: body.displayCanvasWidth,
          height: body.displayCanvasHeight,
          mode: body.displayScalingMode,
          safeZoneVisible: body.displaySafeZoneVisible,
          safeZoneMarginPx: body.displaySafeZoneMarginPx,
        });
      }
      if (patchLiveCycle) {
        const cur = await getAppSettings();
        let next: LiveCycleStored = {
          firstHalfScoreboardSec:
            body.firstHalfScoreboardSec ?? cur.firstHalfScoreboardSec,
          firstHalfSponsorSec: body.firstHalfSponsorSec ?? cur.firstHalfSponsorSec,
          halftimeScoreboardSec:
            body.halftimeScoreboardSec ?? cur.halftimeScoreboardSec,
          halftimeSponsorSec: body.halftimeSponsorSec ?? cur.halftimeSponsorSec,
          secondHalfScoreboardSec:
            body.secondHalfScoreboardSec ?? cur.secondHalfScoreboardSec,
          secondHalfSponsorSec: body.secondHalfSponsorSec ?? cur.secondHalfSponsorSec,
        };
        if ("matchLiveScoreboardSec" in body || "matchLiveSponsorSec" in body) {
          const sb = body.matchLiveScoreboardSec ?? cur.firstHalfScoreboardSec;
          const sp = body.matchLiveSponsorSec ?? cur.firstHalfSponsorSec;
          next = {
            ...next,
            firstHalfScoreboardSec: sb,
            firstHalfSponsorSec: sp,
            secondHalfScoreboardSec: sb,
            secondHalfSponsorSec: sp,
          };
        }
        await setLiveCyclePhasing(next);
      }
      await touchState();
      await broadcastDisplayState();
      return json(200, await buildSettingsApiJson());
    }

    if (pathname === "/api/players" && method === "GET") {
      const teamIdParam = searchParams.get("teamId");
      const players = await prisma.player.findMany({
        where: teamIdParam ? { teamId: teamIdParam } : undefined,
        orderBy: { number: "asc" },
      });
      return json(200, players);
    }

    if (pathname === "/api/players" && method === "POST") {
      const player = await prisma.player.create({ data: parseJsonBody(req) });
      await touchState();
      await broadcastDisplayState();
      return json(200, player);
    }

    if (pathname === "/api/players/bulk-visuals" && method === "POST") {
      const body = (parseJsonBody(req) as {
        field: "goalVideoPath" | "subImagePath" | "lineupVideoPath";
        assignments: Array<{ playerId: string; filePath: string | null }>;
      }) ?? { field: "goalVideoPath", assignments: [] };
      const allowed = new Set(["goalVideoPath", "subImagePath", "lineupVideoPath"]);
      if (!allowed.has(body.field)) {
        return json(400, { error: "Invalid field" });
      }
      await prisma.$transaction(
        body.assignments.map((a) =>
          prisma.player.update({
            where: { id: a.playerId },
            data: { [body.field]: a.filePath ?? null },
          }),
        ),
      );
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true, updated: body.assignments.length });
    }

    const playerId = pathname.match(/^\/api\/players\/([^/]+)$/)?.[1];
    if (playerId && method === "PATCH") {
      const player = await prisma.player.update({
        where: { id: playerId },
        data: parseJsonBody(req),
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, player);
    }
    if (playerId && method === "DELETE") {
      await prisma.player.delete({ where: { id: playerId } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/display/theme-preview" && method === "POST") {
      const body = (parseJsonBody(req) as { themeJson?: unknown; seconds?: unknown }) ?? {};
      const themeJson = typeof body.themeJson === "string" ? body.themeJson : "";
      if (!themeJson || themeJson.length > THEME_PREVIEW_MAX_CHARS) {
        return json(400, { error: "Ongeldige indeling." });
      }
      try {
        const parsed = JSON.parse(themeJson) as unknown;
        if (!parsed || typeof parsed !== "object" || Array.isArray(parsed)) throw new Error("no object");
      } catch {
        return json(400, { error: "Ongeldige indeling." });
      }
      const seconds = Math.min(300, Math.max(5, Math.round(Number(body.seconds) || 60)));
      const until = await startThemePreview(themeJson, seconds);
      return json(200, { ok: true, until });
    }

    if (pathname === "/api/display/theme-preview" && method === "DELETE") {
      await clearThemePreview();
      return json(200, { ok: true });
    }

    if (pathname === "/api/scoreboard-templates" && method === "GET") {
      await ensureBuiltInScoreboardTemplates();
      const rows = await prisma.scoreboardTemplate.findMany({
        orderBy: [{ isBuiltIn: "desc" }, { sortIndex: "asc" }, { name: "asc" }],
      });
      return json(200, rows);
    }

    if (pathname === "/api/scoreboard-templates" && method === "POST") {
      const body = parseJsonBody(req) as {
        name?: string;
        label?: string | null;
        themeJson?: string | null;
      };
      const name = (body.name ?? "").trim().slice(0, 80);
      if (!name) return json(400, { error: "Naam is verplicht." });
      const row = await prisma.scoreboardTemplate.create({
        data: {
          name,
          label: body.label?.trim().slice(0, 80) || null,
          themeJson: sanitizeTemplateThemeJson(body.themeJson),
          isBuiltIn: false,
          sortIndex: 0,
        },
      });
      return json(200, row);
    }

    const templateId = pathname.match(/^\/api\/scoreboard-templates\/([^/]+)$/)?.[1];

    if (templateId && method === "PATCH") {
      const existing = await prisma.scoreboardTemplate.findUnique({ where: { id: templateId } });
      if (!existing) return json(404, { error: "Template niet gevonden." });
      if (existing.isBuiltIn) {
        return json(400, { error: "Meegeleverde templates zijn niet aanpasbaar — dupliceer ze." });
      }
      const body = parseJsonBody(req) as {
        name?: string;
        label?: string | null;
        themeJson?: string | null;
      };
      const data: Record<string, unknown> = {};
      if (typeof body.name === "string" && body.name.trim()) {
        data.name = body.name.trim().slice(0, 80);
      }
      if (body.label !== undefined) data.label = body.label?.trim().slice(0, 80) || null;
      if (body.themeJson !== undefined) data.themeJson = sanitizeTemplateThemeJson(body.themeJson);
      const row = await prisma.scoreboardTemplate.update({ where: { id: templateId }, data });
      // Een regel per sport of fase kan naar deze indeling verwijzen: laat het scherm ze opnieuw laden.
      await touchState();
      await broadcastDisplayState();
      return json(200, row);
    }

    if (templateId && method === "DELETE") {
      const existing = await prisma.scoreboardTemplate.findUnique({ where: { id: templateId } });
      if (!existing) return json(404, { error: "Template niet gevonden." });
      if (existing.isBuiltIn) {
        return json(400, { error: "Meegeleverde templates kunnen niet verwijderd worden." });
      }
      await prisma.scoreboardTemplate.delete({ where: { id: templateId } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    const applyId = pathname.match(/^\/api\/scoreboard-templates\/([^/]+)\/apply$/)?.[1];
    if (applyId && method === "POST") {
      const tpl = await prisma.scoreboardTemplate.findUnique({ where: { id: applyId } });
      if (!tpl) return json(404, { error: "Template niet gevonden." });
      const settings = await prisma.appSettings.findFirst();
      /** Layout uit de template, afspeelinstellingen uit de huidige settings. */
      const nextJson = applyTemplateToThemeJson(settings?.scoreboardThemeJson, tpl.themeJson);
      if (settings) {
        await prisma.appSettings.update({
          where: { id: settings.id },
          data: { scoreboardThemeJson: nextJson },
        });
      } else {
        await prisma.appSettings.create({ data: { scoreboardThemeJson: nextJson } });
      }
      await refreshThemeJsonFromDb();
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true, scoreboardThemeJson: nextJson });
    }

    if (pathname === "/api/sponsors" && method === "GET") {
      const sponsors = await prisma.sponsor.findMany({
        include: { media: { orderBy: { createdAt: "asc" } } },
        orderBy: { createdAt: "asc" },
      });
      if (searchParams.get("rotation") === "1") {
        const clubMedia = await prisma.mediaItem.findMany({
          where: { sponsorId: null, active: true, hideFromLibrary: false },
          orderBy: { createdAt: "asc" },
        });
        return json(
          200,
          await withMediaSequences(
            mergeSponsorsWithClubMedia(sponsors.map(s => ({ ...s, media: s.media.filter(availableForPlayback) })) as unknown as Sponsor[], clubMedia.filter(availableForPlayback) as unknown as MediaItem[]),
          ),
        );
      }
      return json(200, sponsors);
    }

    if (pathname === "/api/sponsors" && method === "POST") {
      const body = parseJsonBody(req) as {
        name: string;
        prematchSeconds?: number;
        matchSeconds?: number;
        halftimeSeconds?: number;
        postmatchSeconds?: number;
        imageDefaultSec?: number;
        active?: boolean;
        notes?: string | null;
        guaranteeJson?: string | null;
      };
      const m1 = (body as { matchFirstHalfSeconds?: number }).matchFirstHalfSeconds ?? 0;
      const m2 = (body as { matchSecondHalfSeconds?: number }).matchSecondHalfSeconds ?? 0;
      const legacyM = body.matchSeconds ?? 0;
      const matchSecondsTotal =
        m1 > 0 || m2 > 0 ? m1 + m2 : legacyM;
      const sponsor = await prisma.sponsor.create({
        data: {
          name: body.name,
          prematchSeconds: body.prematchSeconds ?? 0,
          matchSeconds: matchSecondsTotal,
          matchFirstHalfSeconds: m1 > 0 || m2 > 0 ? m1 : legacyM,
          matchSecondHalfSeconds: m2,
          halftimeSeconds: body.halftimeSeconds ?? 0,
          postmatchSeconds: body.postmatchSeconds ?? 0,
          imageDefaultSec: body.imageDefaultSec ?? 10,
          active: body.active ?? true,
          notes: typeof body.notes === "string" && body.notes.trim() ? body.notes.trim() : null,
          guaranteeJson: serializeSponsorGuarantee(
            parseSponsorGuarantee(typeof body.guaranteeJson === "string" ? body.guaranteeJson : null),
          ),
        },
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, sponsor);
    }

    const sponsorId = pathname.match(/^\/api\/sponsors\/([^/]+)$/)?.[1];
    if (sponsorId && method === "PATCH") {
      const body = parseJsonBody(req) as Record<string, unknown>;
      const allowed: Record<string, true> = {
        name: true,
        prematchSeconds: true,
        matchSeconds: true,
        matchFirstHalfSeconds: true,
        matchSecondHalfSeconds: true,
        halftimeSeconds: true,
        postmatchSeconds: true,
        imageDefaultSec: true,
        active: true,
        sponsorPlaybackOrderJson: true,
        sponsorPlaybackRepeatsJson: true,
        sportBudgetsJson: true,
        notes: true,
        guaranteeJson: true,
      };
      const data: Record<string, unknown> = {};
      for (const [key, value] of Object.entries(body)) {
        if (allowed[key]) data[key] = value;
      }
      if ("guaranteeJson" in data) {
        // Altijd genormaliseerd: null voor de standaard (seconden, niet inhalen).
        const raw = data.guaranteeJson;
        data.guaranteeJson = serializeSponsorGuarantee(
          parseSponsorGuarantee(typeof raw === "string" ? raw : null),
        );
      }
      const sponsor = await prisma.sponsor.update({
        where: { id: sponsorId },
        data,
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, sponsor);
    }
    if (sponsorId && method === "DELETE") {
      await prisma.sponsor.delete({ where: { id: sponsorId } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/matches" && method === "GET") {
      const matches = await prisma.match.findMany({
        include: { homeTeam: true, awayTeam: true },
        orderBy: { createdAt: "desc" },
      });
      return json(
        200,
        matches.map(({ setHistoryJson, ...rest }) => ({
          ...rest,
          setHistory: parseSetHistory(setHistoryJson),
        })),
      );
    }

    if (pathname === "/api/matches" && method === "POST") {
      const body = parseJsonBody(req) as {
        homeTeamId: string;
        awayTeamId: string;
        kickoffAt?: string | null;
        matchSponsorMediaId?: string | null;
        halfDurationSec?: number;
        halfBreakSec?: number;
        shortBreakSec?: number;
        sport?: string;
        periodDurationSec?: number;
        servingSide?: "home" | "away" | null;
        technicalTimeoutsEnabled?: boolean;
        setsToWin?: number;
        pointsToWinSet?: number;
        pointsToWinDecider?: number;
        winBy?: number;
        technicalTimeoutScoresJson?: string | null;
        technicalTimeoutScores?: number[] | string | null;
        technicalTimeoutDurationSec?: number;
        timeoutsPerSet?: number;
        timeoutDurationSec?: number;
        prematchSpreadWindowSec?: number | null;
      };
      const sport = normalizeSport(body.sport);
      const sportProfile = getSportProfile(sport);
      const volleyRules = normalizeVolleyballMatchRules({
        setsToWin: body.setsToWin,
        pointsToWinSet: body.pointsToWinSet,
        pointsToWinDecider: body.pointsToWinDecider,
        winBy: body.winBy,
        technicalTimeoutsEnabled: body.technicalTimeoutsEnabled === true,
        technicalTimeoutScores: body.technicalTimeoutScores ?? undefined,
        technicalTimeoutScoresJson: body.technicalTimeoutScoresJson,
        technicalTimeoutDurationSec: body.technicalTimeoutDurationSec,
        timeoutsPerSet: body.timeoutsPerSet,
        timeoutDurationSec: body.timeoutDurationSec,
        setBreakSec: body.halfBreakSec,
      });
      const breakSecRaw = Number(body.halfBreakSec);
      const halfBreakSec =
        Number.isFinite(breakSecRaw) && breakSecRaw > 0
          ? Math.min(3600, Math.max(30, Math.floor(breakSecRaw)))
          : sportProfile.hasSets
            ? volleyRules.setBreakSec
            : sportProfile.breakDurationSec;
      const shortBreakRaw = Number(body.shortBreakSec);
      const shortBreakSec =
        Number.isFinite(shortBreakRaw) && shortBreakRaw > 0
          ? Math.min(3600, Math.max(30, Math.floor(shortBreakRaw)))
          : sportProfile.shortBreakDurationSec;
      let sponsorId: string | null = null;
      if (typeof body.matchSponsorMediaId === "string" && body.matchSponsorMediaId.length > 0) {
        const mi = await prisma.mediaItem.findUnique({ where: { id: body.matchSponsorMediaId } });
        if (!mi) return json(400, { error: "Matchsponsor-media niet gevonden" });
        sponsorId = mi.id;
      }
      let prematchSpreadWindowSec = 0;
      if (typeof body.prematchSpreadWindowSec === "number" && Number.isFinite(body.prematchSpreadWindowSec)) {
        const n = Math.floor(body.prematchSpreadWindowSec);
        prematchSpreadWindowSec = n <= 0 ? 0 : Math.min(86400, Math.max(60, n));
      }
      const match = await prisma.match.create({
        data: {
          homeTeamId: body.homeTeamId,
          awayTeamId: body.awayTeamId,
          kickoffAt: body.kickoffAt ? new Date(body.kickoffAt) : null,
          matchSponsorMediaId: sponsorId,
          prematchSpreadWindowSec,
          sport,
          currentPeriod: 1,
          servingSide: sportProfile.hasSets
            ? body.servingSide === "away"
              ? "away"
              : "home"
            : null,
          setFirstServer: sportProfile.hasSets
            ? body.servingSide === "away"
              ? "away"
              : "home"
            : null,
          setHistoryJson: sportProfile.hasSets ? "[]" : null,
          technicalTimeoutsEnabled: sportProfile.hasSets && volleyRules.technicalTimeoutsEnabled,
          technicalTimeoutScoresJson: JSON.stringify(volleyRules.technicalTimeoutScores),
          technicalTimeoutDurationSec: volleyRules.technicalTimeoutDurationSec,
          timeoutsPerSet: volleyRules.timeoutsPerSet,
          timeoutDurationSec: volleyRules.timeoutDurationSec,
          setsToWin: volleyRules.setsToWin,
          pointsToWinSet: volleyRules.pointsToWinSet,
          pointsToWinDecider: volleyRules.pointsToWinDecider,
          winBy: volleyRules.winBy,
          periodDurationSec:
            typeof body.periodDurationSec === "number" && body.periodDurationSec >= 0
              ? Math.floor(body.periodDurationSec)
              : sportProfile.defaultPeriodDurationSec,
          halfDurationSec:
            typeof body.periodDurationSec === "number" && body.periodDurationSec > 0
              ? Math.floor(body.periodDurationSec)
              : (body.halfDurationSec ?? sportProfile.defaultPeriodDurationSec),
          halfBreakSec,
          shortBreakSec,
        },
        include: { homeTeam: true, awayTeam: true, matchSponsorMedia: true },
      });
      await ensureDefaultMatchFieldLineups(match.id);
      await touchState();
      await broadcastDisplayState();
      return json(200, match);
    }

    const matchId = pathname.match(/^\/api\/matches\/([^/]+)$/)?.[1];
    if (matchId && method === "GET") {
      let match = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          homeTeam: { include: { players: { orderBy: { number: "asc" } } } },
          awayTeam: { include: { players: { orderBy: { number: "asc" } } } },
          events: { orderBy: { createdAt: "desc" } },
          matchSponsorMedia: true,
        },
      });
      if (!match) return json(404, { error: "Not found" });
      await ensureDefaultMatchFieldLineups(match.id);
      match = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          homeTeam: { include: { players: { orderBy: { number: "asc" } } } },
          awayTeam: { include: { players: { orderBy: { number: "asc" } } } },
          events: { orderBy: { createdAt: "desc" } },
          matchSponsorMedia: true,
        },
      });
      if (!match) return json(404, { error: "Not found" });
      const {
        homeFieldPlayerIdsJson,
        awayFieldPlayerIdsJson,
        setHistoryJson,
        ...rest
      } = match;
      return json(200, {
        ...rest,
        homeTeam: presentMatchTeam(match.homeTeam),
        awayTeam: presentMatchTeam(match.awayTeam),
        homeFieldPlayerIds: parsePlayerIdArrayJson(homeFieldPlayerIdsJson),
        awayFieldPlayerIds: parsePlayerIdArrayJson(awayFieldPlayerIdsJson),
        setHistory: parseSetHistory(setHistoryJson),
        servingSide: match.servingSide === "away" ? "away" : match.servingSide === "home" ? "home" : null,
      });
    }
    if (matchId && method === "PATCH") {
      const body = parseJsonBody(req) as Record<string, unknown>;
      const cur = await prisma.match.findUnique({
        where: { id: matchId },
        include: {
          homeTeam: { include: { players: true } },
          awayTeam: { include: { players: true } },
        },
      });
      if (!cur) return json(404, { error: "Not found" });

      const data: Record<string, unknown> = {};
      const wasClosed = cur.closedAt != null;

      if (wasClosed) {
        const otherKeys = Object.keys(body).filter((k) => k !== "closedAt");
        if (otherKeys.length > 0 || !("closedAt" in body) || body.closedAt !== null) {
          return json(400, {
            error:
              "Deze wedstrijd is afgesloten. Alleen heropenen is mogelijk: PATCH met alleen { \"closedAt\": null }.",
          });
        }
        data.closedAt = null;
      } else {
        if (typeof body.status === "string") data.status = body.status;
        if (typeof body.homeScore === "number") data.homeScore = body.homeScore;
        if (typeof body.awayScore === "number") data.awayScore = body.awayScore;
        if (typeof body.sport === "string") {
          const sport = normalizeSport(body.sport);
          const profile = getSportProfile(sport);
          data.sport = sport;
          data.currentPeriod = 1;
          data.periodDurationSec = profile.defaultPeriodDurationSec;
          data.homeTimeouts = 0;
          data.awayTimeouts = 0;
          data.homeFouls = 0;
          data.awayFouls = 0;
          data.homeSets = 0;
          data.awaySets = 0;
          data.servingSide = profile.hasSets ? "home" : null;
          data.setFirstServer = profile.hasSets ? "home" : null;
          data.setHistoryJson = profile.hasSets ? "[]" : null;
          data.technicalTimeoutsEnabled = false;
          data.technicalTimeoutScoresJson = "[8,16]";
          data.technicalTimeoutDurationSec = 60;
          data.timeoutsPerSet = 2;
          data.timeoutDurationSec = 30;
          data.winBy = 2;
          data.halfBreakSec = profile.breakDurationSec;
          data.shortBreakSec = profile.shortBreakDurationSec;
          data.possessionArrow = null;
          data.homeLateTimeouts = 0;
          data.awayLateTimeouts = 0;
        }
        if (typeof body.periodDurationSec === "number" && Number.isFinite(body.periodDurationSec)) {
          const periodSec = Math.max(0, Math.min(24 * 60 * 60, Math.floor(body.periodDurationSec)));
          data.periodDurationSec = periodSec;
          if (periodSec > 0) data.halfDurationSec = periodSec;
        }
        if (typeof body.halfBreakSec === "number" && Number.isFinite(body.halfBreakSec)) {
          data.halfBreakSec = Math.max(30, Math.min(3600, Math.floor(body.halfBreakSec)));
        }
        if (typeof body.shortBreakSec === "number" && Number.isFinite(body.shortBreakSec)) {
          data.shortBreakSec = Math.max(30, Math.min(3600, Math.floor(body.shortBreakSec)));
        }
        if (typeof body.technicalTimeoutsEnabled === "boolean") {
          data.technicalTimeoutsEnabled = body.technicalTimeoutsEnabled;
        }
        if ("setsToWin" in body || "pointsToWinSet" in body || "pointsToWinDecider" in body || "winBy" in body) {
          const fmt = normalizeVolleyballFormat({
            setsToWin: typeof body.setsToWin === "number" ? body.setsToWin : cur.setsToWin,
            pointsToWinSet: typeof body.pointsToWinSet === "number" ? body.pointsToWinSet : cur.pointsToWinSet,
            pointsToWinDecider:
              typeof body.pointsToWinDecider === "number" ? body.pointsToWinDecider : cur.pointsToWinDecider,
            winBy: typeof body.winBy === "number" ? body.winBy : cur.winBy,
          });
          data.setsToWin = fmt.setsToWin;
          data.pointsToWinSet = fmt.pointsToWinSet;
          data.pointsToWinDecider = fmt.pointsToWinDecider;
          data.winBy = fmt.winBy;
        }
        if (typeof body.timeoutsPerSet === "number" && Number.isFinite(body.timeoutsPerSet)) {
          data.timeoutsPerSet = normalizeVolleyballMatchRules({ timeoutsPerSet: body.timeoutsPerSet }).timeoutsPerSet;
        }
        if (typeof body.timeoutDurationSec === "number" && Number.isFinite(body.timeoutDurationSec)) {
          data.timeoutDurationSec = normalizeVolleyballMatchRules({
            timeoutDurationSec: body.timeoutDurationSec,
          }).timeoutDurationSec;
        }
        if (typeof body.technicalTimeoutDurationSec === "number" && Number.isFinite(body.technicalTimeoutDurationSec)) {
          data.technicalTimeoutDurationSec = normalizeVolleyballMatchRules({
            technicalTimeoutDurationSec: body.technicalTimeoutDurationSec,
          }).technicalTimeoutDurationSec;
        }
        if ("technicalTimeoutScoresJson" in body || "technicalTimeoutScores" in body) {
          data.technicalTimeoutScoresJson = JSON.stringify(
            parseTechnicalTimeoutScores(body.technicalTimeoutScoresJson ?? body.technicalTimeoutScores),
          );
        }
        if (body.servingSide === "home" || body.servingSide === "away") {
          data.servingSide = body.servingSide;
          if (cur.homeScore === 0 && cur.awayScore === 0) data.setFirstServer = body.servingSide;
        }
        if (body.kickoffAt === null) data.kickoffAt = null;
        else if (typeof body.kickoffAt === "string") data.kickoffAt = new Date(body.kickoffAt);

        if ("prematchSpreadWindowSec" in body) {
          const v = body.prematchSpreadWindowSec;
          if (v === null) {
            data.prematchSpreadWindowSec = 0;
          } else if (typeof v === "number" && Number.isFinite(v)) {
            const n = Math.floor(v);
            data.prematchSpreadWindowSec = n <= 0 ? 0 : Math.min(86400, Math.max(60, n));
          }
        }

        if ("prematchAnnouncerSec" in body) {
          data.prematchAnnouncerSec = normalizePrematchAnnouncerSec(body.prematchAnnouncerSec);
        }

        if ("matchSponsorMediaId" in body) {
          if (body.matchSponsorMediaId === null || body.matchSponsorMediaId === "") {
            data.matchSponsorMediaId = null;
          } else if (typeof body.matchSponsorMediaId === "string") {
            const mi = await prisma.mediaItem.findUnique({ where: { id: body.matchSponsorMediaId } });
            if (!mi) return json(400, { error: "Matchsponsor-media niet gevonden" });
            data.matchSponsorMediaId = mi.id;
          }
        }

        if ("closedAt" in body) {
          if (body.closedAt === null) {
            data.closedAt = null;
          } else if (typeof body.closedAt === "string" && body.closedAt.length > 0) {
            data.closedAt = new Date(body.closedAt);
          }
        }

        const maximumPlayersForMatch = getSportProfile(cur.sport).fieldPlayers;

        function validateLineup(
          players: { id: string }[] | undefined,
          ids: string[],
          label: string,
        ) {
          const allowed = new Set((players ?? []).map((p) => p.id));
          const uniq = new Set(ids);
          if (uniq.size !== ids.length) throw new Error(`${label}: dubbele speler`);
          if (ids.length < 1 || ids.length > maximumPlayersForMatch) {
            throw new Error(`${label}: kies 1 tot ${maximumPlayersForMatch} spelers op het veld`);
          }
          for (const id of ids) {
            if (!allowed.has(id)) throw new Error(`${label}: speler hoort niet bij dit team`);
          }
        }

        if (Array.isArray(body.homeFieldPlayerIds)) {
          const ids = body.homeFieldPlayerIds.filter((x): x is string => typeof x === "string");
          validateLineup(cur.homeTeam.players, ids, "Thuis basis");
          data.homeFieldPlayerIdsJson = JSON.stringify(ids);
        }
        if (Array.isArray(body.awayFieldPlayerIds)) {
          const ids = body.awayFieldPlayerIds.filter((x): x is string => typeof x === "string");
          validateLineup(cur.awayTeam.players, ids, "Uit basis");
          data.awayFieldPlayerIdsJson = JSON.stringify(ids);
        }
      }

      if (Object.keys(data).length === 0) {
        return json(400, { error: "Geen geldige velden om bij te werken" });
      }

      const closingNow =
        !wasClosed &&
        "closedAt" in body &&
        typeof body.closedAt === "string" &&
        body.closedAt.length > 0;

      try {
        const updated = await prisma.match.update({
          where: { id: matchId },
          data: data as Parameters<typeof prisma.match.update>[0]["data"],
          include: {
            homeTeam: { include: { players: { orderBy: { number: "asc" } } } },
            awayTeam: { include: { players: { orderBy: { number: "asc" } } } },
            events: { orderBy: { createdAt: "desc" } },
            matchSponsorMedia: true,
          },
        });
        if (closingNow) {
          await detachDisplayStateForMatchId(matchId);
        }
        const {
          homeFieldPlayerIdsJson: hJson,
          awayFieldPlayerIdsJson: aJson,
          ...rest
        } = updated;
        await touchState();
        await broadcastDisplayState();
        return json(200, {
          ...rest,
          homeFieldPlayerIds: parsePlayerIdArrayJson(hJson),
          awayFieldPlayerIds: parsePlayerIdArrayJson(aJson),
        });
      } catch (e) {
        return json(400, { error: String(e) });
      }
    }
    if (matchId && method === "DELETE") {
      await prisma.match.delete({ where: { id: matchId } });
      await repairOrphanDisplayMatchId();
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/scheduled-media-cues" && method === "GET") {
      const cues = await prisma.$queryRawUnsafe<
        Array<{
          id: string;
          mediaId: string;
          matchStatus: string;
          triggerSec: number;
          endSec: number | null;
          enabled: boolean | number;
          createdAt: Date | string;
          loop: boolean | number | null;
          guarantee: string | null;
          mediaType: string;
          mediaPath: string;
          mediaTitle: string;
          mediaDurationSec: number;
          mediaSponsorName: string | null;
          mediaSponsorId: string | null;
          mediaCheckJson: string | null;
          mediaActive: boolean | number;
          mediaPlayAudio: boolean | number;
          mediaSponsorPhaseTagsJson: string | null;
          mediaCreatedAt: Date | string;
        }>
      >(
        `SELECT
          c."id", c."mediaId", c."matchStatus", c."triggerSec", c."endSec", c."enabled", c."loop", c."guarantee", c."createdAt",
          m."type" AS "mediaType", m."path" AS "mediaPath", m."title" AS "mediaTitle",
          m."durationSec" AS "mediaDurationSec", m."sponsorName" AS "mediaSponsorName",
          m."sponsorId" AS "mediaSponsorId", m."active" AS "mediaActive", m."mediaCheckJson" AS "mediaCheckJson",
          m."playAudio" AS "mediaPlayAudio", m."sponsorPhaseTagsJson" AS "mediaSponsorPhaseTagsJson",
          m."createdAt" AS "mediaCreatedAt"
        FROM "ScheduledMediaCue" c
        INNER JOIN "MediaItem" m ON m."id" = c."mediaId"
        ORDER BY c."matchStatus" ASC, c."triggerSec" ASC, c."createdAt" ASC`,
      );
      return json(
        200,
        cues.map((c) => ({
          id: c.id,
          mediaId: c.mediaId,
          matchStatus: c.matchStatus,
          triggerSec: Number(c.triggerSec),
          endSec: c.endSec == null ? null : Number(c.endSec),
          enabled: Boolean(c.enabled),
          loop: Boolean(c.loop),
          guarantee: normalizeCueGuarantee(c.guarantee),
          createdAt: c.createdAt instanceof Date ? c.createdAt.toISOString() : String(c.createdAt),
          media: {
            id: c.mediaId,
            type: c.mediaType,
            path: c.mediaPath,
            title: c.mediaTitle,
            durationSec: Number(c.mediaDurationSec),
            sponsorName: c.mediaSponsorName,
            sponsorId: c.mediaSponsorId,
            active: Boolean(c.mediaActive) && availableForPlayback({ id: c.mediaId, path: c.mediaPath, mediaCheckJson: c.mediaCheckJson }),
            playAudio: Boolean(c.mediaPlayAudio),
            sponsorPhaseTagsJson: c.mediaSponsorPhaseTagsJson,
            createdAt: c.mediaCreatedAt instanceof Date ? c.mediaCreatedAt.toISOString() : String(c.mediaCreatedAt),
          },
        })),
      );
    }

    const scheduledCueId = pathname.match(/^\/api\/scheduled-media-cues\/([^/]+)$/)?.[1];
    const batch = pathname === "/api/scheduled-media-cues/batch" && method === "POST";
    if (batch || (pathname === "/api/scheduled-media-cues" && method === "POST") || (scheduledCueId && method === "PATCH")) {
      const body = parseJsonBody(req) as Record<string, unknown> | null;
      const input = batch ? body?.edits : [{ ...body, id: scheduledCueId }];
      const result = await writeScheduledCues(prisma, input);
      if (result.status === 200) {
        await touchState();
        await broadcastDisplayState();
      }
      return json(result.status, result.body);
    }

    if (scheduledCueId && method === "DELETE") {
      await prisma.$executeRawUnsafe(`DELETE FROM "ScheduledMediaCue" WHERE "id" = ?`, scheduledCueId);
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/club-style" && (method === "GET" || method === "PUT")) {
      if (method === "PUT") {
        const body = parseJsonBody(req) as { enabled?: unknown };
        await prisma.$executeRawUnsafe(`INSERT OR IGNORE INTO "AppSettings" ("id", "homeTeamId") VALUES (1, NULL)`);
        await prisma.$executeRawUnsafe(
          `UPDATE "AppSettings" SET "clubStadiumStyleOff" = ? WHERE "id" = 1`,
          body.enabled === false ? 1 : null,
        );
        // Het stadionscherm haalt de keuze op bij een nieuwe stand.
        await touchState();
        await broadcastDisplayState();
      }
      const rows = await prisma.$queryRawUnsafe<Array<{ v: number | null }>>(
        `SELECT "clubStadiumStyleOff" AS v FROM "AppSettings" WHERE "id" = 1`,
      );
      return json(200, { enabled: rows[0]?.v !== 1 });
    }

    if (pathname === "/api/display-copies" && method === "GET") {
      return json(200, await displayCopyStatus());
    }

    if (pathname === "/api/display-copies" && method === "PUT") {
      const body = parseJsonBody(req) as { height?: unknown };
      const height = normalizeDisplayCopyHeight(body.height);
      await prisma.$executeRawUnsafe(`INSERT OR IGNORE INTO "AppSettings" ("id", "homeTeamId") VALUES (1, NULL)`);
      await prisma.$executeRawUnsafe(`UPDATE "AppSettings" SET "displayCopyHeight" = ? WHERE "id" = 1`, height);
      if (height != null) await queueAllDisplayCopies();
      return json(200, await displayCopyStatus());
    }

    if (pathname === "/api/media-sequences" && method === "GET") {
      return json(200, await readMediaSequences());
    }

    if (pathname === "/api/media-sequences" && method === "PUT") {
      const body = parseJsonBody(req) as { sequences?: unknown };
      if (!Array.isArray(body.sequences)) return json(400, { error: "sequences_required" });
      const saved = await writeMediaSequences(normalizeMediaSequences(body.sequences));
      await touchState();
      await broadcastDisplayState();
      return json(200, saved);
    }

    if (pathname === "/api/media" && method === "GET") {
      const media = await prisma.mediaItem.findMany({
        orderBy: { createdAt: "desc" },
      });
      return json(200, media);
    }

    if (pathname === "/api/media" && method === "POST") {
      const body = parseJsonBody(req) as Record<string, unknown>;
      let playbackInspect: Awaited<ReturnType<typeof inspectVideoForDisplay>> | null = null;
      let playbackWarning: string | null = null;
      if (body.type === "VIDEO" && typeof body.path === "string") {
        playbackInspect = await inspectVideoForDisplay(body.path);
        // probe_failed blijft als waarschuwing staan; omzetten gebeurt alleen bij een afspeelrisico.
        playbackWarning = playbackWarningForReason(playbackInspect.reason);
        if (isDisplayPlaybackRisk(playbackInspect.reason)) {
          const fpsBit = playbackInspect.fps ? ` ${playbackInspect.fps}fps` : "";
          const codecBit = playbackInspect.codec ? ` ${playbackInspect.codec}` : "";
          requireOpts().log(
            `[media] afspeelrisico ${path.basename(body.path)} (${playbackInspect.reason}${fpsBit}${codecBit})`,
          );
        }
      }
      const media = await prisma.mediaItem.create({
        data: { ...body, playbackWarning } as never,
      });
      // Meteen uit de rotatie houden, ook terwijl een risicovideo hieronder wordt omgezet.
      urgentMediaChecks.add(media.id);
      if (playbackInspect && isDisplayPlaybackRisk(playbackInspect.reason) && typeof body.path === "string") {
        let preparedOk = false;
        try {
          preparedOk = await persistPreparedVideo({
            id: media.id,
            title: media.title,
            path: media.path,
            durationSec: media.durationSec,
          });
        } finally {
          queueUrgentMediaCheck(media.id);
        }
        if (preparedOk) {
          const updated = await prisma.mediaItem.findUnique({ where: { id: media.id } });
          await touchState();
          await broadcastDisplayState();
          return json(200, { ...(updated ?? media), playbackInspect, transcoded: true });
        }
      }
      // Volledige decode meteen, ook tijdens een wedstrijd; het bestand speelt pas als die klaar is.
      queueUrgentMediaCheck(media.id);
      await touchState();
      await broadcastDisplayState();
      return json(200, { ...media, playbackInspect });
    }

    if (pathname === "/api/media/compat-report" && method === "GET") {
      const videos = await prisma.mediaItem.findMany({ where: { type: "VIDEO" } });
      const rows = [];
      for (const item of videos) {
        const inspect = await inspectVideoForDisplay(item.path);
        const warning = playbackWarningForReason(inspect.reason);
        if (item.playbackWarning !== warning) {
          await prisma.mediaItem.update({
            where: { id: item.id },
            data: { playbackWarning: warning },
          });
        }
        rows.push({
          id: item.id,
          title: item.title,
          reason: inspect.reason,
          fps: inspect.fps ?? null,
          codec: inspect.codec ?? null,
        });
      }
      return json(200, rows);
    }

    const checkId = pathname.match(/^\/api\/media\/([^/]+)\/check$/)?.[1];
    if (checkId && method === "POST") {
      const item = await prisma.mediaItem.findUnique({ where: { id: checkId } });
      if (!item) return json(404, { error: "No media" });
      return json(200, await mediaHealthForItem(item, { runDecode: true }));
    }

    /** Ander bestand voor hetzelfde media-item: sponsor, playlists en cues blijven gekoppeld. */
    const replaceId = pathname.match(/^\/api\/media\/([^/]+)\/replace$/)?.[1];
    if (replaceId && method === "POST") {
      const body = parseJsonBody(req) as { path?: unknown };
      const newPath = typeof body.path === "string" ? body.path.trim() : "";
      if (!newPath) return json(400, { error: "path_required" });
      const resolved = resolveMediaFile(newPath);
      if (!resolved || !fs.existsSync(resolved)) return json(400, { error: "file_not_found" });
      const item = await prisma.mediaItem.findUnique({ where: { id: replaceId } });
      if (!item) return json(404, { error: "No media" });
      let playbackInspect: Awaited<ReturnType<typeof inspectVideoForDisplay>> | null = null;
      let durationSec = item.durationSec;
      if (item.type === "VIDEO") {
        playbackInspect = await inspectVideoForDisplay(newPath);
        if (playbackInspect.durationSec && playbackInspect.durationSec > 0) {
          durationSec = Math.max(1, Math.round(playbackInspect.durationSec));
        }
      }
      const stored = await prisma.mediaItem.findFirst({ where: { path: newPath, type: item.type, mediaCheckJson: { not: null } } });
      const candidate = { ...item, path: newPath, durationSec, mediaCheckJson: stored?.mediaCheckJson ?? null,
        playbackWarning: playbackInspect ? playbackWarningForReason(playbackInspect.reason) : null };
      const version = mediaFileVersion(newPath);
      const previous = parseMediaCheckRecord(candidate.mediaCheckJson);
      const cached = previous && previous.key === version.key ? previous : null;
      // Ook tijdens een wedstrijd: het nieuwe bestand wordt eerst volledig gecontroleerd (één decode
      // tegelijk, lage prioriteit). Tot het is goedgekeurd, blijft het oude bestand spelen.
      const check = await checkMediaFile(newPath, item.type === "VIDEO" ? "VIDEO" : "IMAGE", { fallbackDurationSec: durationSec, previous: cached });
      let health = { ...mediaHealthFor({ fileExists: version.exists, currentKey: version.key, record: check.record,
        probeReason: check.ffmpegMissing ? "ffmpeg_missing" : candidate.playbackWarning }),
        fileName: storedFileName(newPath), id: item.id };
      if (health.status !== "ok" || !check.record) return json(422, { health });
      let acceptedPath = newPath;
      let acceptedRecord = check.record;
      if (playbackInspect && isDisplayPlaybackRisk(playbackInspect.reason)) {
        const prepared = await prepareVideoForDisplay(newPath);
        if (!prepared.transcoded || !prepared.check) return json(422, { error: "prepare_failed" });
        acceptedPath = prepared.path;
        acceptedRecord = prepared.check;
      }
      if (mediaFileVersion(acceptedPath).key !== acceptedRecord.key) return json(409, { error: "file_changed" });
      const saved = await prisma.mediaItem.updateMany({
        where: { id: item.id, path: item.path, type: item.type },
        data: { path: acceptedPath, durationSec, playbackWarning: null, mediaCheckJson: JSON.stringify(acceptedRecord) },
      });
      if (saved.count !== 1) return json(409, { error: "media_changed" });
      const media = await prisma.mediaItem.findUniqueOrThrow({ where: { id: item.id } });
      health = await mediaHealthForItem(media, { runDecode: false });
      await touchState();
      await broadcastDisplayState();
      queueDisplayCopy(item.id);
      return json(200, { media, health, playbackInspect });
    }

    const prepareId = pathname.match(/^\/api\/media\/([^/]+)\/prepare$/)?.[1];
    if (prepareId && method === "POST") {
      const item = await prisma.mediaItem.findUnique({ where: { id: prepareId } });
      if (!item) return json(404, { error: "No media" });
      if (item.type !== "VIDEO") {
        return json(200, { ...item, transcoded: false });
      }
      const prepared = await prepareVideoForDisplay(item.path);
      if (!prepared.transcoded) {
        if (prepared.reason === "ok") {
          if (item.playbackWarning) {
            const media = await prisma.mediaItem.update({
              where: { id: prepareId },
              data: { playbackWarning: null },
            });
            await touchState();
            await broadcastDisplayState();
            return json(200, { ...media, transcoded: false });
          }
          return json(200, { ...item, transcoded: false });
        }
        return json(500, {
          error: "prepare_failed",
          reason: prepared.reason,
        });
      }
      const media = await prisma.mediaItem.update({
        where: { id: prepareId },
        data: {
          path: prepared.path,
          durationSec: prepared.durationSec
            ? Math.max(1, Math.round(prepared.durationSec))
            : item.durationSec,
          playbackWarning: null,
        },
      });
      requireOpts().log(
        `[media] omgezet voor display ${item.title} → ${path.basename(prepared.path)}`,
      );
      queueDisplayCopy(media.id);
      await touchState();
      await broadcastDisplayState();
      return json(200, { ...media, transcoded: true, reason: prepared.reason });
    }

    const mediaId = pathname.match(/^\/api\/media\/([^/]+)$/)?.[1];
    if (mediaId && method === "PATCH") {
      const body = parseJsonBody(req) as Record<string, unknown>;
      if ("clubPhaseBudgetJson" in body) {
        body.clubPhaseBudgetJson = serializeClubPhaseBudgetJson(
          parseClubPhaseBudgetJson(
            typeof body.clubPhaseBudgetJson === "string" ? body.clubPhaseBudgetJson : null,
          ),
        );
      }
      const media = await prisma.mediaItem.update({
        where: { id: mediaId },
        data: body,
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, media);
    }
    if (mediaId && method === "DELETE") {
      await prisma.$executeRawUnsafe(`DELETE FROM "ScheduledMediaCue" WHERE "mediaId" = ?`, mediaId);
      await prisma.playlistItem.deleteMany({ where: { mediaId } });
      await prisma.mediaItem.delete({ where: { id: mediaId } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/playlists" && method === "GET") {
      const playlists = await prisma.playlist.findMany({
        include: {
          items: {
            orderBy: { order: "asc" },
            include: { media: true },
          },
        },
        orderBy: { slot: "asc" },
      });
      return json(200, playlists);
    }

    const playlistSlot = pathname.match(/^\/api\/playlists\/([^/]+)$/)?.[1];
    if (playlistSlot && method === "POST") {
      const playlist = await prisma.playlist.findUnique({ where: { slot: playlistSlot } });
      if (!playlist) return json(404, { error: "No playlist" });
      const body = parseJsonBody(req) as {
        mediaId: string;
        durationOverrideSec?: number | null;
      };
      const count = await prisma.playlistItem.count({ where: { playlistId: playlist.id } });
      const item = await prisma.playlistItem.create({
        data: {
          playlistId: playlist.id,
          mediaId: body.mediaId,
          order: count,
          durationOverrideSec: body.durationOverrideSec ?? null,
        },
        include: { media: true },
      });
      await touchState();
      await broadcastDisplayState();
      return json(200, item);
    }
    if (playlistSlot && method === "PATCH") {
      const playlist = await prisma.playlist.findUnique({ where: { slot: playlistSlot } });
      if (!playlist) return json(404, { error: "No playlist" });
      const body = parseJsonBody(req) as { order: string[] };
      await prisma.$transaction(
        body.order.map((id, idx) =>
          prisma.playlistItem.update({ where: { id }, data: { order: idx } }),
        ),
      );
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    const playlistItemId = pathname.match(/^\/api\/playlists\/items\/([^/]+)$/)?.[1];
    if (playlistItemId && method === "PATCH") {
      // Eigen duur van een foto in deze lijst (presentatie); null = de duur van het bestand.
      const body = parseJsonBody(req) as { durationOverrideSec?: unknown };
      const raw = body.durationOverrideSec;
      const durationOverrideSec =
        raw === null ? null : typeof raw === "number" && Number.isFinite(raw) ? Math.min(86_400, Math.max(1, Math.round(raw))) : undefined;
      if (durationOverrideSec === undefined) return json(400, { error: "durationOverrideSec" });
      await prisma.playlistItem.update({ where: { id: playlistItemId }, data: { durationOverrideSec } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }
    if (playlistItemId && method === "DELETE") {
      await prisma.playlistItem.delete({ where: { id: playlistItemId } });
      await touchState();
      await broadcastDisplayState();
      return json(200, { ok: true });
    }

    if (pathname === "/api/upload") {
      return json(501, { error: "Desktop build gebruikt lokale bestandskeuze, geen upload route." });
    }

    if (pathname === "/api/localfile") {
      return json(501, { error: "Desktop build gebruikt directe bestands-URL's, geen proxy route." });
    }

    if (pathname === "/api/proof-of-play-logo" && method === "GET") {
      const dataUrl = readLocalImageAsDataUrl(searchParams.get("path"));
      if (!dataUrl) {
        return json(404, { error: "Logo niet gevonden" });
      }
      return json(200, { dataUrl });
    }

    if (pathname === "/api/sponsor-plays" && method === "GET") {
      return await handleSponsorPlaysList(searchParams);
    }
    if (pathname === "/api/sponsor-plays/export.csv" && method === "GET") {
      return await handleSponsorPlaysCsv(searchParams);
    }
    if (pathname === "/api/sponsor-guarantees" && method === "GET") {
      const matchId = searchParams.get("matchId");
      if (!matchId) return json(400, { error: "matchId ontbreekt" });
      const payload = await sponsorGuaranteeLive(prisma, matchId);
      if (!payload) return json(404, { error: "Wedstrijd niet gevonden" });
      return json(200, { ...payload, reserveSec: sponsorGuaranteeSettings.reserveSec });
    }
    if (pathname === "/api/sponsor-plays/summary" && method === "GET") {
      return await handleSponsorPlaysSummary(searchParams);
    }

    return json(404, { error: "Unknown API route" });
  } catch (err) {
    requireOpts().log(`[api] ${String(err)}`);
    return json(500, {
      error: err instanceof Error ? err.message : String(err),
    });
  }
}

/**
 * Commando's die het sponsor-segment effectief opnieuw starten — telemetrie-ledger
 * moet dan leeg, anders blijft "schermtijd verbruikt" oude waarden tonen na een reset.
 */
function commandResetsSponsorTelemetry(cmd: Command): boolean {
  switch (cmd.type) {
    case "match:setStatus":
    case "match:setActive":
    case "timer:preset":
    case "sport:setPeriod":
      return true;
    case "timer:set":
      return cmd.seconds === 0;
    default:
      return false;
  }
}

/**
 * Commando's worden strikt na elkaar uitgevoerd (desktop, mobiel, cloud en tick-loop delen dezelfde
 * DisplayState- en Match-rij) en elk commando draait in één SQLite-transactie: een fout halverwege
 * laat geen halve stand achter.
 */
let commandQueue: Promise<unknown> = Promise.resolve();

/**
 * Zet een schrijfactie op DisplayState in dezelfde rij als de commando's. Wie de stand eerst leest
 * en daarna schrijft (tick-loop, `touchState`), doet dat hier: dan kan er geen commando tussen
 * lezen en schrijven vallen dat vervolgens overschreven wordt.
 *
 * Niet aanroepen vanuit een taak die zelf al in de rij staat: die wacht dan op zichzelf.
 */
function enqueueStateWrite<T>(job: () => Promise<T>): Promise<T> {
  const next = commandQueue.then(job, job);
  commandQueue = next.catch(() => undefined);
  return next;
}

/** Een commando dat niets hoefde te doen, bv. de periodeknop van de periode die al loopt. */
function commandLeftStateUnchanged(result: CommandAck): boolean {
  if (!result.ok) return false;
  const detail = result.result;
  return !!detail && typeof detail === "object" && (detail as { unchanged?: unknown }).unchanged === true;
}

export async function runCommand(input: Command): Promise<CommandAck> {
  return executeCommand(input, null);
}

/**
 * Commando uit de cloud-relay (telefoon over internet). Wordt per cloud-id hoogstens één keer
 * uitgevoerd: een herhaalde levering, omdat de bevestiging naar de cloud mislukte, wijzigt niets en
 * geeft de oorspronkelijke uitkomst terug (`server/cloud-command-ledger.ts`).
 */
export async function runCloudCommand(
  cloudCommandId: string,
  input: unknown,
): Promise<{ ack: CommandAck; duplicate: boolean }> {
  let duplicate = false;
  const ack = await executeCommand(input as Command, cloudCommandId, () => {
    duplicate = true;
  });
  return { ack, duplicate };
}

export async function markCloudCommandAcked(cloudCommandId: string): Promise<void> {
  await markLedgerAcked(prisma, cloudCommandId);
}

export async function pruneCloudCommandLedger(): Promise<number> {
  return pruneAppliedCloudCommands(prisma);
}

async function executeCommand(
  input: Command,
  cloudCommandId: string | null,
  onDuplicate?: () => void,
): Promise<CommandAck> {
  const run = async (): Promise<CommandAck> => {
    try {
      const parsed = CommandSchema.safeParse(input);
      const execute = (tx: Prisma.TransactionClient) => {
        if (!parsed.success) throw parsed.error;
        return handleCommand(parsed.data, tx);
      };
      let result: CommandAck;
      if (cloudCommandId !== null) {
        const outcome = await runCloudCommandOnce(prisma, cloudCommandId, execute);
        if (outcome.duplicate) {
          requireOpts().log(`[cloud-control] commando ${cloudCommandId} was al uitgevoerd; niet opnieuw`);
          onDuplicate?.();
          return outcome.ack;
        }
        result = outcome.ack;
      } else {
        result = await prisma.$transaction(execute, {
          maxWait: 10_000,
          timeout: 20_000,
        });
      }
      const cmd = parsed.success ? parsed.data : null;
      if (cmd && result.ok && commandResetsSponsorTelemetry(cmd) && !commandLeftStateUnchanged(result)) {
        resetSponsorLedger();
        // Nieuwe fase: vastleggen wat elke sponsor hier geboekt heeft (en mag inhalen).
        void snapshotPhaseBookingsForCurrentMatch();
      }
      await broadcastDisplayState();
      if (result.ok && result.warning) {
        sendControl("display:error", { message: result.warning });
      }
      return result;
    } catch (err) {
      if (isCommandUserError(err)) {
        requireOpts().log(`[command] ${err.code}`);
        sendControl("display:error", { message: err.code, code: err.code, params: err.params });
        return { ok: false, error: err.code, code: err.code, params: err.params };
      }
      const message = err instanceof Error ? err.message : String(err);
      requireOpts().log(`[command] ${message}`);
      sendControl("display:error", { message });
      return { ok: false, error: message };
    }
  };
  const next = commandQueue.then(run, run);
  commandQueue = next.catch(() => undefined);
  return next;
}

/**
 * Klokken die de officiële console volgen, hebben daar hun eigen claxon: die van ArenaCue zwijgt dan.
 * `electron/official-clock.ts` zet dit zolang het signaal er is en weer uit zodra het wegvalt.
 */
let officialClockHornMute = { game: false, shot: false };

export function setOfficialClockHornMute(next: { game: boolean; shot: boolean }): void {
  officialClockHornMute = { game: Boolean(next.game), shot: Boolean(next.shot) };
}

/** Telt de klok van de actieve wedstrijd op of af? Zonder wedstrijd: af, zoals bij de meeste zaalsporten. */
export async function getOfficialClockContext(): Promise<{ direction: "down" | "up" }> {
  const match = await tickMatchInfo(await getStateRowCached());
  return { direction: match && getSportProfile(match.sport).timerMode === "COUNT_UP" ? "up" : "down" };
}

let officialClockLastError = "";

/**
 * Stuurt wedstrijdklok en shotclock bij naar wat de officiële console toont. Loopt in dezelfde
 * wachtrij als de commando's; starten en pauzeren gaan via `timer:start` en `timer:pause`, zodat ze
 * precies doen wat de knop doet. Geeft terug waarom de wedstrijdklok eventueel niet gevolgd wordt.
 */
export async function syncOfficialClock(
  targets: OfficialClockTargets,
): Promise<{ gameHold: OfficialClockHoldReason | null }> {
  // Voorcontrole op de gecachte stand: meestal valt er niets te doen en blijft de database met rust.
  const cached = await getStateRowCached();
  const cachedMatch = await tickMatchInfo(cached);
  const previewAt = Date.now();
  const gamePreview = targets.game
    ? planGameClockSync({ state: cached, match: cachedMatch, official: targets.game, nowMs: previewAt })
    : null;
  const shotPreview = targets.shot
    ? planShotClockSync({ state: cached, sport: cachedMatch?.sport ?? null, official: targets.shot, nowMs: previewAt })
    : null;
  let gameHold = gamePreview?.hold ?? null;
  if ((!gamePreview || !gameSyncHasWork(gamePreview)) && !shotPreview) return { gameHold };

  const run = async (): Promise<{ gameHold: OfficialClockHoldReason | null }> => {
    try {
      await prisma.$transaction(
        async (tx) => {
          // Opnieuw plannen op de stand van nu: tussen de voorcontrole en dit moment kan een commando zijn uitgevoerd.
          let state = await tx.displayState.findUnique({ where: { id: 1 } });
          if (!state) return;
          const match = state.matchId
            ? await tx.match.findUnique({
                where: { id: state.matchId },
                select: { sport: true, currentPeriod: true, periodDurationSec: true },
              })
            : null;
          if (targets.game) {
            const plan = planGameClockSync({ state, match, official: targets.game, nowMs: Date.now() });
            gameHold = plan.hold;
            if (plan.before) {
              state = await tx.displayState.update({
                where: { id: 1 },
                data: { ...plan.before, updatedAt: nextStateUpdatedAt(state.updatedAt) },
              });
            }
            if (plan.command) {
              await handleCommand({ type: plan.command }, tx);
              state = (await tx.displayState.findUnique({ where: { id: 1 } })) ?? state;
            }
            if (plan.after) {
              state = await tx.displayState.update({
                where: { id: 1 },
                data: { ...plan.after, updatedAt: nextStateUpdatedAt(state.updatedAt) },
              });
            }
          }
          if (targets.shot) {
            const patch = planShotClockSync({
              state,
              sport: match?.sport ?? null,
              official: targets.shot,
              nowMs: Date.now(),
            });
            if (patch) {
              await tx.displayState.update({
                where: { id: 1 },
                data: { ...patch, updatedAt: nextStateUpdatedAt(state.updatedAt) },
              });
            }
          }
        },
        { maxWait: 10_000, timeout: 20_000 },
      );
      await broadcastDisplayState();
      officialClockLastError = "";
    } catch (err) {
      // Zelfde fout bij elke poging (tien keer per seconde): één regel in het logboek volstaat.
      const message = isCommandUserError(err) ? err.code : err instanceof Error ? err.message : String(err);
      if (message !== officialClockLastError) {
        officialClockLastError = message;
        requireOpts().log(`[official-clock] bijsturen: ${message}`);
      }
    }
    return { gameHold };
  };
  const next = commandQueue.then(run, run);
  commandQueue = next.catch(() => undefined);
  return next;
}

type ExportMatch = Awaited<ReturnType<typeof prisma.match.findUnique>>;

function escapeHtml(value: unknown): string {
  return String(value ?? "")
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#39;");
}

function renderHtml(
  match: NonNullable<ExportMatch> & {
    homeTeam: {
      players: { id: string; number: number; firstName: string; lastName: string }[];
      name: string;
    };
    awayTeam: {
      players: { id: string; number: number; firstName: string; lastName: string }[];
      name: string;
    };
    events: {
      id: string;
      type: string;
      minute: number;
      period?: number | null;
      clockSec?: number | null;
      teamId: string | null;
      playerInId: string | null;
      playerOutId: string | null;
      note: string | null;
      createdAt: Date;
    }[];
  },
) {
  const playerMap: Record<string, string> = {};
  for (const player of match.homeTeam.players) {
    playerMap[player.id] = `#${player.number} ${player.firstName} ${player.lastName}`;
  }
  for (const player of match.awayTeam.players) {
    playerMap[player.id] = `#${player.number} ${player.firstName} ${player.lastName}`;
  }
  const sport = normalizeSport(match.sport);
  const profile = getSportProfile(sport);

  const rows = match.events
    .map((event) => {
      const playerIn = event.playerInId ? playerMap[event.playerInId] : "";
      const playerOut = event.playerOutId ? playerMap[event.playerOutId] : "";
      const team =
        event.teamId === match.homeTeamId
          ? match.homeTeam.name
          : event.teamId === match.awayTeamId
            ? match.awayTeam.name
            : "";
      const description =
        event.type === "GOAL"
          ? `Goal — ${team}${playerIn ? ` · ${playerIn}` : ""}`
          : event.type === "POINT"
            ? `Punt — ${team} ${event.note ?? ""}`
            : event.type === "SET_WON"
              ? `Setwinst — ${team} (${event.note ?? ""})`
              : event.type === "SUB"
                ? `Sub: ${playerOut} → ${playerIn}`
                : event.type === "CARD_YELLOW"
                  ? `Yellow — ${playerIn}`
                  : event.type === "CARD_RED"
                    ? `Red — ${playerIn}`
                    : event.type === "CARD_GREEN"
                      ? `Green — ${playerIn}`
                      : event.type === "TIMEOUT"
                        ? `Time-out — ${team} (${event.note ?? ""})`
                        : event.type === "TECHNICAL_TIMEOUT"
                          ? "Technical time-out"
                          : event.type === "FOUL"
                            ? `${profile.statLabel ?? "Fout"} — ${team} (${event.note ?? ""})`
                            : event.type === "PERIOD"
                              ? `Periode — ${event.note ?? ""}`
                              : event.type === "TIMER_ADJUST"
                                ? `Timer adjust — ${event.note ?? ""}`
                                : `${event.type}${event.note ? ` — ${event.note}` : ""}`;
      const periodLabel =
        event.period != null && profile.timerMode !== "COUNT_UP"
          ? sportPeriodLabel(sport, event.period)
          : "";
      const clockLabel =
        typeof event.clockSec === "number" && Number.isFinite(event.clockSec) && profile.timerMode !== "NONE"
          ? formatSportClock(sport, event.clockSec)
          : profile.timerMode === "NONE"
            ? ""
            : `${event.minute}'`;
      const when = [periodLabel, clockLabel].filter(Boolean).join(" · ") || `${event.minute}'`;
      return `<tr><td>${escapeHtml(when)}</td><td>${escapeHtml(event.type)}</td><td>${escapeHtml(description)}</td></tr>`;
    })
    .join("");

  return `<!doctype html>
<html><head><meta charset="utf-8"><title>Match summary</title>
<style>
  body { font-family: Inter, system-ui, sans-serif; max-width: 800px; margin: 2em auto; padding: 1em; }
  h1 { font-size: 2em; margin-bottom: 0; }
  .sub { color:#666; margin-top:0.25em; }
  .score { font-size: 4em; font-weight: 900; text-align:center; margin: 0.5em 0;}
  table { width: 100%; border-collapse: collapse; margin-top: 1.5em; }
  td,th { padding: 0.4em 0.6em; border-bottom: 1px solid #ddd; text-align: left; vertical-align: top; }
  th { background: #f5f5f5; }
  @media print { body { margin: 0; } }
</style></head>
<body>
  <h1>${escapeHtml(match.homeTeam.name)} vs ${escapeHtml(match.awayTeam.name)}</h1>
  <div class="sub">Status: ${escapeHtml(match.status)} · ${escapeHtml(new Date(match.createdAt).toLocaleString())}</div>
  <div class="score">${escapeHtml(`${match.homeScore} – ${match.awayScore}`)}</div>
  <table>
    <thead><tr><th>Tijd</th><th>Type</th><th>Omschrijving</th></tr></thead>
    <tbody>${rows || '<tr><td colspan="3">No events</td></tr>'}</tbody>
  </table>
</body></html>`;
}

export async function buildMatchExport(matchId: string, format: ExportFormat) {
  const match = await prisma.match.findUnique({
    where: { id: matchId },
    include: {
      homeTeam: { include: { players: true } },
      awayTeam: { include: { players: true } },
      events: { orderBy: { createdAt: "asc" } },
    },
  });

  if (!match) {
    throw new Error("Match not found");
  }

  const baseName = `${match.homeTeam.shortName || "home"}-vs-${match.awayTeam.shortName || "away"}-${match.id.slice(0, 8)}`;
  if (format === "html") {
    return {
      suggestedName: `${baseName}.html`,
      content: renderHtml(match),
      mimeType: "text/html; charset=utf-8",
    };
  }

  return {
    suggestedName: `${baseName}.json`,
    content: JSON.stringify(match, null, 2),
    mimeType: "application/json; charset=utf-8",
  };
}
