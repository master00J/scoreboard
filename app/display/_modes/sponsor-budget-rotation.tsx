"use client";

import {
  useCallback,
  useEffect,
  useLayoutEffect,
  useMemo,
  useRef,
  useState,
  type ReactNode,
  type SyntheticEvent,
} from "react";
import { DisplayHeldImage } from "@/components/display-held-image";
import { DisplayMediaStage } from "@/components/display-media-stage";
import { DisplayVideo } from "@/components/display-video";
import { DISPLAY_COVER_MEDIA_STYLE } from "@/lib/display-cover-media-style";
import type { MediaItem, Sponsor, SponsorSection } from "@/lib/types";
import type { DisplayMediaDiagnosticPayload } from "@/lib/desktop-bridge";
import { matchPlayBudgetSeconds } from "@/lib/sponsor-distribution";
import { isSequenceParticipant, sequenceStartIndex } from "@/lib/media-sequences";
import { scheduledSlotRearms, type ScheduledSlotIdentity } from "@/lib/sponsor-display-helpers";
import { sponsorTelemetrySegmentKey, resolveVideoExpectedPlaySec } from "@/lib/sponsor-telemetry";
import {
  reportSponsorClipEnd,
  reportSponsorClipProgress,
  reportSponsorClipStart,
} from "@/lib/use-socket";
import { mediaUrl } from "@/lib/media-url";
import { MEDIA_HANDOVER_HOLD_MS, mediaHandoverHoldSrc, type ShownPicture } from "@/lib/media-handover-hold";
import { reportDisplayPlaybackToMain } from "@/lib/report-display-playback";
import {
  reportDisplayMediaDiagnostic,
  videoElementDiagnosticFields,
} from "@/lib/report-display-media-diagnostic";
import { applyMatchSponsorMediaPin } from "@/lib/match-sponsor-rotation-media";
import { filterMediaForSponsorSpreadSection } from "@/lib/sponsor-match-spread-media";
import { mediaAllowedForSponsorPhase } from "@/lib/sponsor-media-phases";
import { buildSponsorRotationMediaList } from "@/lib/sponsor-playback-order";
import {
  PreviewSlideProgressBar,
  useTimedSlideProgress,
} from "../_components/preview-slide-progress";
import { sponsorTelemetryActiveClipElapsedSec } from "@/lib/sponsor-telemetry";
import { evaluateDroppedFrames, type FrameQualityReading } from "@/lib/dropped-frames-watchdog";
import {
  billableVisibleSec,
  createVisiblePlayClock,
  markVisiblePlayShown,
  observeVisiblePlayPosition,
  setVisiblePlayPaused,
  visiblePlayMs,
  visiblePlayShown,
  type VisiblePlayClock,
} from "@/lib/visible-play-clock";

type Plan = {
  sponsorId: string;
  mediaId: string;
  item: MediaItem;
  /** Index in de actieve media-lijst van deze sponsor; pas na afloop clip wordt de cursor verhoogd (Strict Mode-safe). */
  mediaIndex: number;
  /** Schatting voor telemetry / voorbeeldbalk; video gebruikt echte eindtijd waar mogelijk. */
  playSec: number;
};

const SPONSOR_VIDEO_FAULT_PAUSE_MS = 20_000;
const SPONSOR_MEDIA_FAULT_COOLDOWN_MS = 5 * 60_000;
const SPONSOR_CROSS_SPONSOR_VIDEO_RELEASE_MS = 1_200;
const SPONSOR_PLAYBACK_OWNER_STALE_MS = 4_000;
const sponsorBudgetPlaybackOwners = new Map<string, { ownerId: string; heartbeatMs: number }>();
let sponsorBudgetPlaybackOwnerSeq = 0;

/** Een foto die na zoveel tijd nog niet op het scherm staat, telt als niet speelbaar. */
const SPONSOR_IMAGE_SHOW_TIMEOUT_MS = 8_000;

/**
 * Rotatiecursor per sponsor, buiten de component-state.
 *
 * Tussen twee ingeroosterde vertoningen wordt deze component ge-unmount — het rooster
 * toont dan het scorebord — waardoor `stateRef` opnieuw wordt opgebouwd. Stond de cursor
 * in component-state, dan begon elke vertoning weer bij clip 1 en speelde een sponsor met
 * meerdere bestanden altijd hetzelfde bestand. De cursor hoort bij de sponsor binnen dit
 * segment, niet bij de mount.
 */
const sponsorRotationCursors = new Map<string, number>();
/** Laatste scope waarvoor de cursors zijn genuld; voorkomt een reset bij elke mount. */
let sponsorRotationCursorScope: string | null = null;

function resetSponsorRotationCursors(scope: string): void {
  const prefix = `${scope}::`;
  for (const key of Array.from(sponsorRotationCursors.keys())) {
    if (key.startsWith(prefix)) sponsorRotationCursors.delete(key);
  }
}

function estimatePlaySec(item: MediaItem, sponsor: Sponsor): number {
  if (item.type === "VIDEO") {
    return Math.max(3, item.durationSec > 0 ? item.durationSec : 30);
  }
  return Math.max(
    1,
    item.durationSec > 0 ? item.durationSec : sponsor.imageDefaultSec || 10,
  );
}

/**
 * Voorkomt dat een corrupte / extreem lange container-`duration` het sponsor-budget
 * in één keer leegtrekt (`spentPerSponsor` schiet omhoog → geen eligible sponsors meer).
 */
function capBilledSecondsForSponsorBudget(
  item: MediaItem,
  scheduledPlaySec: number,
  rawSeconds: number,
): number {
  const raw = Math.max(0, rawSeconds);
  const catalogBase =
    item.durationSec > 0
      ? item.durationSec
      : item.type === "VIDEO"
        ? Math.max(8, scheduledPlaySec)
        : scheduledPlaySec;
  const basis = Math.max(catalogBase, scheduledPlaySec, 8);
  const ceiling = Math.min(30 * 60, Math.max(45, basis * 8 + 180));
  return Math.min(raw, ceiling);
}

/**
 * Sponsorroulering met budget per sectie (prematch / wedstrijd / rust).
 *
 * - Budget (seconden) = gewenste schermtijd in die sectie (minimum; clips lopen altijd uit).
 * - Per clip: sponsor met laagste gebruiksgraad (spent/budget) eerst;
 *   bij gelijke stand round-robin zodat niet steeds dezelfde sponsor wint.
 * - Afbeelding: duur via timer. Video: doorspelen tot `ended`, met fallback-timeout.
 * - Verbruik (spent) wordt pas bij het einde van de clip bijgeschreven (werkelijke videolengte).
 * - Als elke actieve sponsor zijn budget gehaald heeft: rotatie stopt, tenzij `cycleBudgetForever`
 *   (nieuwe ronde / doorlopende loop tot de fase wisselt).
 * - Optioneel `fallback` wanneer budget op is en niet opnieuw wordt gestart (typisch scorebord).
 */
export function SponsorBudgetRotation({
  sponsors,
  section,
  matchStatus,
  sponsorIdFilter,
  playbackTelemetry = null,
  followPlayback = false,
  followClip = null,
  mediaObjectFit = "cover",
  showPreviewProgress = false,
  renderVideo = true,
  fallback = null,
  cycleBudgetForever = false,
  paused = false,
  restartCurrentOnResume = false,
  matchSponsorMediaId = null,
  matchSponsorMedia = null,
  budgetSeconds = null,
  chrome = "black",
  scheduledAppearanceKey = null,
  scheduledMediaIndex = null,
  offScreen = false,
}: {
  sponsors: Sponsor[];
  section: SponsorSection;
  matchStatus?: string;
  sponsorIdFilter?: string | null;
  playbackTelemetry?: { matchId: string; matchStatus: string } | null;
  /** Wedstrijd → Aftrap: vaste matchsponsor-clip in prematch (niet hele sponsor-medialijst). */
  matchSponsorMediaId?: string | null;
  matchSponsorMedia?: MediaItem | null;
  /** Window-engine (volleybal): overschrijft sectie-budgetten uit sportBudgetsJson. */
  budgetSeconds?: ((sponsor: Sponsor) => number) | null;
  /** Embedded control-preview: volg alleen de ledger, nooit een eigen rotatie (die mist verbruikte budget-ticks). */
  followPlayback?: boolean;
  /** Preview volgt exact de actieve clip van het hoofdscherm (via sponsor-ledger). */
  followClip?: {
    sponsorId: string;
    mediaId: string;
    startedAtMs: number;
    expectedPlaySec: number;
    clipSessionId?: string;
    playbackPositionMs?: number;
    paused?: boolean;
  } | null;
  mediaObjectFit?: "cover" | "contain";
  showPreviewProgress?: boolean;
  /** Voor embedded control-preview: toon context/voortgang zonder extra video-decoder. */
  renderVideo?: boolean;
  /** Getoond nadat minstens één clip is gespeeld en er geen budget meer over is. */
  fallback?: ReactNode;
  /** Zet spent terug naar nul zodra iedereen zijn quotum haalde — oneindige cyclus binnen de fase. */
  cycleBudgetForever?: boolean;
  /** Tijdelijk pauzeren zonder current clip te vergeten, bv. tijdens goal/wissel-overlay. */
  paused?: boolean;
  /**
   * De pauze komt door vervangende schermcontent. Reken het reeds getoonde deel af,
   * maar behoud sponsor en mediacursor en speel dezelfde clip na afloop vanaf 0:00.
   */
  restartCurrentOnResume?: boolean;
  /**
   * `clear`: geen zwart vlak — het scorebord eronder blijft zichtbaar tot de clip
   * zijn eerste frame heeft. Voorkomt een flits tussen media en bord in het rooster.
   */
  chrome?: "black" | "clear";
  /**
   * Wisselt per ingeroosterde vertoning. Zonder dit blijft bij dezelfde sponsor
   * `completedScheduledSponsorSlotRef` staan en start de volgende clip niet.
   */
  scheduledAppearanceKey?: string | null;
  /**
   * De hoeveelste vertoning van de ingeroosterde sponsor dit is. Het rooster rekent de duur van
   * het slot uit met clip `index % aantal`; de speler pakt dezelfde. Op een eigen teller liep
   * dat uiteen na een herstart of een extra gespeelde clip: een slot van 10 s kreeg dan de clip
   * van 30 s en de volgende sponsor viel weg.
   */
  scheduledMediaIndex?: number | null;
  /**
   * Het beeld speelt door maar niemand ziet het: stadionvenster verborgen of een andere laag
   * erboven. Alleen de proof-of-play-klok staat dan stil; de clip zelf loopt gewoon verder.
   */
  offScreen?: boolean;
}) {
  const followMode = followPlayback;
  const ownerIdRef = useRef<string>("");
  if (!ownerIdRef.current) {
    sponsorBudgetPlaybackOwnerSeq += 1;
    ownerIdRef.current = `sbr-${sponsorBudgetPlaybackOwnerSeq}`;
  }
  const playbackOwnerKey =
    !followMode && playbackTelemetry
      ? sponsorTelemetrySegmentKey(
          playbackTelemetry.matchId,
          playbackTelemetry.matchStatus,
          section,
        )
      : null;
  const [isPlaybackOwner, setIsPlaybackOwner] = useState(playbackOwnerKey == null);

  useEffect(() => {
    const ownerId = ownerIdRef.current;
    if (!playbackOwnerKey) {
      setIsPlaybackOwner(true);
      return;
    }

    const claimIfAvailable = () => {
      const now = Date.now();
      const current = sponsorBudgetPlaybackOwners.get(playbackOwnerKey);
      if (
        !current ||
        current.ownerId === ownerId ||
        now - current.heartbeatMs > SPONSOR_PLAYBACK_OWNER_STALE_MS
      ) {
        sponsorBudgetPlaybackOwners.set(playbackOwnerKey, { ownerId, heartbeatMs: now });
        setIsPlaybackOwner(true);
        return;
      }
      setIsPlaybackOwner(false);
    };

    claimIfAvailable();
    const id = window.setInterval(claimIfAvailable, 750);
    return () => {
      window.clearInterval(id);
      if (sponsorBudgetPlaybackOwners.get(playbackOwnerKey)?.ownerId === ownerId) {
        sponsorBudgetPlaybackOwners.delete(playbackOwnerKey);
      }
    };
  }, [playbackOwnerKey]);

  const rotationMediaForSponsor = useCallback(
    (sponsor: Sponsor) => {
      const base = buildSponsorRotationMediaList(
        filterMediaForSponsorSpreadSection(
          (sponsor.media ?? []).filter((m) => m.active),
          section,
          matchStatus,
        ),
        sponsor.sponsorPlaybackOrderJson,
        sponsor.sponsorPlaybackRepeatsJson,
      );
      return applyMatchSponsorMediaPin(section, sponsor, base, {
        matchSponsorMediaId,
        matchSponsorMedia,
        sponsorIdFilter,
      });
    },
    [section, matchStatus, matchSponsorMediaId, matchSponsorMedia, sponsorIdFilter],
  );
  const budgetFn = useCallback(
    (s: Sponsor) =>
      budgetSeconds ? budgetSeconds(s) : budgetFor(s, section, matchStatus),
    [section, matchStatus, budgetSeconds],
  );
  const activeSponsors = useMemo(() => {
    let list = sponsors.filter((s) => {
      const sectionMedia = rotationMediaForSponsor(s);
      return (
        s.active &&
        budgetFn(s) > 0 &&
        sectionMedia.length > 0
      );
    });
    /**
     * Alleen control-ingestie: ledger = bron van waarheid. Bij preview moet dezelfde
     * volgorde/fase-filter gebruikt worden als op het stadionscherm.
     */
    if (followMode && followClip) {
      const s = sponsors.find((x) => x.id === followClip.sponsorId);
      if (s?.active && !list.some((x) => x.id === s.id)) {
        const hasPhaseMedia = (s.media ?? []).some(
          (m) => m.active && mediaAllowedForSponsorPhase(m, section, matchStatus),
        );
        if (hasPhaseMedia) list = [...list, s];
      }
    }
    if (sponsorIdFilter) {
      list = list.filter((s) => s.id === sponsorIdFilter);
    }
    return list;
  }, [sponsors, section, matchStatus, sponsorIdFilter, followMode, followClip?.sponsorId, rotationMediaForSponsor, budgetFn]);

  const [cycleId, setCycleId] = useState(0);
  const [slideTick, setSlideTick] = useState(0);
  const [current, setCurrent] = useState<Plan | null>(null);
  const [videoProgressDurationMs, setVideoProgressDurationMs] = useState(0);
  const [videoFaultPauseUntilMs, setVideoFaultPauseUntilMs] = useState(0);
  /** >0: niets speelbaar omdat alle resterende clips in fout-cooldown zitten; opnieuw kiezen op dit tijdstip. */
  const [faultCooldownRecheckAtMs, setFaultCooldownRecheckAtMs] = useState(0);
  const playbackProgressMsRef = useRef(0);

  const stateRef = useRef<{
    mediaCursor: Record<string, number>;
    passMediaIds: Record<string, string[]>;
    spentPerSponsor: Record<string, number>;
  }>({
    mediaCursor: {},
    passMediaIds: {},
    spentPerSponsor: {},
  });
  const tieBreakCursorRef = useRef(0);
  /** Beurt waarvoor een reeks al bij haar eerste bestand gezet is. */
  const sequenceAppearanceRef = useRef<string | null>(null);
  const videoCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoFallbackTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const earlyEndedCommitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const sponsorSwitchTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const videoFaultBurstRef = useRef<number[]>([]);
  const videoFaultCooldownUntilRef = useRef(0);
  const mediaFaultCooldownUntilRef = useRef<Record<string, number>>({});
  const lastVideoFaultAdvanceAtRef = useRef(0);
  const playedClipRef = useRef(false);
  const finishedClipKeyRef = useRef<string | null>(null);
  const clipSessionRef = useRef<{ key: string; id: string } | null>(null);
  const completedScheduledSponsorSlotRef = useRef<string | null>(null);
  const scheduledSlotIdentityRef = useRef<ScheduledSlotIdentity>({ sponsorId: null, appearanceKey: null });
  const [sponsorSwitchReleaseUntilMs, setSponsorSwitchReleaseUntilMs] = useState(0);
  const [sponsorSwitchHoldFrame, setSponsorSwitchHoldFrame] = useState<string | null>(null);
  const lastCompletedVideoFrameRef = useRef<string | null>(null);
  /** Laatste beeld op het scherm, en het beeld dat tijdens een overgang blijft staan. */
  const shownPictureRef = useRef<ShownPicture | null>(null);
  /** De video die nu op het scherm staat: bij een wissel komt daar het laatste frame vandaan. */
  const shownVideoElRef = useRef<HTMLVideoElement | null>(null);
  const clipLayerRef = useRef<HTMLDivElement | null>(null);
  const [handoverHold, setHandoverHold] = useState<string | null>(null);
  const telemetryClipRef = useRef<{
    key: string;
    matchId: string;
    segmentKey: string;
    sponsorId: string;
    mediaId: string;
    clipSessionId: string;
    startedAtMs: number;
    itemType: MediaItem["type"];
    ended: boolean;
  } | null>(null);
  const lastPausedTelemetryRef = useRef<boolean | null>(null);
  const lastProgressReportMsRef = useRef(0);
  const pausedRef = useRef(!!paused);
  pausedRef.current = !!paused;
  const offScreenRef = useRef(offScreen);
  offScreenRef.current = offScreen;
  const currentRef = useRef<Plan | null>(null);
  const visibleClipKeyRef = useRef<string | null>(null);
  /** Echt zichtbare tijd van de huidige clip (start pas bij gedecodeerde foto / eerste videoframe). */
  const playClockRef = useRef<VisiblePlayClock | null>(null);
  /** Zichtbare tijd van de vorige clip: telemetry-cleanups lopen pas na de sleutelwissel. */
  const previousVisibleClipRef = useRef<{ key: string | null; sec: number }>({ key: null, sec: 0 });
  /** Sleutel van de clip waarvan het beeld echt op het scherm staat. */
  const [shownClipKey, setShownClipKey] = useState<string | null>(null);
  const accountingPaused = !!paused || offScreen;
  const accountingPausedRef = useRef(accountingPaused);
  accountingPausedRef.current = accountingPaused;
  const restartPendingClipKeyRef = useRef<string | null>(null);
  const followClipSessionRef = useRef<string | null>(null);

  const sponsorsById = useMemo(() => {
    const m: Record<string, Sponsor> = {};
    for (const s of sponsors) m[s.id] = s;
    return m;
  }, [sponsors]);

  /**
   * Reset alleen wanneer de fase of de actieve sponsor-set wijzigt.
   * Budget/media-wijzigingen tijdens een fase mogen het reeds verbruikte budget
   * niet wissen; anders krijgt een sponsor na een tijdswijziging onterecht een
   * nieuwe volledige cyclus.
   */
  const phaseSponsorSignature = useMemo(
    () =>
      sponsors
        .filter((s) => {
          const sectionMedia = rotationMediaForSponsor(s);
          return (
            s.active &&
            budgetFn(s) > 0 &&
            sectionMedia.length > 0
          );
        })
        .map((s) => s.id)
        .sort()
        .join("|"),
    [sponsors, section, matchStatus, rotationMediaForSponsor, matchSponsorMediaId, budgetFn],
  );

  /**
   * Scope van de rotatiecursor: zelfde wedstrijd + sectie + sponsorset ⇒ zelfde scope, dus
   * de cursor loopt door over vertoningen heen. Wisselt de fase of de sponsorset, dan is het
   * een nieuw segment en begint de rotatie weer bij clip 1.
   */
  const cursorScope = useMemo(
    () =>
      [
        playbackTelemetry?.matchId ?? "no-match",
        section,
        matchStatus ?? "-",
        phaseSponsorSignature,
      ].join("::"),
    [playbackTelemetry?.matchId, section, matchStatus, phaseSponsorSignature],
  );

  /**
   * Scope + follow-modus via refs, zodat de lees/schrijf-helpers een stabiele identiteit
   * houden: ze zitten in de deps van `advanceAfterSlide`, en dat is de callback waar de
   * slide-timer aan hangt. Een wisselende identiteit zou die timer telkens herstarten.
   */
  const cursorScopeRef = useRef(cursorScope);
  cursorScopeRef.current = cursorScope;
  const followPlaybackRef = useRef(followPlayback);
  followPlaybackRef.current = followPlayback;

  const readMediaCursor = useCallback(
    (sponsorId: string, initialIndex = 0) =>
      sponsorRotationCursors.get(`${cursorScopeRef.current}::${sponsorId}`) ?? initialIndex,
    [],
  );
  const writeMediaCursor = useCallback((sponsorId: string, value: number) => {
    if (followPlaybackRef.current) return;
    sponsorRotationCursors.set(`${cursorScopeRef.current}::${sponsorId}`, value);
  }, []);

  useEffect(() => {
    if (sponsorRotationCursorScope !== cursorScope) {
      resetSponsorRotationCursors(cursorScope);
      sponsorRotationCursorScope = cursorScope;
    }
  }, [cursorScope]);

  useEffect(() => {
    /**
     * Wisselt alleen de sponsorset (bv. sponsor uitgezet), dan loopt de telemetry-cleanup
     * niet mee. Sluit de lopende clip hier af, anders blijft hij als actieve clip in de
     * ledger staan (gepauzeerd = voor altijd "bezig") en gaat zijn schermtijd verloren.
     */
    const inflight = telemetryClipRef.current;
    if (inflight && !inflight.ended) {
      const clock = playClockRef.current;
      finishTelemetryClipRef.current(clock ? billableVisibleSec(clock, Date.now()) : 0, {
        reason: "rotation_reset",
      });
    }
    if (earlyEndedCommitTimerRef.current != null) {
      clearTimeout(earlyEndedCommitTimerRef.current);
      earlyEndedCommitTimerRef.current = null;
    }
    stateRef.current = {
      mediaCursor: {},
      passMediaIds: {},
      spentPerSponsor: {},
    };
    tieBreakCursorRef.current = 0;
    playedClipRef.current = false;
    clipSessionRef.current = null;
    telemetryClipRef.current = null;
    completedScheduledSponsorSlotRef.current = null;
    lastPausedTelemetryRef.current = null;
    setCycleId((c) => c + 1);
    setSlideTick(0);
    setCurrent(null);
    setVideoProgressDurationMs(0);
    setVideoFaultPauseUntilMs(0);
    setSponsorSwitchReleaseUntilMs(0);
    setSponsorSwitchHoldFrame(null);
    lastCompletedVideoFrameRef.current = null;
    playbackProgressMsRef.current = 0;
    if (sponsorSwitchTimerRef.current != null) {
      clearTimeout(sponsorSwitchTimerRef.current);
      sponsorSwitchTimerRef.current = null;
    }
  }, [section, matchStatus, phaseSponsorSignature]);

  useEffect(() => {
    const next = {
      sponsorId: sponsorIdFilter ?? null,
      appearanceKey: scheduledAppearanceKey ?? null,
    };
    const prev = scheduledSlotIdentityRef.current;
    scheduledSlotIdentityRef.current = next;
    if (scheduledSlotRearms(prev, next)) completedScheduledSponsorSlotRef.current = null;
  }, [sponsorIdFilter, scheduledAppearanceKey]);

  const availableMediaForSponsor = useCallback(
    (sponsor: Sponsor, now: number) => {
      const cooldowns = mediaFaultCooldownUntilRef.current;
      return rotationMediaForSponsor(sponsor).filter((m) => (cooldowns[m.id] ?? 0) <= now);
    },
    [rotationMediaForSponsor],
  );

  const planForSponsorMediaList = useCallback(
    (sponsor: Sponsor, mediaIndex: number, media: MediaItem[]): Plan | null => {
      if (media.length === 0) return null;
      const mi = mediaIndex % media.length;
      const item = media[mi]!;
      return {
        sponsorId: sponsor.id,
        mediaId: item.id,
        item,
        mediaIndex,
        playSec: estimatePlaySec(item, sponsor),
      };
    },
    [],
  );

  const mediaFromPassIds = useCallback(
    (sponsor: Sponsor, ids: string[]): MediaItem[] => {
      if (ids.length === 0) return [];
      const byId = new Map(rotationMediaForSponsor(sponsor).map((m) => [m.id, m]));
      return ids.map((id) => byId.get(id)).filter((m): m is MediaItem => m != null);
    },
    [rotationMediaForSponsor],
  );

  const passMediaForSponsor = useCallback(
    (sponsor: Sponsor, mediaIndex: number, _now: number): MediaItem[] => {
      const st = stateRef.current;
      const existingIds = st.passMediaIds[sponsor.id] ?? [];
      const existingMedia = mediaFromPassIds(sponsor, existingIds);
      if (existingMedia.length > 0 && mediaIndex % existingMedia.length !== 0) {
        return existingMedia;
      }

      const pass = rotationMediaForSponsor(sponsor);
      st.passMediaIds[sponsor.id] = pass.map((m) => m.id);
      return pass;
    },
    [mediaFromPassIds, rotationMediaForSponsor],
  );

  const planForSponsor = useCallback(
    (sponsor: Sponsor, mediaIndex: number, now: number): Plan | null => {
      const media = passMediaForSponsor(sponsor, mediaIndex, now);
      /**
       * Een bestand in fout-cooldown (kapotte foto, video die niet decodeert) geeft zijn plek
       * aan het volgende speelbare bestand. Anders kwam hetzelfde kapotte bestand meteen terug.
       */
      const cooldowns = mediaFaultCooldownUntilRef.current;
      for (let step = 0; step < Math.max(1, media.length); step++) {
        const plan = planForSponsorMediaList(sponsor, mediaIndex + step, media);
        if (!plan) return null;
        if ((cooldowns[plan.mediaId] ?? 0) <= now) return plan;
      }
      return null;
    },
    [passMediaForSponsor, planForSponsorMediaList],
  );

  const pickNext = useCallback((): Plan | null => {
    const st = stateRef.current;
    const now = Date.now();

    const scheduledSponsorMode = sponsorIdFilter != null;
    if (sponsorIdFilter && completedScheduledSponsorSlotRef.current === sponsorIdFilter) {
      return null;
    }
    /** Altijd op resterend budget filteren — ook bij `sponsorIdFilter` (prematch-/slot-spread),
     *  anders blijft dezelfde sponsor oneindig roteren na opgebruikt prematch-/segmentbudget. */
    let eligibleAll = activeSponsors.filter((s) => {
      if ((st.spentPerSponsor[s.id] ?? 0) >= budgetFn(s)) return false;
      return availableMediaForSponsor(s, now).length > 0;
    });
    if (!scheduledSponsorMode && eligibleAll.length === 0 && cycleBudgetForever) {
      st.spentPerSponsor = {};
      eligibleAll = activeSponsors.filter((s) => {
        if ((st.spentPerSponsor[s.id] ?? 0) >= budgetFn(s)) return false;
        return availableMediaForSponsor(s, now).length > 0;
      });
    }
    if (eligibleAll.length === 0) return null;

    eligibleAll.sort((a, b) => {
      const ba = Math.max(1, budgetFn(a));
      const bb = Math.max(1, budgetFn(b));
      const ua = (st.spentPerSponsor[a.id] ?? 0) / ba;
      const ub = (st.spentPerSponsor[b.id] ?? 0) / bb;
      if (Math.abs(ua - ub) > 1e-9) return ua - ub;
      return activeSponsors.indexOf(a) - activeSponsors.indexOf(b);
    });

    const minU =
      (st.spentPerSponsor[eligibleAll[0]!.id] ?? 0) /
      Math.max(1, budgetFn(eligibleAll[0]!));
    const tied = eligibleAll.filter((s) => {
      const u = (st.spentPerSponsor[s.id] ?? 0) / Math.max(1, budgetFn(s));
      return Math.abs(u - minU) <= 1e-9;
    });
    tied.sort(
      (a, b) => activeSponsors.indexOf(a) - activeSponsors.indexOf(b),
    );

    const idx = tieBreakCursorRef.current % tied.length;
    const sponsor = tied[idx]!;

    // A late start may enter halfway through the schedule. Once playing, continue the actual
    // rotation in order, even if decoding or an interruption delayed the previous file.
    if (isSequenceParticipant(sponsor)) {
      /**
       * Een reeks begint elke beurt bij haar eerste bestand. Binnen dezelfde beurt (bv. na een
       * overgeslagen kapot bestand) gaat ze verder waar ze was.
       */
      const length = rotationMediaForSponsor(sponsor).length;
      const appearance = `${sponsor.id}::${scheduledAppearanceKey ?? "free"}`;
      let mediaIndex = readMediaCursor(sponsor.id, (scheduledMediaIndex ?? 0) * length);
      if (sequenceAppearanceRef.current !== appearance) {
        sequenceAppearanceRef.current = appearance;
        mediaIndex = sequenceStartIndex(mediaIndex, length);
      }
      return planForSponsor(sponsor, mediaIndex, now);
    }
    const mediaIndex = readMediaCursor(sponsor.id, scheduledMediaIndex ?? 0);
    return planForSponsor(sponsor, mediaIndex, now);
  }, [
    activeSponsors,
    availableMediaForSponsor,
    budgetFn,
    cycleBudgetForever,
    sponsorIdFilter,
    scheduledMediaIndex,
    scheduledAppearanceKey,
    planForSponsor,
    readMediaCursor,
    rotationMediaForSponsor,
  ]);

  const finishTelemetryClip = useCallback((actualSec: number, opts?: { discard?: boolean; reason?: string }) => {
    const clip = telemetryClipRef.current;
    if (!clip || clip.ended) return;
    clip.ended = true;
    void reportSponsorClipEnd({
      matchId: clip.matchId,
      segmentKey: clip.segmentKey,
      sponsorId: clip.sponsorId,
      mediaId: clip.mediaId,
      clipSessionId: clip.clipSessionId,
      startedAtMs: clip.startedAtMs,
      actualSec,
      discard: opts?.discard,
      reason: opts?.reason,
    });
  }, []);
  const finishTelemetryClipRef = useRef(finishTelemetryClip);
  finishTelemetryClipRef.current = finishTelemetryClip;

  const visibleClipKey = current
    ? `${current.sponsorId}-${current.mediaId}-${cycleId}-${slideTick}`
    : null;
  currentRef.current = current;

  /**
   * Houd uitsluitend werkelijk zichtbare tijd bij. De klok per clip start pas als het beeld
   * echt op het scherm staat (`markClipShown`); pauzes, overlays en een verborgen venster tellen
   * nooit als sponsortijd, en een video telt alleen de vooruitgang van zijn speelkop.
   */
  useLayoutEffect(() => {
    const now = Date.now();
    if (visibleClipKeyRef.current !== visibleClipKey) {
      const prevClock = playClockRef.current;
      previousVisibleClipRef.current = {
        key: visibleClipKeyRef.current,
        sec: prevClock ? billableVisibleSec(prevClock, now) : 0,
      };
      visibleClipKeyRef.current = visibleClipKey;
      playClockRef.current =
        visibleClipKey && current
          ? createVisiblePlayClock(current.item.type === "VIDEO" ? "VIDEO" : "IMAGE", accountingPaused)
          : null;
      return;
    }
    const clock = playClockRef.current;
    if (clock) setVisiblePlayPaused(clock, accountingPaused, now);
    // `current` hoort bij `visibleClipKey`; alleen die sleutel wisselt de klok.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [accountingPaused, visibleClipKey]);

  const visibleClipSeconds = useCallback(() => {
    const clock = playClockRef.current;
    return clock ? billableVisibleSec(clock, Date.now()) : 0;
  }, []);

  /** Bewijs dat het beeld van de huidige clip op het scherm staat. */
  const markClipShown = useCallback((positionSec?: number) => {
    const key = visibleClipKeyRef.current;
    const clock = playClockRef.current;
    if (!key || !clock || visiblePlayShown(clock)) return;
    markVisiblePlayShown(clock, Date.now(), positionSec);
    setShownClipKey(key);
  }, []);

  /** Echte speelkop van de video (niet de HUD-positie, die soms op de clipduur gezet wordt). */
  const observeClipPlayhead = useCallback((sec: number) => {
    const clock = playClockRef.current;
    if (clock) observeVisiblePlayPosition(clock, sec, Date.now());
  }, []);

  const visibleSecondsForClipKey = useCallback(
    (key: string): number | null => {
      if (visibleClipKeyRef.current === key) return visibleClipSeconds();
      if (previousVisibleClipRef.current.key === key) return previousVisibleClipRef.current.sec;
      return null;
    },
    [visibleClipSeconds],
  );

  /**
   * Bij een echte schermonderbreking wordt het reeds getoonde deel geboekt. De
   * mediacursor wordt niet verhoogd; bij hervatten remount `slideTick` exact dezelfde
   * clip op 0:00 met een nieuwe proof-of-play sessie.
   */
  useLayoutEffect(() => {
    if (!current || !visibleClipKey) {
      restartPendingClipKeyRef.current = null;
      return;
    }

    if (paused && restartCurrentOnResume) {
      if (restartPendingClipKeyRef.current === visibleClipKey) return;
      restartPendingClipKeyRef.current = visibleClipKey;
      const partialSec = capBilledSecondsForSponsorBudget(
        current.item,
        current.playSec,
        visibleClipSeconds(),
      );
      if (partialSec > 0) {
        const previous = stateRef.current.spentPerSponsor[current.sponsorId] ?? 0;
        stateRef.current.spentPerSponsor[current.sponsorId] = previous + partialSec;
      }
      finishTelemetryClip(partialSec, { reason: "screen_interrupted_restart" });
      return;
    }

    if (!paused && restartPendingClipKeyRef.current === visibleClipKey) {
      restartPendingClipKeyRef.current = null;
      playbackProgressMsRef.current = 0;
      setVideoProgressDurationMs(0);
      setSponsorSwitchHoldFrame(null);
      lastCompletedVideoFrameRef.current = null;
      setSlideTick((tick) => tick + 1);
    }
  }, [
    current,
    finishTelemetryClip,
    paused,
    restartCurrentOnResume,
    visibleClipKey,
    visibleClipSeconds,
  ]);

  const pushActiveClipProgress = useCallback(
    (
      positionMs: number,
      opts?: { browserSec?: number; force?: boolean; paused?: boolean },
    ) => {
      if (followMode || !isPlaybackOwner || !playbackTelemetry || !current) return;
      const clip = telemetryClipRef.current;
      if (!clip || clip.ended) return;
      const now = Date.now();
      if (!opts?.force && opts?.browserSec == null && now - lastProgressReportMsRef.current < 200) {
        return;
      }
      lastProgressReportMsRef.current = now;
      const pos = Math.max(0, positionMs);
      const expectedPlaySec =
        opts?.browserSec != null && current.item.type === "VIDEO"
          ? resolveVideoExpectedPlaySec(current.item, current.playSec, opts.browserSec)
          : undefined;
      void reportSponsorClipProgress({
        matchId: clip.matchId,
        segmentKey: clip.segmentKey,
        clipSessionId: clip.clipSessionId,
        playbackPositionMs: pos,
        startedAtMs: now - pos,
        paused: opts?.paused,
        visibleMs: playClockRef.current ? visiblePlayMs(playClockRef.current, now) : 0,
        ...(expectedPlaySec != null ? { expectedPlaySec } : {}),
      });
    },
    [followMode, isPlaybackOwner, playbackTelemetry, current],
  );

  /**
   * Elke seconde de zichtbare tijd melden. Het hoofdproces bewaart die periodiek (een herstart
   * verliest dan hoogstens een paar seconden) en vergelijkt ze met andere lagen die tegelijk melden.
   */
  useEffect(() => {
    if (followMode || !isPlaybackOwner || !current) return;
    if (shownClipKey !== visibleClipKeyRef.current) return;
    const isVideo = current.item.type === "VIDEO";
    const id = window.setInterval(() => {
      const clock = playClockRef.current;
      const pos = isVideo
        ? playbackProgressMsRef.current
        : clock
          ? visiblePlayMs(clock, Date.now())
          : 0;
      pushActiveClipProgress(pos, { force: true, paused: accountingPausedRef.current });
    }, 1000);
    return () => window.clearInterval(id);
  }, [shownClipKey, current, slideTick, followMode, isPlaybackOwner, pushActiveClipProgress]);

  const advanceAfterSlide = useCallback(
    (
      sponsorId: string,
      mediaIndex: number,
      seconds: number,
      _previousItemType: MediaItem["type"],
    ) => {
      if (videoFallbackTimerRef.current != null) {
        clearTimeout(videoFallbackTimerRef.current);
        videoFallbackTimerRef.current = null;
      }
      if (videoCommitTimerRef.current != null) {
        clearTimeout(videoCommitTimerRef.current);
        videoCommitTimerRef.current = null;
      }
      if (earlyEndedCommitTimerRef.current != null) {
        clearTimeout(earlyEndedCommitTimerRef.current);
        earlyEndedCommitTimerRef.current = null;
      }
      finishTelemetryClip(seconds);
      const st = stateRef.current;
      st.mediaCursor[sponsorId] = mediaIndex + 1;
      writeMediaCursor(sponsorId, mediaIndex + 1);
      tieBreakCursorRef.current++;
      const prev = st.spentPerSponsor[sponsorId] ?? 0;
      st.spentPerSponsor[sponsorId] = prev + Math.max(0, seconds);

      const now = Date.now();
      /**
       * In een ingeroosterd slot (`sponsorIdFilter`) is één vertoning **één clip**: het
       * rooster plant per clip, dus hier niet doorketenen naar de rest van de pass. De
       * cursor is hierboven al opgehoogd, dus het volgende slot van deze sponsor pakt
       * vanzelf de volgende clip (1 → 2 → 3 → 1 …).
       *
       * Buiten een slot (vrije rotatie) speelt de sponsor zijn pass wel aaneengesloten,
       * zolang er sectiebudget is; de lopende clip mag over budget uitspelen.
       */
      const scheduledSlotMode = sponsorIdFilter != null;
      const sameSponsor = sponsorsById[sponsorId];
      /**
       * Een reeks is de uitzondering: één beurt is de hele reeks. Ook in een ingeroosterd slot en
       * tijdens een pauze volgt het volgende bestand van de reeks meteen, tot ze rond is. Het rooster
       * gaf het slot de duur van de hele reeks.
       */
      const sequencePass = isSequenceParticipant(sameSponsor);
      const sameSponsorMedia =
        (!scheduledSlotMode || sequencePass) && sameSponsor
          ? passMediaForSponsor(sameSponsor, readMediaCursor(sponsorId), now)
          : [];
      const sameSponsorCursor = readMediaCursor(sponsorId);
      const sameSponsorHasMoreInPass =
        sameSponsorMedia.length > 0 && sameSponsorCursor % sameSponsorMedia.length !== 0;
      let sameSponsorNext =
        sameSponsor && sameSponsorHasMoreInPass
          ? planForSponsorMediaList(sameSponsor, sameSponsorCursor, sameSponsorMedia)
          : null;
      if (
        sameSponsorNext &&
        sameSponsor &&
        !sequencePass &&
        (st.spentPerSponsor[sponsorId] ?? 0) >= budgetFn(sameSponsor)
      ) {
        sameSponsorNext = null;
      }
      if (!sameSponsorNext && sponsorIdFilter === sponsorId) {
        completedScheduledSponsorSlotRef.current = sponsorId;
      }
      /**
       * Gepauzeerd scherm: niet zelf doorketenen. De pick-effect beslist (en kiest alleen
       * iets als er een sponsor ingeroosterd is), zie aldaar.
       *
       * Ook in een ingeroosterd slot niet doorketenen: het rooster kan al bij de volgende
       * sponsor staan terwijl deze clip nog liep. De pick-effect start die dan meteen, zonder
       * de wachttijd tussen twee video's van de vrije rotatie; het rooster heeft daar geen
       * ruimte voor.
       */
      const next =
        sequencePass && sameSponsorNext
          ? sameSponsorNext
          : pausedRef.current || scheduledSlotMode
            ? null
            : (sameSponsorNext ?? pickNext());
      setVideoProgressDurationMs(0);
      playbackProgressMsRef.current = 0;
      if (next) {
        const crossSponsorVideoSwitch =
          sponsorId !== next.sponsorId &&
          _previousItemType === "VIDEO" &&
          next.item.type === "VIDEO";
        if (crossSponsorVideoSwitch) {
          if (sponsorSwitchTimerRef.current != null) {
            clearTimeout(sponsorSwitchTimerRef.current);
            sponsorSwitchTimerRef.current = null;
          }
          const until = Date.now() + SPONSOR_CROSS_SPONSOR_VIDEO_RELEASE_MS;
          setSponsorSwitchReleaseUntilMs(until);
          setSponsorSwitchHoldFrame(lastCompletedVideoFrameRef.current);
          lastCompletedVideoFrameRef.current = null;
          setCurrent(null);
          sponsorSwitchTimerRef.current = setTimeout(() => {
            sponsorSwitchTimerRef.current = null;
            setSponsorSwitchReleaseUntilMs(0);
            /** Intussen gepauzeerd: laat de keuze aan de pick-effect. */
            if (pausedRef.current) return;
            setCurrent(next);
            setSlideTick((t) => t + 1);
          }, SPONSOR_CROSS_SPONSOR_VIDEO_RELEASE_MS);
          return;
        }
        setSponsorSwitchHoldFrame(null);
        lastCompletedVideoFrameRef.current = null;
        setCurrent(next);
        setSlideTick((t) => t + 1);
      } else {
        setSponsorSwitchHoldFrame(null);
        lastCompletedVideoFrameRef.current = null;
        setCurrent(null);
      }
    },
    [
      finishTelemetryClip,
      passMediaForSponsor,
      pickNext,
      planForSponsorMediaList,
      sponsorIdFilter,
      sponsorsById,
      budgetFn,
      readMediaCursor,
    ],
  );

  const finishClipOnce = useCallback(
    (plan: Plan, seconds: number) => {
      const key = `${plan.sponsorId}-${plan.mediaId}-${cycleId}-${slideTick}`;
      if (finishedClipKeyRef.current === key) return;
      finishedClipKeyRef.current = key;
      advanceAfterSlide(
        plan.sponsorId,
        plan.mediaIndex,
        capBilledSecondsForSponsorBudget(plan.item, plan.playSec, seconds),
        plan.item.type,
      );
    },
    [advanceAfterSlide, cycleId, slideTick],
  );

  const advanceAfterSlideRef = useRef(advanceAfterSlide);
  advanceAfterSlideRef.current = advanceAfterSlide;
  const finishClipOnceRef = useRef(finishClipOnce);
  finishClipOnceRef.current = finishClipOnce;

  function stableClipSessionId(segmentKey: string, plan: Plan) {
    const key = `${playbackTelemetry?.matchId ?? "match"}-${segmentKey}-${cycleId}-${slideTick}-${plan.sponsorId}-${plan.mediaId}`;
    if (clipSessionRef.current?.key !== key) {
      clipSessionRef.current = {
        key,
        id: `${key}-${Date.now()}-${Math.random().toString(36).slice(2, 8)}`,
      };
    }
    return clipSessionRef.current.id;
  }

  useEffect(() => {
    finishedClipKeyRef.current = null;
  }, [current?.sponsorId, current?.mediaId, cycleId, slideTick]);

  useEffect(() => {
    if (videoFaultPauseUntilMs <= Date.now()) return;
    const id = window.setTimeout(
      () => setVideoFaultPauseUntilMs(0),
      Math.max(250, videoFaultPauseUntilMs - Date.now()),
    );
    return () => window.clearTimeout(id);
  }, [videoFaultPauseUntilMs]);

  useEffect(() => {
    return () => {
      if (sponsorSwitchTimerRef.current != null) {
        clearTimeout(sponsorSwitchTimerRef.current);
        sponsorSwitchTimerRef.current = null;
      }
      if (videoCommitTimerRef.current != null) {
        clearTimeout(videoCommitTimerRef.current);
        videoCommitTimerRef.current = null;
      }
      if (earlyEndedCommitTimerRef.current != null) {
        clearTimeout(earlyEndedCommitTimerRef.current);
        earlyEndedCommitTimerRef.current = null;
      }
    };
  }, []);

  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (activeSponsors.length === 0) return;
    if (videoFaultPauseUntilMs > Date.now()) return;
    if (sponsorSwitchReleaseUntilMs > Date.now()) return;
    /**
     * Gepauzeerd zonder ingeroosterde sponsor (scorebordpauze, overlay in een gat): niets
     * kiezen. Die clip meldde zich als "bezig" in de ledger, dwong buiten het rooster de
     * sponsorfase af en speelde later in het slot van een andere sponsor. Met een
     * ingeroosterde sponsor (bv. klok stil bij de start van het slot) wel klaarzetten.
     */
    if (paused && sponsorIdFilter == null) return;

    if (!current) {
      const next = pickNext();
      if (next) {
        setCurrent(next);
        setSlideTick((t) => t + 1);
        return;
      }
      /**
       * Cooldowns staan in een ref: zonder eigen herkansing bleef het scherm leeg tot er
       * toevallig iets anders rendert (bv. één sponsorvideo die een decode-fout gaf).
       */
      const now = Date.now();
      const nextCooldownEnd = Math.min(
        ...Object.values(mediaFaultCooldownUntilRef.current).filter((until) => until > now),
      );
      if (Number.isFinite(nextCooldownEnd)) setFaultCooldownRecheckAtMs(nextCooldownEnd);
    }
  }, [activeSponsors.length, current, pickNext, cycleId, followMode, isPlaybackOwner, videoFaultPauseUntilMs, sponsorSwitchReleaseUntilMs, faultCooldownRecheckAtMs, paused, sponsorIdFilter, scheduledAppearanceKey]);

  useEffect(() => {
    if (faultCooldownRecheckAtMs <= 0) return;
    const id = window.setTimeout(
      () => setFaultCooldownRecheckAtMs(0),
      Math.max(250, faultCooldownRecheckAtMs - Date.now() + 50),
    );
    return () => window.clearTimeout(id);
  }, [faultCooldownRecheckAtMs]);

  /**
   * Afbeelding-timer: alleen herstarten bij een nieuwe clip / pauze — niet bij elke
   * callback-identity of video-metadata tick (die resette de timeout en hield stills vast).
   */
  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (paused) return;
    if (!current || current.item.type === "VIDEO") return;
    if (activeSponsors.length === 0) return;
    /** De duur van een foto loopt pas vanaf het moment dat ze echt op het scherm staat. */
    if (shownClipKey !== visibleClipKeyRef.current) return;

    const plan = current;
    /** Na een pauze alleen de resterende tijd; voorheen begon het beeld opnieuw vol. */
    const shownSec = visibleClipSeconds();
    const resumed = shownSec > 0;
    const ms = resumed
      ? Math.max(250, plan.playSec * 1000 - shownSec * 1000)
      : Math.max(1500, plan.playSec * 1000);
    const id = window.setTimeout(() => {
      advanceAfterSlideRef.current(
        plan.sponsorId,
        plan.mediaIndex,
        capBilledSecondsForSponsorBudget(plan.item, plan.playSec, visibleClipSeconds()),
        plan.item.type,
      );
    }, ms);
    return () => window.clearTimeout(id);
  }, [
    current?.sponsorId,
    current?.mediaId,
    current?.mediaIndex,
    current?.playSec,
    current?.item.type,
    slideTick,
    cycleId,
    activeSponsors.length,
    followMode,
    isPlaybackOwner,
    paused,
    shownClipKey,
  ]);

  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (paused) return;
    if (!current || current.item.type !== "VIDEO") return;
    if (activeSponsors.length === 0) return;

    const plan = current;
    const catalogSec = Math.max(0.5, plan.playSec);
    const browserSec =
      videoProgressDurationMs > 0 ? videoProgressDurationMs / 1000 : 0;
    /**
     * Sommige MP4's melden een container-duur die veel langer is dan de echte spot
     * (of dan de catalogus). Dan bleef `maybeFireEarlyEnd` wachten op currentTime
     * richting uren, en werd de fallback-timer tot 15 min gezet — voelt als vastlopen.
     */
    const durationBasisSec =
      browserSec > 0 && browserSec <= Math.max(600, catalogSec * 5 + 120)
        ? browserSec
        : catalogSec;
    const expectedMs = Math.max(5_000, durationBasisSec * 1000);
    const alreadyMs = Math.max(0, playbackProgressMsRef.current);
    const remainingMs = Math.max(1_500, expectedMs - alreadyMs);
    const fallbackMs = Math.min(
      900_000,
      Math.max(8_000, remainingMs + 20_000),
    );
    /**
     * Beide timers zijn vangnetten om door te gaan; ze boeken alleen wat de speelkop echt
     * aflegde. Een video die op 1,21 s bleef hangen, kreeg hier vroeger de volle 8 s.
     */
    videoCommitTimerRef.current = setTimeout(() => {
      videoCommitTimerRef.current = null;
      finishClipOnceRef.current(
        plan,
        capBilledSecondsForSponsorBudget(plan.item, plan.playSec, visibleClipSeconds()),
      );
    }, remainingMs);
    videoFallbackTimerRef.current = setTimeout(() => {
      videoFallbackTimerRef.current = null;
      finishClipOnceRef.current(
        plan,
        capBilledSecondsForSponsorBudget(plan.item, plan.playSec, visibleClipSeconds()),
      );
    }, fallbackMs);
    return () => {
      if (videoCommitTimerRef.current != null) {
        clearTimeout(videoCommitTimerRef.current);
        videoCommitTimerRef.current = null;
      }
      if (videoFallbackTimerRef.current != null) {
        clearTimeout(videoFallbackTimerRef.current);
        videoFallbackTimerRef.current = null;
      }
    };
  }, [
    current?.sponsorId,
    current?.mediaId,
    current?.mediaIndex,
    current?.playSec,
    current?.item.type,
    slideTick,
    cycleId,
    activeSponsors.length,
    followMode,
    isPlaybackOwner,
    paused,
    videoProgressDurationMs,
    shownClipKey,
  ]);

  const handleVideoEnded = useCallback(
    (actualSec: number, holdFrameDataUrl?: string | null) => {
      if (followMode) return;
      if (!isPlaybackOwner) return;
      if (!current || current.item.type !== "VIDEO") return;
      lastCompletedVideoFrameRef.current = holdFrameDataUrl ?? null;
      if (shownPictureRef.current?.type === "VIDEO") {
        shownPictureRef.current.src = holdFrameDataUrl ?? null;
        shownPictureRef.current.endedAtMs = Date.now();
      }
      const sec =
        Number.isFinite(actualSec) && actualSec > 0 ? actualSec : current.playSec;
      if (earlyEndedCommitTimerRef.current != null) return;
      if (
        current.playSec >= 5 &&
        sec + 0.5 < current.playSec &&
        earlyEndedCommitTimerRef.current == null
      ) {
        const holdMs = Math.min(60_000, Math.max(250, (current.playSec - sec) * 1000));
        playbackProgressMsRef.current = current.playSec * 1000;
        /**
         * Het laatste frame blijft staan tot de geplande duur om is (geen flits naar het
         * scorebord), maar een stilstaand frame is geen afgespeelde spot: geboekt wordt alleen
         * wat de video echt speelde.
         */
        const playedSec = visibleClipSeconds();
        earlyEndedCommitTimerRef.current = setTimeout(() => {
          earlyEndedCommitTimerRef.current = null;
          finishClipOnce(current, playedSec);
        }, holdMs);
        return;
      }
      if (videoFallbackTimerRef.current != null) {
        clearTimeout(videoFallbackTimerRef.current);
        videoFallbackTimerRef.current = null;
      }
      if (videoCommitTimerRef.current != null) {
        clearTimeout(videoCommitTimerRef.current);
        videoCommitTimerRef.current = null;
      }
      finishClipOnce(current, visibleClipSeconds());
    },
    [current, finishClipOnce, followMode, isPlaybackOwner, visibleClipSeconds],
  );

  /** Beperkt fault → remount-cascades (decode-watchdogs + GPU-druk). */
  const pauseSponsorVideoDecodeAfterFault = useCallback(
    (now: number, reason: string) => {
      videoFaultCooldownUntilRef.current = now + SPONSOR_VIDEO_FAULT_PAUSE_MS;
      setVideoFaultPauseUntilMs(now + SPONSOR_VIDEO_FAULT_PAUSE_MS);
      videoFaultBurstRef.current.length = 0;
      if (videoFallbackTimerRef.current != null) {
        clearTimeout(videoFallbackTimerRef.current);
        videoFallbackTimerRef.current = null;
      }
      if (videoCommitTimerRef.current != null) {
        clearTimeout(videoCommitTimerRef.current);
        videoCommitTimerRef.current = null;
      }
      if (sponsorSwitchTimerRef.current != null) {
        clearTimeout(sponsorSwitchTimerRef.current);
        sponsorSwitchTimerRef.current = null;
      }
      /**
       * Wat er vóór de fout zichtbaar speelde, is echte schermtijd: boeken in plaats van
       * weggooien. Niets zichtbaar gespeeld (decoder start niet) = niets boeken.
       */
      const playedSec = visibleClipSeconds();
      const faulted = currentRef.current;
      if (faulted && playedSec > 0) {
        const st = stateRef.current;
        st.spentPerSponsor[faulted.sponsorId] =
          (st.spentPerSponsor[faulted.sponsorId] ?? 0) +
          capBilledSecondsForSponsorBudget(faulted.item, faulted.playSec, playedSec);
      }
      finishTelemetryClip(playedSec, playedSec > 0 ? { reason } : { discard: true, reason });
      setCurrent(null);
      setVideoProgressDurationMs(0);
      setSponsorSwitchReleaseUntilMs(0);
      setSponsorSwitchHoldFrame(null);
      lastCompletedVideoFrameRef.current = null;
      playbackProgressMsRef.current = 0;
      console.warn(
        `[sponsor] video-fout (${reason}) — ${SPONSOR_VIDEO_FAULT_PAUSE_MS / 1000}s pauze voor sponsorvideo-decode`,
      );
    },
    [finishTelemetryClip, visibleClipSeconds],
  );

  const onBudgetVideoPlaybackFault = useCallback((reason = "unknown") => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (!current || current.item.type !== "VIDEO") return;
    const now = Date.now();
    mediaFaultCooldownUntilRef.current[current.mediaId] =
      now + SPONSOR_MEDIA_FAULT_COOLDOWN_MS;
    if (
      reason === "media_error" ||
      reason === "watchdog_no_metadata" ||
      reason === "watchdog_stuck_t0" ||
      reason === "watchdog_dropped_frames" ||
      reason === "ended_never_started"
    ) {
      pauseSponsorVideoDecodeAfterFault(now, reason);
      return;
    }
    if (now < videoFaultCooldownUntilRef.current) return;
    if (now - lastVideoFaultAdvanceAtRef.current < 1100) return;
    const burst = videoFaultBurstRef.current;
    burst.push(now);
    const cutoff = now - 60_000;
    while (burst.length > 0 && burst[0]! < cutoff) burst.shift();
    if (burst.length > 3) {
      pauseSponsorVideoDecodeAfterFault(now, reason);
      return;
    }
    lastVideoFaultAdvanceAtRef.current = now;
    if (videoFallbackTimerRef.current != null) {
      clearTimeout(videoFallbackTimerRef.current);
      videoFallbackTimerRef.current = null;
    }
    finishClipOnce(
      current,
      capBilledSecondsForSponsorBudget(current.item, current.playSec, visibleClipSeconds()),
    );
  }, [current, finishClipOnce, followMode, isPlaybackOwner, pauseSponsorVideoDecodeAfterFault, visibleClipSeconds]);

  /**
   * Foto die niet laadt of niet decodeert: er stond niets van de sponsor op het scherm. Niets
   * boeken, het bestand even overslaan en meteen het volgende speelbare bestand starten. De
   * gemiste tijd blijft open in het budget van de sponsor.
   */
  const skipUnplayableImage = useCallback(
    (reason: string) => {
      if (followMode) return;
      if (!isPlaybackOwner) return;
      const plan = currentRef.current;
      if (!plan || plan.item.type === "VIDEO") return;
      const now = Date.now();
      mediaFaultCooldownUntilRef.current[plan.mediaId] = now + SPONSOR_MEDIA_FAULT_COOLDOWN_MS;
      const shownSec = visibleClipSeconds();
      if (shownSec > 0) {
        const st = stateRef.current;
        st.spentPerSponsor[plan.sponsorId] = (st.spentPerSponsor[plan.sponsorId] ?? 0) + shownSec;
      }
      finishTelemetryClip(shownSec, shownSec > 0 ? { reason } : { discard: true, reason });
      const st = stateRef.current;
      st.mediaCursor[plan.sponsorId] = plan.mediaIndex + 1;
      writeMediaCursor(plan.sponsorId, plan.mediaIndex + 1);
      console.warn(`[sponsor] foto niet speelbaar (${reason}) — overgeslagen:`, plan.item.title);
      const next = pausedRef.current ? null : pickNext();
      setCurrent(next);
      if (next) setSlideTick((t) => t + 1);
    },
    [finishTelemetryClip, followMode, isPlaybackOwner, pickNext, visibleClipSeconds, writeMediaCursor],
  );

  /** Vangnet: een foto die nooit laadt en nooit een fout meldt, mag het slot niet vasthouden. */
  useEffect(() => {
    if (followMode || !isPlaybackOwner) return;
    if (!current || current.item.type === "VIDEO") return;
    if (accountingPaused) return;
    const key = visibleClipKeyRef.current;
    if (shownClipKey === key) return;
    const id = window.setTimeout(() => {
      if (visibleClipKeyRef.current !== key) return;
      const clock = playClockRef.current;
      if (clock && visiblePlayShown(clock)) return;
      skipUnplayableImage("image_show_timeout");
    }, SPONSOR_IMAGE_SHOW_TIMEOUT_MS);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [current?.mediaId, current?.item.type, slideTick, cycleId, shownClipKey, accountingPaused, followMode, isPlaybackOwner]);

  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (!window.electronAPI?.reportDisplayPlaybackContext) return;
    if (!current) {
      reportDisplayPlaybackToMain({
        source: "sponsor-budget",
        section,
        atMs: Date.now(),
      });
      return;
    }
    reportDisplayPlaybackToMain({
      source: "sponsor-budget",
      matchId: playbackTelemetry?.matchId ?? null,
      sponsorId: current.sponsorId,
      mediaId: current.mediaId,
      mediaTitle: current.item.title,
      mediaPath: current.item.path,
      mediaType: current.item.type,
      section,
      followMode: false,
      paused,
      atMs: Date.now(),
    });
  }, [
    current,
    section,
    followMode,
    isPlaybackOwner,
    paused,
    playbackTelemetry?.matchId,
    playbackTelemetry?.matchStatus,
  ]);

  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (!playbackTelemetry || !current) return;
    const segmentKey = sponsorTelemetrySegmentKey(
      playbackTelemetry.matchId,
      playbackTelemetry.matchStatus,
      section,
    );
    if (!segmentKey) return;
    const clipVisibleKey = `${current.sponsorId}-${current.mediaId}-${cycleId}-${slideTick}`;
    /** Pas melden als het beeld echt op het scherm staat: kiezen of laden is geen vertoning. */
    if (shownClipKey !== clipVisibleKey) return;

    const telemetryKey = `${segmentKey}-${cycleId}-${slideTick}-${current.sponsorId}-${current.mediaId}`;
    const existing = telemetryClipRef.current;
    if (existing && existing.key === telemetryKey && !existing.ended) {
      return;
    }
    const startedAtMs = Date.now();
    const clipSessionId = stableClipSessionId(segmentKey, current);
    const itemType = current.item.type;
    telemetryClipRef.current = {
      key: telemetryKey,
      matchId: playbackTelemetry.matchId,
      segmentKey,
      sponsorId: current.sponsorId,
      mediaId: current.mediaId,
      clipSessionId,
      startedAtMs,
      itemType,
      ended: false,
    };
    lastPausedTelemetryRef.current = pausedRef.current;

    void reportSponsorClipStart({
      matchId: playbackTelemetry.matchId,
      segmentKey,
      sponsorId: current.sponsorId,
      mediaId: current.mediaId,
      expectedPlaySec: current.playSec,
      clipSessionId,
      startedAtMs,
      playbackPositionMs: Math.max(0, playbackProgressMsRef.current),
      paused: pausedRef.current || offScreenRef.current,
      source: "rotation",
      visibleMs: 0,
    });

    return () => {
      const clip = telemetryClipRef.current;
      if (!clip || clip.key !== telemetryKey || clip.ended) return;
      /**
       * Alleen werkelijk getoonde tijd boeken. Muurklok sinds de start telde ook stilstaande
       * klok en overlays mee (beeld 2s zichtbaar + 6s pauze ⇒ 8s geboekt), en een clip die
       * tijdens een onderbreking startte kreeg de hele onderbreking als schermtijd.
       */
      finishTelemetryClipRef.current(visibleSecondsForClipKey(clipVisibleKey) ?? 0);
    };
    // itemType hoort bij de clip-sleutel.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [
    current?.sponsorId,
    current?.mediaId,
    slideTick,
    section,
    playbackTelemetry?.matchId,
    playbackTelemetry?.matchStatus,
    followMode,
    isPlaybackOwner,
    cycleId,
    shownClipKey,
  ]);

  useEffect(() => {
    if (followMode) return;
    if (!isPlaybackOwner) return;
    if (!playbackTelemetry || !current) return;
    const clip = telemetryClipRef.current;
    if (!clip || clip.ended) return;
    if (lastPausedTelemetryRef.current === accountingPaused) return;
    const activeTelemetryClip = telemetryClipRef.current;
    if (!activeTelemetryClip || activeTelemetryClip.ended) return;
    const segmentKey = sponsorTelemetrySegmentKey(
      playbackTelemetry.matchId,
      playbackTelemetry.matchStatus,
      section,
    );
    if (!segmentKey) return;
    const positionMs = Math.max(0, playbackProgressMsRef.current);
    lastPausedTelemetryRef.current = accountingPaused;
    void reportSponsorClipStart({
      matchId: playbackTelemetry.matchId,
      segmentKey,
      sponsorId: current.sponsorId,
      mediaId: current.mediaId,
      expectedPlaySec: current.playSec,
      clipSessionId: activeTelemetryClip.clipSessionId,
      startedAtMs: Date.now() - positionMs,
      playbackPositionMs: positionMs,
      paused: accountingPaused,
      visibleMs: playClockRef.current ? visiblePlayMs(playClockRef.current, Date.now()) : 0,
    });
  }, [accountingPaused, current, slideTick, section, playbackTelemetry, followMode, isPlaybackOwner, pushActiveClipProgress]);

  useEffect(() => {
    if (!followMode) return;
    if (!followClip) {
      followClipSessionRef.current = null;
      setCurrent(null);
      setVideoProgressDurationMs(0);
      return;
    }
    const sponsor = sponsorsById[followClip.sponsorId];
    if (!sponsor) {
      setCurrent(null);
      return;
    }
    const active = (sponsor.media ?? []).filter((m) => m.active);
    const spreadList = buildSponsorRotationMediaList(
      filterMediaForSponsorSpreadSection(active, section, matchStatus),
      sponsor.sponsorPlaybackOrderJson,
      sponsor.sponsorPlaybackRepeatsJson,
    );
    let mediaIndex = spreadList.findIndex((m) => m.id === followClip.mediaId);
    let item: MediaItem | null = mediaIndex >= 0 ? spreadList[mediaIndex]! : null;
    if (!item) {
      const phaseOk = active.filter((m) => mediaAllowedForSponsorPhase(m, section, matchStatus));
      const fallback = phaseOk.find((m) => m.id === followClip.mediaId) ?? null;
      if (fallback) {
        item = fallback;
        const j = spreadList.findIndex((m) => m.id === fallback.id);
        mediaIndex = j >= 0 ? j : 0;
      }
    }
    if (!item) {
      setCurrent(null);
      return;
    }
    const nextFollowSession =
      followClip.clipSessionId ??
      `${followClip.sponsorId}-${followClip.mediaId}-${followClip.startedAtMs}`;
    const followSessionChanged = followClipSessionRef.current !== nextFollowSession;
    followClipSessionRef.current = nextFollowSession;
    setCurrent((prev) => {
      if (
        prev &&
        prev.sponsorId === sponsor.id &&
        prev.mediaId === item.id &&
        !followSessionChanged
      ) {
        return prev;
      }
      setSlideTick((t) => t + 1);
      return {
        sponsorId: sponsor.id,
        mediaId: item.id,
        item,
        mediaIndex: Math.max(0, mediaIndex),
        playSec: Math.max(0.5, followClip.expectedPlaySec || estimatePlaySec(item, sponsor)),
      };
    });
  }, [followMode, followClip, sponsorsById, section, matchStatus]);

  useEffect(() => {
    if (current) playedClipRef.current = true;
  }, [current]);

  /**
   * Compat-omzetting wisselt `item.path` terwijl dezelfde clip nog op het scherm staat.
   * Zonder deze sync blijft de decoder het oude Mainconcept-bestand herhalen.
   */
  useEffect(() => {
    setCurrent((prev) => {
      if (!prev) return prev;
      const sponsor = sponsors.find((s) => s.id === prev.sponsorId);
      if (!sponsor) return prev;
      const nextItem =
        rotationMediaForSponsor(sponsor).find((m) => m.id === prev.mediaId) ??
        (sponsor.media ?? []).find((m) => m.id === prev.mediaId);
      if (!nextItem || nextItem.path === prev.item.path) return prev;
      return { ...prev, item: nextItem };
    });
  }, [sponsors, rotationMediaForSponsor]);

  const [nowMs, setNowMs] = useState(() => Date.now());
  useEffect(() => {
    if (!followMode || !current) return;
    const id = window.setInterval(() => setNowMs(Date.now()), 250);
    return () => clearInterval(id);
  }, [followMode, current?.sponsorId, current?.mediaId]);

  /** Geen HTML-video-duration hier: die springt soms (korte metadata → echte lengte) en reset de preview-balk. */
  const slideMs =
    current != null ? Math.max(1500, current.playSec * 1000) : 0;
  const followElapsedMs =
    followMode && followClip
      ? sponsorTelemetryActiveClipElapsedSec(
          { ...followClip, clipSessionId: "follow" },
          nowMs,
        ) * 1000
      : 0;
  const followElapsed01 =
    followMode && current && slideMs > 0 ? Math.min(1, followElapsedMs / slideMs) : null;
  const followClipExpired =
    followMode && current && slideMs > 0 && followElapsedMs >= slideMs + 750;
  /**
   * Overgang tussen twee clips: het laatste beeld blijft staan tot de volgende clip echt op het
   * scherm staat (of hooguit `MEDIA_HANDOVER_HOLD_MS`). Met `chrome="clear"` (de rust) ligt het
   * scorebord vlak onder deze laag: elk moment zonder beeld was een scorebordflits.
   * Layout-effect: het beeld staat er al vóór de eerste lege frame getekend wordt.
   */
  const currentClipKey = current
    ? `${current.sponsorId}-${current.mediaId}-${current.item.path}-${cycleId}-${slideTick}`
    : null;
  const handoverHoldAllowed = !followMode && (sponsorIdFilter != null || scheduledAppearanceKey === undefined);
  useLayoutEffect(() => {
    const prev = shownPictureRef.current;
    /**
     * Wisselde het rooster al naar de volgende clip voor de video zijn `ended` gaf, dan is er
     * nog geen laatste frame. Het video-element bestaat nog (net uit de pagina gehaald): neem
     * het frame er nu uit.
     */
    if (prev && prev.key !== currentClipKey && prev.type === "VIDEO" && !prev.src && shownVideoElRef.current) {
      prev.src = captureVideoHoldFrame(shownVideoElRef.current);
      prev.endedAtMs = Date.now();
    }
    if (prev && prev.key !== currentClipKey) shownVideoElRef.current = null;
    const src = mediaHandoverHoldSrc(prev, currentClipKey, Date.now(), handoverHoldAllowed);
    if (shownPictureRef.current && shownPictureRef.current.key !== currentClipKey) shownPictureRef.current = null;
    if (src) setHandoverHold(src);
  }, [currentClipKey, handoverHoldAllowed]);
  useEffect(() => {
    if (!handoverHoldAllowed) setHandoverHold(null);
  }, [handoverHoldAllowed]);
  useEffect(() => {
    if (!handoverHold) return;
    const id = window.setTimeout(() => setHandoverHold(null), MEDIA_HANDOVER_HOLD_MS);
    return () => window.clearTimeout(id);
  }, [handoverHold]);
  const onClipShown = useCallback(
    (positionSec?: number) => {
      if (current && currentClipKey) {
        shownPictureRef.current = {
          key: currentClipKey,
          type: current.item.type === "VIDEO" ? "VIDEO" : "IMAGE",
          src: current.item.type === "VIDEO" ? null : mediaUrl(current.item.path),
          endedAtMs: null,
        };
        shownVideoElRef.current =
          current.item.type === "VIDEO" ? (clipLayerRef.current?.querySelector("video") ?? null) : null;
      }
      setHandoverHold(null);
      markClipShown(positionSec);
    },
    [current, currentClipKey, markClipShown],
  );

  const slideElapsed = useTimedSlideProgress(
    showPreviewProgress && current && !followMode ? slideMs : 0,
    current ? `${current.sponsorId}-${current.mediaId}-${slideTick}` : "none",
    paused,
  );

  if (activeSponsors.length === 0) {
    if (fallback != null) {
      return (
        <div className={`absolute inset-0 overflow-hidden ${chrome === "clear" ? "" : "bg-black"}`}>
          {fallback}
        </div>
      );
    }
    return chrome === "clear" ? null : <div className="absolute inset-0 bg-black" aria-hidden />;
  }

  if (!followMode && !isPlaybackOwner) {
    if (fallback != null) {
      return (
        <div className={`absolute inset-0 overflow-hidden ${chrome === "clear" ? "" : "bg-black"}`}>
          {fallback}
        </div>
      );
    }
    return chrome === "clear" ? null : <div className="absolute inset-0 bg-black" />;
  }

  const videoFaultPaused =
    !followMode &&
    (videoFaultPauseUntilMs > Date.now() || faultCooldownRecheckAtMs > Date.now());
  const sponsorSwitchReleasing =
    !followMode && sponsorSwitchReleaseUntilMs > Date.now();
  /**
   * Bij video → video geven we Chromium bewust even tijd om de oude decoder vrij te
   * maken. De normale fallback is hier het scorebord, maar dat veroorzaakt een felle
   * scorebordflits tussen twee spots. Houd daarom het laatste videoframe vast (met
   * zwart als veilige fallback) totdat de volgende video werkelijk speelt.
   */
  const mediaHandoffInProgress = sponsorSwitchReleasing && !current;
  const showBudgetFallback = followMode
    ? fallback != null &&
        (followClipExpired || (!followClip && !current && playedClipRef.current))
    : !mediaHandoffInProgress &&
      fallback != null &&
        (((videoFaultPaused || sponsorSwitchReleasing) && !current) ||
          (!cycleBudgetForever && !current && playedClipRef.current));

  return (
    <div ref={clipLayerRef} className={`absolute inset-0 overflow-hidden ${chrome === "clear" ? "" : "bg-black"}`}>
      {mediaHandoffInProgress ? (
        sponsorSwitchHoldFrame ? (
          <img
            src={sponsorSwitchHoldFrame}
            alt=""
            className="absolute inset-0 size-full bg-black"
            style={{ objectFit: mediaObjectFit, objectPosition: "center" }}
            aria-hidden
          />
        ) : chrome === "clear" ? null : (
          <div className="absolute inset-0 bg-black" aria-hidden />
        )
      ) : showBudgetFallback ? (
        <div className="absolute inset-0 size-full">{fallback}</div>
      ) : current && !followClipExpired ? (
        <div
          key={`${current.sponsorId}-${current.mediaId}-${current.item.path}-${cycleId}-${slideTick}`}
          className="absolute inset-0 size-full min-h-0 min-w-0"
        >
          <MediaRenderer
            item={current.item}
            objectFit={mediaObjectFit}
            renderVideo={renderVideo}
            paused={paused || (followMode && !followClip)}
            committedPlaySec={current.item.type === "VIDEO" ? current.playSec : undefined}
            syncPlaybackMs={
              followMode && followClip ? Math.max(0, followElapsedMs) : undefined
            }
            onVideoEnded={handleVideoEnded}
            onShown={followMode ? undefined : onClipShown}
            onImageError={followMode ? undefined : () => skipUnplayableImage("image_error")}
            onVideoPlayheadSec={followMode ? undefined : observeClipPlayhead}
            onVideoPlaying={() => setSponsorSwitchHoldFrame(null)}
            onVideoPlaybackFault={followMode ? undefined : onBudgetVideoPlaybackFault}
            onVideoDurationMs={(ms) => {
              if (ms > 0) {
                setVideoProgressDurationMs(ms);
                pushActiveClipProgress(playbackProgressMsRef.current, {
                  browserSec: ms / 1000,
                  force: true,
                });
              }
            }}
            onVideoProgressMs={(ms) => {
              const next = Math.max(0, ms);
              playbackProgressMsRef.current = next;
              pushActiveClipProgress(next, {
                paused,
                browserSec:
                  videoProgressDurationMs > 0 ? videoProgressDurationMs / 1000 : undefined,
              });
            }}
          />
        </div>
      ) : chrome === "clear" ? null : (
        <div className="absolute inset-0 bg-black" />
      )}
      {sponsorSwitchHoldFrame && current && current.item.type === "VIDEO" && (
        <img
          src={sponsorSwitchHoldFrame}
          alt=""
          className="pointer-events-none absolute inset-0 z-10 size-full bg-black"
          style={{ objectFit: mediaObjectFit, objectPosition: "center" }}
          aria-hidden
        />
      )}
      {handoverHold && (
        <img
          src={handoverHold}
          alt=""
          className="pointer-events-none absolute inset-0 z-20 size-full"
          style={
            mediaObjectFit === "contain"
              ? { objectFit: "contain", objectPosition: "center", background: "#000" }
              : DISPLAY_COVER_MEDIA_STYLE
          }
          aria-hidden
        />
      )}
      {showPreviewProgress && current && !followClipExpired && slideMs > 0 && (
        <PreviewSlideProgressBar
          elapsed01={followElapsed01 ?? slideElapsed}
          totalMs={slideMs}
        />
      )}
    </div>
  );
}

function budgetFor(s: Sponsor, section: SponsorSection, matchStatus?: string): number {
  if (section === "prematch") return s.prematchSeconds;
  if (section === "halftime") return s.halftimeSeconds;
  if (section === "postmatch") return s.postmatchSeconds ?? 0;
  return matchPlayBudgetSeconds(s, matchStatus);
}

/**
 * Lichtgewicht stilstaand eindframe voor een naadloze video-overgang. De afbeelding
 * blijft alleen tijdens de decoder-release in geheugen en wordt bij `playing` gewist.
 */
function captureVideoHoldFrame(video: HTMLVideoElement): string | null {
  try {
    const sourceWidth = video.videoWidth;
    const sourceHeight = video.videoHeight;
    if (sourceWidth <= 0 || sourceHeight <= 0 || video.readyState < 2) return null;
    const width = Math.min(960, sourceWidth);
    const height = Math.max(1, Math.round((sourceHeight / sourceWidth) * width));
    const canvas = document.createElement("canvas");
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext("2d", { alpha: false });
    if (!context) return null;
    context.drawImage(video, 0, 0, width, height);
    return canvas.toDataURL("image/jpeg", 0.82);
  } catch {
    return null;
  }
}

function MediaRenderer({
  item,
  objectFit,
  renderVideo,
  paused,
  syncPlaybackMs,
  committedPlaySec,
  onVideoEnded,
  onVideoPlaying,
  onVideoPlaybackFault,
  onVideoDurationMs,
  onVideoProgressMs,
  onShown,
  onImageError,
  onVideoPlayheadSec,
}: {
  item: MediaItem;
  objectFit: "cover" | "contain";
  renderVideo: boolean;
  paused: boolean;
  /** Voor embedded preview: houd de video exact op dezelfde positie als main. */
  syncPlaybackMs?: number;
  /** Geplande spotduur (s) — bij afwijkende browser-metadata toch volledige clip afwachten. */
  committedPlaySec?: number;
  onVideoEnded: (actualSec: number, holdFrameDataUrl?: string | null) => void;
  /** Nieuwe video speelt echt: het vastgehouden frame van de vorige mag verdwijnen. */
  onVideoPlaying?: () => void;
  /** Decode-/netwerkfout: clip kan geen `ended` geven; ga door zonder volledige buffertime-out. */
  onVideoPlaybackFault?: (reason?: string) => void;
  onVideoDurationMs?: (ms: number) => void;
  onVideoProgressMs?: (ms: number) => void;
  /**
   * Het beeld staat echt op het scherm: foto geladen en gedecodeerd, of het eerste videoframe
   * getekend (met de speelkop van dat frame). Pas vanaf hier telt proof-of-play.
   */
  onShown?: (positionSec?: number) => void;
  /** Foto kon niet geladen of gedecodeerd worden. */
  onImageError?: () => void;
  /** Echte speelkop van de video, voor proof-of-play (nooit de opgerekte HUD-positie). */
  onVideoPlayheadSec?: (sec: number) => void;
}) {
  const src = mediaUrl(item.path);
  const onShownRef = useRef(onShown);
  onShownRef.current = onShown;
  const onVideoPlayheadSecRef = useRef(onVideoPlayheadSec);
  onVideoPlayheadSecRef.current = onVideoPlayheadSec;
  /** Eerste frame op het canvas, en `playing` (de laag wordt pas dan zichtbaar). */
  const [videoFrameAt, setVideoFrameAt] = useState<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const [videoPainted, setVideoPainted] = useState(false);
  const endedRef = useRef(false);
  const falseEndedRetriesRef = useRef(0);
  const lastFollowSeekAtRef = useRef(0);
  const earlyEndHoldTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  /** Eerste `playing`-event na mount van dit item (alleen hoofd-display). */
  const firstPlayingAtRef = useRef<number | null>(null);
  const pausedAtMsRef = useRef(0);
  const stuckRetryUsedRef = useRef(false);
  const resumeGraceUntilRef = useRef(0);
  const pausedPropRef = useRef(paused);
  pausedPropRef.current = paused;

  const logMediaDiag = useCallback(
    (event: string, v?: HTMLVideoElement | null, extra?: Partial<DisplayMediaDiagnosticPayload>) => {
      if (syncPlaybackMs != null) return;
      const throttleMs =
        event === "error" || event.startsWith("watchdog_")
          ? 0
          : event === "loaded_metadata"
            ? 5000
            : event === "stalled" || event === "waiting" || event === "suspend"
              ? 15000
              : 0;
      const el = v ?? videoRef.current;
      reportDisplayMediaDiagnostic(
        {
          source: "sponsor-budget",
          event,
          mediaId: item.id,
          mediaTitle: item.title,
          mediaPath: item.path,
          ...videoElementDiagnosticFields(el),
          ...extra,
          atMs: Date.now(),
        },
        throttleMs,
      );
    },
    [syncPlaybackMs, item.id, item.title, item.path],
  );

  useEffect(() => {
    if (item.type !== "VIDEO") return;
    return () => {
      if (earlyEndHoldTimerRef.current != null) {
        clearTimeout(earlyEndHoldTimerRef.current);
        earlyEndHoldTimerRef.current = null;
      }
    };
  }, [item.id, item.path, item.type]);

  useEffect(() => {
    if (earlyEndHoldTimerRef.current != null) {
      clearTimeout(earlyEndHoldTimerRef.current);
      earlyEndHoldTimerRef.current = null;
    }
    endedRef.current = false;
    falseEndedRetriesRef.current = 0;
    firstPlayingAtRef.current = null;
    setVideoPainted(false);
    setVideoFrameAt(null);
    pausedAtMsRef.current = 0;
    stuckRetryUsedRef.current = false;
    resumeGraceUntilRef.current = 0;
  }, [item.id, item.path]);

  /** Video zichtbaar = eerste frame getekend én de laag staat aan (na `playing`). */
  useEffect(() => {
    if (item.type !== "VIDEO") return;
    if (syncPlaybackMs != null) return;
    if (!videoPainted || videoFrameAt == null) return;
    onShownRef.current?.(videoFrameAt);
  }, [item.type, syncPlaybackMs, videoPainted, videoFrameAt]);

  /**
   * Mainconcept/hangende clips geven wél metadata maar nooit `playing` (t blijft 0,
   * element vaak `paused`). De t≈0-watchdog wacht op `playing` en laat het scherm
   * dan voor altijd op het eerste frame staan.
   */
  useEffect(() => {
    if (item.type !== "VIDEO") return;
    if (syncPlaybackMs != null) return;
    if (!onVideoPlaybackFault) return;
    if (paused) return;
    const watchdog = window.setTimeout(() => {
      if (endedRef.current) return;
      if (pausedPropRef.current) return;
      const v = videoRef.current;
      if (!v || v.currentTime >= 0.04) return;
      endedRef.current = true;
      logMediaDiag("watchdog_never_playing", v);
      console.warn("[sponsor] video start niet — clip overgeslagen:", item.title);
      onVideoPlaybackFault("watchdog_stuck_t0");
    }, 8000);
    return () => window.clearTimeout(watchdog);
  }, [item.id, item.path, item.type, item.title, paused, syncPlaybackMs, onVideoPlaybackFault, logMediaDiag]);

  // Decode-watchdog: als een video niet binnen 4s metadata aanlevert,
  // beschouwen we hem als hangend en triggeren we onVideoPlaybackFault zodat
  // de rotatie naar de volgende clip kan. Voorkomt dat het scherm vastloopt
  // op een corrupte of trage clip tijdens een live wedstrijd.
  useEffect(() => {
    if (item.type !== "VIDEO") return;
    if (syncPlaybackMs != null) return; // preview volgt main, niet zelf timer-bewaking
    const v = videoRef.current;
    if (!v) return;
    const watchdog = window.setTimeout(() => {
      if (endedRef.current) return;
      if (pausedPropRef.current) return;
      if (Date.now() < resumeGraceUntilRef.current) return;
      if (Number.isFinite(v.duration) && v.duration > 0) return;
      if (!onVideoPlaybackFault) return;
      endedRef.current = true;
      logMediaDiag("watchdog_no_metadata_4s", v);
      console.warn("[sponsor] video decode-watchdog gevuurd voor", item.title);
      onVideoPlaybackFault("watchdog_no_metadata");
    }, 4000);
    return () => window.clearTimeout(watchdog);
  }, [item.id, item.path, item.type, syncPlaybackMs, onVideoPlaybackFault, item.title, logMediaDiag]);

  /**
   * Sommige clips/drivers geven een zwarte videolaag (score/UI wel zichtbaar) terwijl
   * decode zwaar blijft proberen. Vang vroeg af: vast op t≈0, of extreem veel drops.
   */
  useEffect(() => {
    if (item.type !== "VIDEO") return;
    if (syncPlaybackMs != null) return;
    if (!onVideoPlaybackFault) return;
    let frameBaseline: FrameQualityReading | null = null;
    const id = window.setInterval(() => {
      if (endedRef.current || paused) return;
      if (Date.now() < resumeGraceUntilRef.current) return;
      const v = videoRef.current;
      if (!v || v.paused) return;
      const t0 = firstPlayingAtRef.current;
      if (t0 == null) return;
      const sincePlay = Date.now() - t0;
      if (sincePlay > 8500 && v.currentTime < 0.04) {
        if (!stuckRetryUsedRef.current) {
          stuckRetryUsedRef.current = true;
          firstPlayingAtRef.current = Date.now();
          logMediaDiag("watchdog_stuck_t0_retry", v);
          try {
            v.currentTime = 0;
          } catch {
            /* ignore */
          }
          void v.play().catch(() => {});
          return;
        }
        endedRef.current = true;
        logMediaDiag("watchdog_stuck_t0", v);
        console.warn("[sponsor] video blijft hangen op t≈0 — clip overgeslagen:", item.title);
        onVideoPlaybackFault("watchdog_stuck_t0");
        return;
      }
      if (sincePlay < 5500 || v.currentTime < 1.75) return;
      const q = typeof v.getVideoPlaybackQuality === "function" ? v.getVideoPlaybackQuality() : null;
      if (!q) return;
      // totalVideoFrames bevat de gedropte frames al; meet per venster (verschil tussen metingen).
      const check = evaluateDroppedFrames(frameBaseline, {
        totalVideoFrames: q.totalVideoFrames,
        droppedVideoFrames: q.droppedVideoFrames,
      });
      frameBaseline = check.baseline;
      if (!check.fault) return;
      const total = check.windowFrames;
      const dropped = check.windowDropped;
      endedRef.current = true;
      logMediaDiag("watchdog_dropped_frames", v, {
        droppedFrames: dropped,
        totalVideoFrames: total,
      });
      console.warn(
        "[sponsor] video extreem veel gedropte frames — clip overgeslagen:",
        item.title,
        { total, dropped, currentTime: v.currentTime },
      );
      onVideoPlaybackFault("watchdog_dropped_frames");
    }, 900);
    return () => window.clearInterval(id);
  }, [item.id, item.path, item.type, item.title, paused, syncPlaybackMs, onVideoPlaybackFault, logMediaDiag]);

  useEffect(() => {
    if (item.type !== "VIDEO" || syncPlaybackMs == null) return;
    const v = videoRef.current;
    if (!v) return;
    const applySync = () => {
      const dur = Number.isFinite(v.duration) && v.duration > 0 ? v.duration : null;
      const syncPlaybackSec = syncPlaybackMs / 1000;
      const target = dur != null ? Math.min(Math.max(0, syncPlaybackSec), Math.max(0, dur - 0.05)) : syncPlaybackSec;
      const now = Date.now();
      const drift = Math.abs(v.currentTime - target);
      if (dur != null && syncPlaybackSec >= dur - 0.1) {
        if (drift > 0.25) {
          try {
            v.currentTime = target;
          } catch {
            /* ignore media seek race */
          }
        }
        v.pause();
        return;
      }
      if (drift > 2.5 && now - lastFollowSeekAtRef.current > 2500) {
        lastFollowSeekAtRef.current = now;
        try {
          v.currentTime = target;
        } catch {
          /* ignore media seek race */
        }
      }
      if (v.paused) void v.play().catch(() => {});
    };
    applySync();
    const id = window.setTimeout(applySync, 50);
    return () => clearTimeout(id);
  }, [item.id, item.path, item.type, syncPlaybackMs]);

  useEffect(() => {
    if (item.type !== "VIDEO" || !(item.playAudio ?? false)) return;
    const v = videoRef.current;
    if (!v) return;
    const id = window.setTimeout(() => void v.play().catch(() => {}), 0);
    return () => clearTimeout(id);
  }, [item.id, item.path, item.playAudio, item.type]);

  useEffect(() => {
    if (item.type !== "VIDEO") return;
    const v = videoRef.current;
    if (!v) return;
    if (paused) {
      pausedAtMsRef.current = Math.max(pausedAtMsRef.current, v.currentTime * 1000);
      onVideoProgressMs?.(v.currentTime * 1000);
      v.pause();
      return;
    }
    const restoreSec = pausedAtMsRef.current / 1000;
    if (restoreSec > 0.4 && (v.currentTime < restoreSec - 0.35 || v.currentTime < 0.05)) {
      try {
        v.currentTime = restoreSec;
      } catch {
        /* ignore media seek race */
      }
    }
    resumeGraceUntilRef.current = Date.now() + 12_000;
    void v.play().catch(() => {});
  }, [item.id, item.path, item.type, onVideoProgressMs, paused]);

  /**
   * Facturatie voor rotatie-budget moet gelijk lopen met telemetry (`currentTime`).
   * `video.duration` kan een langere container zijn dan de werkelijk afgespeelde spot;
   * `Math.max(ct, browserDur)` joeg `spentPerSponsor` dan omhoog terwijl de ledger
   * nog resterend budget toonde.
   */
  const resolveBilledVideoSec = (video: HTMLVideoElement): number => {
    const browserDur =
      Number.isFinite(video.duration) && video.duration > 0 ? video.duration : 0;
    const ct = Math.max(0, video.currentTime || 0);
    let sec = Math.max(0.1, ct);
    if (browserDur > 0 && ct >= browserDur - 2.5) {
      sec = Math.max(sec, browserDur);
    }
    return sec;
  };

  const fireEndedOnce = (video: HTMLVideoElement) => {
    if (endedRef.current) return;
    endedRef.current = true;
    if (earlyEndHoldTimerRef.current != null) {
      clearTimeout(earlyEndHoldTimerRef.current);
      earlyEndHoldTimerRef.current = null;
    }
    onVideoEnded(resolveBilledVideoSec(video), captureVideoHoldFrame(video));
  };

  const holdEarlyEndedVideoUntilCommittedDuration = (
    video: HTMLVideoElement,
    catalogDur: number,
    playedSec: number,
  ): boolean => {
    if (syncPlaybackMs != null) return false;
    if (catalogDur < 5 || playedSec + 0.5 >= catalogDur) return false;
    if (earlyEndHoldTimerRef.current != null) return true;

    endedRef.current = true;
    const holdMs = Math.min(60_000, Math.max(250, (catalogDur - playedSec) * 1000));
    logMediaDiag("ended_before_committed_hold", video, {
      currentTime: video.currentTime,
    });
    onVideoProgressMs?.(catalogDur * 1000);
    earlyEndHoldTimerRef.current = setTimeout(() => {
      earlyEndHoldTimerRef.current = null;
      onVideoEnded(catalogDur, captureVideoHoldFrame(video));
    }, holdMs);
    return true;
  };

  const maybeFireEarlyEnd = (video: HTMLVideoElement) => {
    if (endedRef.current) return;
    if (pausedPropRef.current) return;
    if (syncPlaybackMs != null) return;
    const browserDur = video.duration;
    if (!Number.isFinite(browserDur) || browserDur <= 0) return;
    const catalogDur = Math.max(
      item.durationSec > 0 ? item.durationSec : 0,
      committedPlaySec != null && committedPlaySec > 0 ? committedPlaySec : 0,
    );
    /**
     * Korte browser-duration i.c.m. lange spot: niet afkappen op currentTime >= browserDur.
     * Wacht tot currentTime dicht bij de (max van catalog, geplande) duur zit.
     */
    if (catalogDur >= 10 && browserDur + 5 < catalogDur) {
      if (video.currentTime < catalogDur - 0.35) return;
      fireEndedOnce(video);
      return;
    }
    let endDur: number;
    if (catalogDur > 0 && browserDur > catalogDur * 2 + 10) {
      /** Browser/container veel langer dan spot → niet wachten op fictieve eind-t. */
      endDur = catalogDur;
    } else {
      endDur = catalogDur > 0 ? Math.max(browserDur, catalogDur) : browserDur;
    }
    if (video.currentTime >= endDur - 0.2) {
      fireEndedOnce(video);
    }
  };

  const videoProps = {
    src,
    autoPlay: !paused,
    loop: false,
    muted: !(item.playAudio ?? false),
    playsInline: true,
    onPlaying: () => {
      setVideoPainted(true);
      onVideoPlaying?.();
      if (syncPlaybackMs != null) return;
      if (firstPlayingAtRef.current == null) firstPlayingAtRef.current = Date.now();
    },
    onLoadedMetadata: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      const d = v.duration;
      if (Number.isFinite(d) && d > 0) {
        const scheduled =
          committedPlaySec != null && committedPlaySec > 0
            ? committedPlaySec
            : Math.max(0.5, item.durationSec > 0 ? item.durationSec : 30);
        const expectedSec = resolveVideoExpectedPlaySec(item, scheduled, d);
        onVideoDurationMs?.(expectedSec * 1000);
      }
      if (syncPlaybackMs != null) {
        const syncPlaybackSec = syncPlaybackMs / 1000;
        const target = Number.isFinite(d) && d > 0
          ? Math.min(Math.max(0, syncPlaybackSec), Math.max(0, d - 0.05))
          : syncPlaybackSec;
        try {
          v.currentTime = target;
        } catch {
          /* ignore media seek race */
        }
        if (Number.isFinite(d) && d > 0 && syncPlaybackSec >= d - 0.1) {
          v.pause();
        }
      }
      onVideoProgressMs?.(v.currentTime * 1000);
      logMediaDiag("loaded_metadata", v);
    },
    onTimeUpdate: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      onVideoPlayheadSecRef.current?.(v.currentTime);
      onVideoProgressMs?.(v.currentTime * 1000);
      maybeFireEarlyEnd(v);
    },
    onEnded: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      onVideoPlayheadSecRef.current?.(v.currentTime);
      if (pausedPropRef.current) return;
      onVideoProgressMs?.(v.currentTime * 1000);
      const catalogDur = Math.max(
        item.durationSec > 0 ? item.durationSec : 0,
        committedPlaySec != null && committedPlaySec > 0 ? committedPlaySec : 0,
      );
      const browserDur =
        Number.isFinite(v.duration) && v.duration > 0 ? v.duration : 0;
      const useDur = resolveBilledVideoSec(v);
      /** Metadata nooit geladen → Chromium vuurt `ended` met t≈0; zonder dit telt het als succes en omzeilt de fault-cooldown. */
      const looksLikeNeverStarted =
        item.type === "VIDEO" &&
        syncPlaybackMs == null &&
        catalogDur >= 5 &&
        browserDur === 0 &&
        v.currentTime < 0.1;
      if (looksLikeNeverStarted) {
        if (onVideoPlaybackFault) {
          endedRef.current = true;
          logMediaDiag("ended_never_started_fault", v);
          onVideoPlaybackFault("ended_never_started");
          return;
        }
      }
      const looksLikeFalseEnd =
        item.type === "VIDEO" &&
        syncPlaybackMs == null &&
        catalogDur >= 12 &&
        browserDur > 0 &&
        browserDur <= 6 &&
        catalogDur >= browserDur + 6 &&
        useDur + 3 < catalogDur;
      if (looksLikeFalseEnd) {
        if (falseEndedRetriesRef.current >= 2) {
          endedRef.current = true;
          onVideoProgressMs?.(catalogDur * 1000);
          onVideoEnded(catalogDur, captureVideoHoldFrame(v));
          falseEndedRetriesRef.current = 0;
          return;
        }
        falseEndedRetriesRef.current += 1;
        endedRef.current = false;
        try {
          v.currentTime = 0;
          void v.play().catch(() => {
            fireEndedOnce(v);
          });
        } catch {
          fireEndedOnce(v);
        }
        return;
      }
      if (holdEarlyEndedVideoUntilCommittedDuration(v, catalogDur, useDur)) {
        return;
      }
      falseEndedRetriesRef.current = 0;
      fireEndedOnce(v);
    },
    onStalled: (e: SyntheticEvent<HTMLVideoElement>) => {
      logMediaDiag("stalled", e.currentTarget);
      if (!pausedPropRef.current) void e.currentTarget.play().catch(() => {});
    },
    onWaiting: (e: SyntheticEvent<HTMLVideoElement>) => {
      logMediaDiag("waiting", e.currentTarget);
    },
    onSuspend: (e: SyntheticEvent<HTMLVideoElement>) => {
      const v = e.currentTarget;
      logMediaDiag("suspend", v);
      if (pausedPropRef.current) return;
      if (v.currentTime < 0.05) void v.play().catch(() => {});
    },
    onError: (e: SyntheticEvent<HTMLVideoElement>) => {
      logMediaDiag("error", e.currentTarget);
      if (!onVideoPlaybackFault) return;
      if (endedRef.current) return;
      endedRef.current = true;
      onVideoPlaybackFault("media_error");
    },
  };

  if (item.type === "VIDEO" && !renderVideo) {
    return (
      <DisplayMediaStage>
        <VideoPreviewPlaceholder title={item.title} />
      </DisplayMediaStage>
    );
  }

  if (objectFit === "contain") {
    return (
      <DisplayMediaStage>
        <div className="absolute inset-0 flex items-center justify-center bg-black">
          {item.type === "VIDEO" ? (
            <DisplayVideo
              key={`${item.id}-${src}`}
              ref={videoRef}
              {...videoProps}
              onFirstFrame={(t) => setVideoFrameAt(t)}
              preload={syncPlaybackMs != null ? "metadata" : "auto"}
              className="max-h-full max-w-full"
              style={{ objectFit: "contain", objectPosition: "center" }}
            />
          ) : (
            <img
              src={src}
              alt={item.title}
              decoding="async"
              className="max-h-full max-w-full"
              style={{ objectFit: "contain", objectPosition: "center" }}
              onLoad={(e) => {
                const img = e.currentTarget;
                const shown = () => onShownRef.current?.();
                if (typeof img.decode === "function") img.decode().then(() => { if (img.isConnected) shown(); }, () => { if (img.isConnected) onImageError?.(); });
                else shown();
              }}
              onError={() => onImageError?.()}
            />
          )}
        </div>
      </DisplayMediaStage>
    );
  }
  if (item.type === "VIDEO") {
    return (
      <DisplayMediaStage>
        <DisplayVideo
          key={`${item.id}-${src}`}
          ref={videoRef}
          {...videoProps}
          onFirstFrame={(t) => setVideoFrameAt(t)}
          preload={syncPlaybackMs != null ? "metadata" : "auto"}
          style={{
            ...DISPLAY_COVER_MEDIA_STYLE,
            opacity: videoPainted ? 1 : 0,
          }}
        />
      </DisplayMediaStage>
    );
  }
  return (
    <DisplayMediaStage>
      <DisplayHeldImage
        src={src}
        style={DISPLAY_COVER_MEDIA_STYLE}
        slot="sponsor-budget"
        onShown={() => onShownRef.current?.()}
        onError={onImageError}
      />
    </DisplayMediaStage>
  );
}

function VideoPreviewPlaceholder({ title }: { title: string }) {
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-black">
      <div className="max-w-[70%] rounded-xl border border-white/10 bg-white/[0.04] px-6 py-4 text-center text-white/60">
        <div className="text-[22px] font-semibold text-white/80">Sponsorvideo actief</div>
        <div className="mt-2 truncate text-[16px]">{title}</div>
        <div className="mt-2 text-[13px] text-white/40">
          Preview zonder extra video-decoder
        </div>
      </div>
    </div>
  );
}
