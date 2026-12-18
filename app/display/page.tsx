"use client";

import { CLUB_BRAND } from "@/lib/club-brand";
import { ensureClubFont } from "@/lib/club-brand/font";
import { RAFC_SUB_INTRO_MS, RAFC_SUBSTITUTION_MS, RafcCard, RafcSubstitution } from "./_modes/rafc/rafc-visuals";
import { setDisplayMediaCopies } from "@/lib/display-copy";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import {
  PreviewSlideProgressBar,
  useTimedSlideProgress,
} from "./_components/preview-slide-progress";
import { DisplayHeldImage } from "@/components/display-held-image";
import { DisplaySpreadLayers } from "@/components/display-spread-layers";
import { displayModeToShow, spreadShowsMedia } from "@/lib/display-handover";
import { DisplayMediaStage } from "@/components/display-media-stage";
import { DisplayVideo } from "@/components/display-video";
import { DISPLAY_COVER_MEDIA_STYLE } from "@/lib/display-cover-media-style";
import { overlayEpisodeKey, substitutionSeriesFirstKey } from "@/lib/display-guards";
import { AnimatePresence } from "framer-motion";
import { ScaleContainer } from "@/components/scale-container";
import { useSocketSync, sendCommand, onDisplayHorn } from "@/lib/use-socket";
import type { HornPayload } from "@/lib/desktop-bridge";
import type { DisplayModeT } from "@/lib/validation/commands";
import { useDisplayStore } from "@/lib/store";
import { useLiveBreakSeconds, useLiveShotClockSeconds, useLiveTimeoutSeconds, useLiveTimerSeconds } from "@/lib/use-timer";
import { getSportProfile, normalizeSport, resolveDisplayShowClock, sportBreakLabel, sportClockSeconds, sportHasMainClock, sportPeriodLabel } from "@/lib/sports";
import type {
  AppSettings,
  Match,
  MediaItem,
  Player,
  Playlist,
  PlaylistItemFull,
  PlaylistSlot,
  ScheduledMediaCue,
  Sponsor,
  SponsorSection,
} from "@/lib/types";
import {
  mergeScoreboardTheme,
  scoreboardFrameKind,
  scoreboardUsesCustom,
  scoreboardUsesLeftFrame,
  scoreboardUsesStrip,
  sponsorRepeatBudgetCyclesFromThemeJson,
} from "@/lib/scoreboard-theme";
import { layoutRulesFromThemeJson } from "@/lib/scoreboard-elements";
import { resolveScoreboardThemeJson } from "@/lib/scoreboard-templates";
import { mediaUrl } from "@/lib/media-url";
import { reportDisplayPlaybackToMain } from "@/lib/report-display-playback";
import {
  reportDisplayMediaDiagnostic,
  videoElementDiagnosticFields,
} from "@/lib/report-display-media-diagnostic";
import {
  isPrematchMatchSponsorWindow,
  PREMATCH_MATCH_SPONSOR_LEAD_MS,
} from "@/lib/prematch-match-sponsor";
import {
  activeSponsorsForSection,
  buildSponsorSlotMap,
  catchUpSponsorSchedule,
  halfWindowElapsed,
  halfWindowElapsedOpenEnded,
  sectionSpreadClock,
  sectionPlayheadExhausted,
  lookupSponsorAtSecond,
  postmatchSpreadTimelineSeconds,
  prematchSpreadTimelineSeconds,
  prematchSpreadClock,
  resolveSponsorSpreadPhase,
} from "@/lib/sponsor-distribution";
import { computePrematchSpreadTiming } from "@/lib/prematch-spread-timing";
import {
  createSponsorScheduleClock,
  sponsorScheduleTime,
  type SponsorScheduleClock,
} from "@/lib/sponsor-schedule-clock";
import { applySponsorSpreadTick } from "@/lib/sponsor-spread-tick";
import { useScheduledMediaCueActive } from "@/lib/use-scheduled-media-cue-active";
import { automaticSponsorMediaAllowed } from "@/lib/live-cycle-settings";
import {
  manualSponsorPlayKey,
  scheduledCueShownKey,
  useScheduledCueTelemetry,
  useVisiblePlayTelemetry,
  type VisiblePlay,
} from "@/lib/use-scheduled-cue-telemetry";
import { useDisplayWindowVisible } from "@/lib/use-display-window-visible";
import { sponsorWithCatchUp } from "@/lib/sponsor-guarantee";
import { cueHasClockWindow, cueWindowLengthSec, sponsorPlayWallElapsedSec } from "@/lib/scheduled-media-cue";
import {
  finalizeSponsorDistPhase,
  sponsorSpreadBudgetReached,
  idleMayPlayPrematchSponsors,
  pickSponsorPlaylist,
  sectionForStatus,
  scoreFrameAllowed,
  shouldShowFullScreenMatchBoard,
  liveSponsorBesideVisible,
  isExclusiveFullscreenDisplayMode,
  sponsorBesideShowsPanel,
  sponsorHalftimeShowsPanel,
  sponsorRotationBesideScoreboard,
  spreadPhaseKeepingLiveClip,
  type SponsorSpreadPhaseView,
} from "@/lib/sponsor-display-helpers";
import {
  resolveAutoLeftLayout,
  type AutoLeftLatch,
} from "@/lib/auto-left-layout-latch";
import {
  ledgerActiveClipStillLiveForMatchSegment,
  rotationLiveClipSponsorId,
  sponsorLedgerMatchesSegment,
  type SponsorLedgerPayload,
} from "@/lib/sponsor-telemetry";
import { LeftScoreboardLayout } from "./_modes/left-scoreboard-layout";
import { CustomScoreboardLayout } from "./_modes/custom-scoreboard-layout";
import { StripScoreboardLayout } from "./_modes/scoreboard-strip";
import { MatchScoreboardFull } from "./_modes/match-scoreboard-full";
import { ScoreboardSurfaceBoard } from "./_modes/scoreboard-layout-board";
import {
  SCOREBOARD_PREVIEW_ADDED_TIME,
  SCOREBOARD_PREVIEW_AWAY,
  layoutPreviewMatch,
  layoutPreviewMeta,
  layoutPreviewReplacesIdle,
  sportPreviewElapsed,
  sportPreviewShotClock,
  teamFromHomeBranding,
  themeForPreviewSport,
} from "@/lib/scoreboard-preview-match";
import { GoalMode } from "./_modes/goal";
import { SubstitutionMode } from "./_modes/substitution";
import { CardMode } from "./_modes/card";
import { TeamIntroMode } from "./_modes/team-intro";
import { PlayerIntroMode } from "./_modes/player-intro";
import { SponsorRotation, type IdleEmptyFallback } from "./_modes/sponsor-rotation";
import { SponsorBudgetRotation } from "./_modes/sponsor-budget-rotation";
import { HalfTimeMode, FullTimeMode } from "./_modes/halftime-fulltime";
import { TimeoutOverlay } from "./_modes/timeout-overlay";
import { DisplayExtrasLayer } from "./_modes/display-extras-overlay";
import { PresentationScreen } from "./_modes/presentation";
import { isPresentationSlot, normalizePresentationTransition, presentationTransitionMs } from "@/lib/presentation";
import { ShootoutOverlay } from "./_modes/shootout-overlay";
import { RafcShootout } from "./_modes/rafc/rafc-shootout";
import { parseShootout, shootoutScreenBlock } from "@/lib/penalty-shootout";
import { DEFAULT_DISPLAY_EXTRAS, displayExtrasFromJson, type DisplayExtras } from "@/lib/display-extras";
import { BreakOverlay } from "./_modes/break-overlay";
import { DisplayWatchdog } from "./_components/watchdog";
import { ExternalCaptureVideo } from "@/components/external-capture-video";
import {
  externalCaptureCoversDisplay,
  isBesideInterruptOverlay,
  isSponsorPlaybackInterrupted,
  sponsorRotationStaysActive,
  timeoutCoversDisplay,
} from "@/lib/sponsor-playback-interruption";
import { tMatchPeriod } from "@/lib/i18n/t-phase";
import { tBoard, tPeriodName } from "@/lib/i18n/t-sport";
import { useTranslation } from "react-i18next";
import { useResolvedSponsorWindow } from "@/lib/use-resolved-sponsor-window";
import {
  activeSponsorsForWindow,
  buildWindowSponsorSlotMap,
  hasSponsorsForSectionOrWindow,
  sponsorMatchClockFrozen,
  sponsorWallPlayTimelineComplete,
  sponsorWindowBudgetResolver,
  windowScheduleElapsed,
  windowTimelineSeconds,
  type ResolvedSponsorWindow,
} from "@/lib/sponsor-windows";
import { oneOffMediaHoldMs, periodStartHoldsFullScoreboard } from "@/lib/live-cycle-settings";

/** Modes die naast het scorebord in het content-vlak staan (niet fullscreen over het canvas). */
const LEFT_PANEL_INTERRUPT_MODES = new Set(["GOAL", "CARD"]);

function scheduledAppearanceKeyOf(
  spread: { appearanceStartedAtMs?: number | null } | null | undefined,
): string | null {
  return spread?.appearanceStartedAtMs != null ? String(spread.appearanceStartedAtMs) : null;
}

/** De clip die het rooster voor deze vertoning inplande; null als het rooster geen sponsor aanwijst. */
function scheduledMediaIndexOf(
  spread: { phase: "scoreboard" | "sponsor"; appearanceIndex?: number | null } | null | undefined,
): number | null {
  return spread?.phase === "sponsor" && spread.appearanceIndex != null ? spread.appearanceIndex : null;
}

function isPreviewIframe(): boolean {
  if (typeof window === "undefined") return false;
  try {
    return new URLSearchParams(window.location.search).get("preview") === "1";
  } catch {
    return false;
  }
}

export default function DisplayPage({ embedInControl = false }: { embedInControl?: boolean }) {
  const { t } = useTranslation();
  const previewIframe = isPreviewIframe();
  const skipSocket = previewIframe || embedInControl;
  useSocketSync(skipSocket);
  /** Verborgen of geminimaliseerd stadionvenster: niemand ziet het beeld, dus telt er geen sponsortijd. */
  const displayWindowVisible = useDisplayWindowVisible(!skipSocket);
  useEffect(() => {
    if (previewIframe || embedInControl) return;
    document.body.classList.add("display-page");
    return () => document.body.classList.remove("display-page");
  }, [previewIframe, embedInControl]);

  // Zoemer (einde periode / shotclock / time-out) alleen op het echte stadionscherm.
  useEffect(() => {
    if (previewIframe || embedInControl) return;
    return onDisplayHorn((payload) => {
      // In de presentatie is er geen wedstrijd op het scherm, dus ook geen zoemer.
      if (useDisplayStore.getState().state?.presentationActive) return;
      void playHornSound(payload.reason);
    });
  }, [previewIframe, embedInControl]);

  const state = useDisplayStore((s) => s.state);
  const connected = useDisplayStore((s) => s.connected);
  const sponsorLedger = useDisplayStore((s) => s.sponsorLedger);
  const elapsed = useLiveTimerSeconds();
  const shotClock = useLiveShotClockSeconds();
  const timeoutRemaining = useLiveTimeoutSeconds();
  const breakRemaining = useLiveBreakSeconds();

  const [match, setMatch] = useState<Match | null>(null);
  const [playlists, setPlaylists] = useState<Record<PlaylistSlot, Playlist | null>>({
    IDLE: null,
    PREMATCH: null,
    HALFTIME: null,
    POSTMATCH: null,
    GOAL: null,
    PRESENTATION: null,
  });
  /** Items uit alle presentatielijsten; het item op het scherm kan uit elke lijst komen. */
  const [presentationItems, setPresentationItems] = useState<PlaylistItemFull[]>([]);
  const [allPlayers, setAllPlayers] = useState<Record<string, Player>>({});
  const [activeMedia, setActiveMedia] = useState<MediaItem | null>(null);
  /** Media-id waarvoor het opzoeken klaar is. Tot dan is "geen media" nog geen antwoord. */
  const [activeMediaSettledId, setActiveMediaSettledId] = useState<string | null>(null);
  const [rotationSponsors, setSponsors] = useState<Sponsor[]>([]);
  /** Tekort uit eerdere fases dat elke sponsor in de lopende fase mag inhalen (seconden). */
  const [catchUpBySponsor, setCatchUpBySponsor] = useState<Record<string, number>>({});
  /** Opgeslagen indeling uit `/api/settings`; alleen nog de terugval. */
  const [themeJsonFromSettings, setThemeJsonFromSettings] = useState<string | null>(null);
  /**
   * De opgeslagen indeling zoals het hoofdproces ze meestuurt op elke `display:state`.
   *
   * Dit is de route die telt. De fetch hieronder vuurt alleen bij een wissel van
   * `state.updatedAt` en slikt zijn eigen fout, dus kon een opgeslagen indeling stil blijven
   * hangen terwijl de proef — die deze korte route al nam — het wel deed.
   *
   * `undefined` betekent "het hoofdproces heeft de indeling nog niet meegestuurd": dan geldt de
   * fetch, zodat niets stuk gaat waar het al werkte. Een meegestuurde waarde wint, `null`
   * inbegrepen — wie zijn indeling terugzet naar standaard moet de standaard krijgen en niet
   * zijn oude indeling tot de volgende fetch lukt.
   */
  const themeJsonFromState = useDisplayStore((store) => store.state?.scoreboardThemeJson);
  const themeJson = themeJsonFromState !== undefined ? themeJsonFromState : themeJsonFromSettings;
  /** Fallback als de socket-state de proef nog niet meeneemt. */
  const [themePreviewFromSettings, setThemePreviewFromSettings] = useState<string | null>(null);
  const themePreviewFromState = useDisplayStore((store) => store.state?.themePreviewJson ?? null);
  const themePreviewJson = themePreviewFromState ?? themePreviewFromSettings;
  const [layoutTemplates, setLayoutTemplates] = useState<Array<{ id: string; themeJson: string; isBuiltIn?: boolean }>>([]);
  /** Aftelklok naar de start en de mededeling van de operator. */
  const [displayExtras, setDisplayExtras] = useState<DisplayExtras>(DEFAULT_DISPLAY_EXTRAS);
  /** Proef uit de editor, anders een eigen clubregel, anders de opgeslagen indeling. */
  const scoreboardTheme = useMemo(
    () =>
      mergeScoreboardTheme(
        resolveScoreboardThemeJson({
          themeJson,
          previewJson: themePreviewJson,
          sport: match?.sport,
          status: match?.status,
          templates: layoutTemplates,
        }),
      ),
    [themeJson, themePreviewJson, layoutTemplates, match?.sport, match?.status],
  );
  const liveTheme = useMemo(() => {
    const profile = getSportProfile(match?.sport);
    return {
      ...scoreboardTheme,
      showClock: resolveDisplayShowClock(match?.sport, scoreboardTheme.showClock),
      fullShowAddedTime: profile.supportsInjuryTime ? scoreboardTheme.fullShowAddedTime : false,
    };
  }, [scoreboardTheme, match?.sport]);
  /** Volgt de indeling die echt getoond wordt, niet alleen die van de laatste fetch. */
  const sponsorRepeatBudgetCycles = useMemo(
    () => sponsorRepeatBudgetCyclesFromThemeJson(themeJson),
    [themeJson],
  );
  const [sponsorLayoutsJson, setSponsorLayoutsJson] = useState<string | null>(null);
  const [displayCanvas, setDisplayCanvas] = useState<{
    width: number;
    height: number;
    mode: "cover" | "contain" | "exact";
    safeZoneVisible: boolean;
    safeZoneMarginPx: number;
  }>({
    width: 1920,
    height: 1080,
    mode: "cover",
    safeZoneVisible: false,
    safeZoneMarginPx: 40,
  });
  const [idleEmptyFallback, setIdleEmptyFallback] = useState<IdleEmptyFallback>({
    logoUrl: null,
    media: null,
  });
  const [homeTeamBranding, setHomeTeamBranding] = useState<AppSettings["homeTeamBranding"]>(null);

  useEffect(() => {
    if (previewIframe) return;
    let cancelled = false;
    fetch("/api/settings")
      .then(async (r) => {
        const s = await r.json().catch(() => null);
        if (!r.ok || !s || typeof s !== "object") return null;
        return s as AppSettings;
      })
      .then((s: AppSettings | null) => {
        if (cancelled || !s) return;
        // De taal wordt in het bedieningsvenster gekozen; het stadionscherm volgt bij de volgende
        // wijziging, zonder dat het venster herladen moet worden.
        if (!embedInControl && s.uiLocale) {
          window.dispatchEvent(new CustomEvent("arenacue:ui-locale", { detail: s.uiLocale }));
        }
        setThemeJsonFromSettings(s.scoreboardThemeJson ?? null);
        setThemePreviewFromSettings(s.scoreboardThemePreviewJson ?? null);
        setSponsorLayoutsJson(s.sponsorLayoutsJson ?? null);
        setDisplayExtras(displayExtrasFromJson(s.displayExtrasJson));
        const w = Math.max(320, Number(s.displayCanvasWidth ?? 1920));
        const h = Math.max(240, Number(s.displayCanvasHeight ?? 1080));
        const rawMode = (s.displayScalingMode ?? "cover") as
          | "cover"
          | "contain"
          | "exact";
        const mode: "cover" | "contain" | "exact" =
          rawMode === "contain" || rawMode === "exact" ? rawMode : "cover";
        setDisplayCanvas({
          width: w,
          height: h,
          mode,
          safeZoneVisible: !!s.displaySafeZoneVisible,
          safeZoneMarginPx: Math.max(0, Number(s.displaySafeZoneMarginPx ?? 40)),
        });
        const logoUrl = s.homeTeamBranding?.logoPath
          ? mediaUrl(s.homeTeamBranding.logoPath)
          : null;
        setHomeTeamBranding(s.homeTeamBranding ?? null);
        const im = s.idleFallbackMedia;
        setIdleEmptyFallback({
          logoUrl,
          media:
            im && im.active
              ? {
                  path: im.path,
                  type: im.type,
                  title: im.title,
                  durationSec: im.durationSec,
                  playAudio: im.playAudio,
                }
              : null,
        });
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewIframe, state?.updatedAt]);

  /**
   * Clubregels wijzen naar opgeslagen indelingen. Die lijst volgt de indeling die in werking is,
   * zodat ze ook meekomt wanneer die indeling via `display:state` arriveert in plaats van via
   * de fetch hierboven.
   */
  useEffect(() => {
    if (previewIframe) return;
    if (layoutRulesFromThemeJson(themeJson).length === 0) {
      setLayoutTemplates([]);
      return;
    }
    let cancelled = false;
    fetch("/api/scoreboard-templates")
      .then((r) => r.json())
      .then((list: unknown) => {
        if (!cancelled) setLayoutTemplates(Array.isArray(list) ? list : []);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewIframe, themeJson, state?.updatedAt]);

  /**
   * Kleinere kopieën van video's (lib/display-copy.ts), alleen in het echte stadionscherm. Ze worden alleen
   * bij het laden, een fasewissel of een andere schermmodus opgehaald: een nieuwe kopie midden in een clip
   * zou die clip opnieuw laten starten.
   */
  useEffect(() => {
    if (previewIframe || embedInControl) return;
    let cancelled = false;
    fetch("/api/display-copies")
      .then((r) => (r.ok ? r.json() : null))
      .then((status: { copies?: Record<string, string> } | null) => {
        if (!cancelled && status) setDisplayMediaCopies(status.copies ?? {});
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
  }, [previewIframe, embedInControl, state?.matchId, match?.status, state?.mode]);

  /** Clubstijl op het stadionscherm (lib/club-brand): aan tenzij de club ze uitzette. */
  const [clubStyleOn, setClubStyleOn] = useState<boolean>(CLUB_BRAND?.stadiumStyle != null);
  useEffect(() => {
    if (!CLUB_BRAND?.stadiumStyle) return;
    let cancelled = false;
    fetch("/api/club-style")
      .then((r) => (r.ok ? r.json() : null))
      .then((status: { enabled?: boolean } | null) => {
        if (!cancelled && status) setClubStyleOn(status.enabled !== false);
      })
      .catch(() => undefined);
    return () => {
      cancelled = true;
    };
    // updatedAt: de operator zette de clubstijl aan of uit; dat mag meteen zichtbaar worden.
  }, [state?.matchId, match?.status, state?.mode, state?.updatedAt]);
  const rafcStyle = CLUB_BRAND?.stadiumStyle === "rafc" && clubStyleOn;
  // Het lettertype van de club: voor de kaarten en wissels, en voor een indeling die het gebruikt.
  useEffect(() => {
    if (CLUB_BRAND) void ensureClubFont();
  }, []);
  // Groot scorebord: de indeling uit "Scherm indelen" (in de RAFC-build standaard hun template).
  const FullBoard = MatchScoreboardFull;
  const SubTakeover = rafcStyle ? RafcSubstitution : SubstitutionMode;

  useEffect(() => {
    if (previewIframe) return;
    fetch("/api/sponsors?rotation=1")
      .then((r) => r.json())
      .then((list: Sponsor[]) => setSponsors(Array.isArray(list) ? list : []))
      .catch(() => setSponsors([]));
  }, [state?.updatedAt, previewIframe]);

  /**
   * Inhalen: een sponsor waarvan de boeking zegt dat een tekort in deze fase ingehaald mag
   * worden, krijgt dat tekort bij zijn budget voor deze fase. Rooster en rotatie plannen het dan
   * gewoon mee. Vastgelegd bij de start van de fase, dus het verandert niet midden in de fase.
   * Alleen voetbal (de minuten per fase); zonder inhaalafspraak verandert er niets.
   */
  useEffect(() => {
    if (previewIframe || !match?.id || normalizeSport(match.sport) !== "FOOTBALL") {
      setCatchUpBySponsor({});
      return;
    }
    let cancelled = false;
    fetch(`/api/sponsor-guarantees?matchId=${encodeURIComponent(match.id)}`)
      .then((r) => (r.ok ? r.json() : null))
      .then((payload: { sponsors?: Array<{ id: string; carryInSec?: number }> } | null) => {
        if (cancelled) return;
        const next: Record<string, number> = {};
        for (const s of payload?.sponsors ?? []) {
          if ((s.carryInSec ?? 0) > 0) next[s.id] = s.carryInSec!;
        }
        setCatchUpBySponsor((prev) => (JSON.stringify(prev) === JSON.stringify(next) ? prev : next));
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [previewIframe, match?.id, match?.status, match?.sport]);

  const sponsors = useMemo(() => {
    if (Object.keys(catchUpBySponsor).length === 0) return rotationSponsors;
    return rotationSponsors.map((s) =>
      catchUpBySponsor[s.id] ? sponsorWithCatchUp(s, catchUpBySponsor[s.id]!, match?.status) : s,
    );
  }, [rotationSponsors, catchUpBySponsor, match?.status]);

  useEffect(() => {
    if (previewIframe) return;
    if (!state?.matchId) {
      setMatch(null);
      return;
    }
    let cancelled = false;
    fetch(`/api/matches/${state.matchId}`)
      .then((r) => r.json())
      .then((m) => {
        if (cancelled) return;
        if (!m || typeof m !== "object" || !("homeTeam" in m) || !m.homeTeam) return;
        setMatch(m);
        const p: Record<string, Player> = {};
        for (const pl of m.homeTeam.players ?? []) p[pl.id] = pl;
        for (const pl of m.awayTeam?.players ?? []) p[pl.id] = pl;
        setAllPlayers(p);
      })
      .catch(() => {});
    return () => {
      cancelled = true;
    };
  }, [state?.matchId, state?.updatedAt, previewIframe]);

  useEffect(() => {
    if (previewIframe) return;
    const mediaId = state?.activeMediaId ?? null;
    if (!mediaId) {
      setActiveMedia(null);
      setActiveMediaSettledId(null);
      return;
    }
    let cancelled = false;
    const settle = (found: MediaItem | null) => {
      if (cancelled) return;
      setActiveMedia(found);
      setActiveMediaSettledId(mediaId);
    };
    fetch(`/api/media`)
      .then((r) => r.json())
      .then((list: MediaItem[]) => {
        settle(Array.isArray(list) ? (list.find((m) => m.id === mediaId) ?? null) : null);
      })
      .catch(() => settle(null));
    return () => {
      cancelled = true;
    };
  }, [state?.activeMediaId, previewIframe]);

  useEffect(() => {
    if (previewIframe) return;
    fetch("/api/playlists")
      .then((r) => r.json())
      .then((list: Playlist[]) => {
        if (!Array.isArray(list)) return;
        const map: Record<PlaylistSlot, Playlist | null> = {
          IDLE: null,
          PREMATCH: null,
          HALFTIME: null,
          POSTMATCH: null,
          GOAL: null,
          PRESENTATION: null,
        };
        for (const p of list) {
          map[p.slot as PlaylistSlot] = p;
        }
        setPlaylists(map);
        setPresentationItems(list.filter((p) => isPresentationSlot(p.slot)).flatMap((p) => p.items ?? []));
      })
      .catch(() => {});
  }, [state?.updatedAt, previewIframe]);

  // Een losse clip begint pas als zijn bestand bekend is; tot dan blijft het vorige beeld staan.
  // Anders stond tussendoor het volledige scorebord of een leeg vak op het scherm.
  const shownModeRef = useRef<string | null>(null);
  const mode = displayModeToShow<string>({
    mode: state?.mode ?? "IDLE",
    activeMediaId: previewIframe ? null : state?.activeMediaId,
    settledMediaId: activeMediaSettledId,
    shownMode: shownModeRef.current,
  });
  useEffect(() => {
    shownModeRef.current = state ? mode : null;
  }, [state, mode]);
  const programResumeModeRef = useRef<DisplayModeT>("SPONSOR_ROTATION");
  useEffect(() => {
    if (mode === "MATCH" || mode === "SPONSOR_ROTATION" || mode === "IDLE") {
      programResumeModeRef.current = mode;
    }
  }, [mode]);

  /** Elke ~2 min: regel in boot.log zolang het display-renderer-JS nog loopt (bij GPU-vastloper stopt dit ook). */
  useEffect(() => {
    if (previewIframe || embedInControl) return;
    if (typeof window === "undefined" || !window.electronAPI?.reportDisplayPlaybackContext) return;
    const tick = () => {
      reportDisplayPlaybackToMain({
        source: "other",
        mode,
        matchId: match?.id ?? null,
        heartbeat: true,
        atMs: Date.now(),
      });
    };
    const id = window.setInterval(tick, 120_000);
    return () => clearInterval(id);
  }, [previewIframe, embedInControl, mode, match?.id]);

  const {
    activeScheduledCue,
    scheduledCueCycle,
    scheduledCueStint,
    scheduledCuePlayheadSec,
    dismissActiveScheduledCue,
  } = useScheduledMediaCueActive({
      match,
      state,
      mode,
      elapsed,
      skip: previewIframe,
      imageTimerOnDisplay: true,
    });
  /**
   * Foto's uit de rundown delen één element: bij een wissel verandert alleen het beeld en blijft
   * de vorige sponsor staan tot de volgende klaar is. Een video start per cue en per doorloop opnieuw.
   */
  const scheduledCueMediaKey = (surface: "panel" | "fullscreen") =>
    activeScheduledCue?.media.type === "IMAGE"
      ? `scheduled-cue-${surface}-image`
      : `scheduled-cue-${surface}-${activeScheduledCue?.id}-${scheduledCueCycle}`;
  /** Een foto met klokvenster blijft staan tot het venster om is, niet haar eigen duur. */
  const scheduledCueImageHoldSec =
    activeScheduledCue && cueHasClockWindow(activeScheduledCue)
      ? cueWindowLengthSec(activeScheduledCue)
      : undefined;

  /** Alleen het echte display-venster meldt afgespeelde sponsorclips (niet de ingebouwde preview). */
  const sponsorPlaybackTelemetry = useMemo(
    () =>
      !embedInControl && match ? { matchId: match.id, matchStatus: match.status } : null,
    [embedInControl, match?.id, match?.status],
  );
  const previewFollowClip = useMemo(() => {
    if (!embedInControl || !match || !sponsorLedger) return null;
    const section = sectionForStatus(match.status);
    return ledgerActiveClipStillLiveForMatchSegment(match, section, sponsorLedger);
  }, [embedInControl, elapsed, match, sponsorLedger]);
  const [prematchClock, setPrematchClock] = useState(0);
  useEffect(() => {
    if (!match?.kickoffAt || !match.matchSponsorMediaId) return;
    if (match.status !== "SETUP" && match.status !== "PREMATCH") return;
    const id = setInterval(() => setPrematchClock((n) => n + 1), 1000);
    return () => clearInterval(id);
  }, [match?.id, match?.kickoffAt, match?.matchSponsorMediaId, match?.status]);

  const prematchMatchSponsorShow = useMemo(() => {
    void prematchClock;
    return (
      !!match?.matchSponsorMedia &&
      isPrematchMatchSponsorWindow(match, Date.now())
    );
  }, [match, prematchClock]);

  const overlayEpisode = overlayEpisodeKey(state, { home: match?.homeScore, away: match?.awayScore });
  /** Meerdere wissels na elkaar: alleen de eerste toont de intro, de rest meteen de spelers. */
  const subKey = `${state?.activeSubOutId ?? ""}-${state?.activeSubInId ?? ""}`;
  const subSeriesFirstKeyRef = useRef<string | null>(null);
  subSeriesFirstKeyRef.current = substitutionSeriesFirstKey(subSeriesFirstKeyRef.current, state?.mode, subKey);
  const subShowsIntro = subSeriesFirstKeyRef.current === subKey;
  useEffect(() => {
    if (!state) return;
    /** GOAL_PLAYER_VIDEO: gebruik de echte clipduur (+klein eindbufferke) i.p.v. lange default. */
    let playerVideoMs = 5000;
    if (state.mode === "GOAL_PLAYER_VIDEO" && activeMedia?.durationSec) {
      playerVideoMs = Math.max(2500, activeMedia.durationSec * 1000 + 150);
    }
    const liveReturnMode = programResumeModeRef.current;
    const transitions: Record<string, { ms: number; next: string }> = {
      GOAL: { ms: 8000, next: liveReturnMode },
      GOAL_PLAYER_VIDEO: { ms: playerVideoMs, next: liveReturnMode },
      // Clubstijl RAFC: zo lang als hun wisselvideo (woord + spelers).
      SUBSTITUTION: {
        ms: rafcStyle ? RAFC_SUBSTITUTION_MS - (subShowsIntro ? 0 : RAFC_SUB_INTRO_MS) : 6000,
        next: liveReturnMode,
      },
      CARD: { ms: 5000, next: liveReturnMode },
      HALFTIME: { ms: 10000, next: liveReturnMode },
      FULLTIME: { ms: 15000, next: liveReturnMode },
    };
    // Volleybal-setbreak blijft staan tot "Verder spelen" of het eerste punt van de volgende set.
    if (state.mode === "HALFTIME" && getSportProfile(match?.sport).hasSets) return;
    const t = transitions[state.mode];
    if (!t) return;
    const id = setTimeout(() => {
      if (state.mode === "SUBSTITUTION") {
        void sendCommand({ type: "sub:queueAdvance" });
      } else {
        sendCommand({ type: "display:setMode", mode: t.next as DisplayModeT });
      }
    }, t.ms);
    return () => clearTimeout(id);
    // `state` zelf hoort hier niet bij: elke klokstart of shotclock-reset geeft een nieuwe stand,
    // en dan begon de timer opnieuw en bleef de overlay staan. `overlayEpisode` verandert alleen
    // als er een nieuwe vertoning begint.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [overlayEpisode, activeMedia?.durationSec, match?.sport]);

  const finishOneOffMedia = useCallback((endedMediaId?: string) => {
    if (embedInControl) return;
    const current = useDisplayStore.getState().state;
    if (!current || current.mode !== "SPONSOR") return;
    if (endedMediaId && current.activeMediaId !== endedMediaId) return;
    void sendCommand({
      type: "display:setMode",
      mode: programResumeModeRef.current,
      meta: { activeMediaId: null },
    });
  }, [embedInControl]);

  /** Snelle mediaknop "herhalen": de clip loopt rond tot Stop media of tot de gekozen tijd om is. */
  const manualMediaLoops = state?.mode === "SPONSOR" && state.activeMediaLoop === true;
  const manualMediaUntilMs = manualMediaLoops ? (state?.activeMediaUntilMs ?? null) : null;
  const manualMediaId = state?.activeMediaId ?? null;
  useEffect(() => {
    if (manualMediaUntilMs == null || !manualMediaId) return;
    const id = window.setTimeout(
      () => finishOneOffMedia(manualMediaId),
      Math.max(0, manualMediaUntilMs - Date.now()),
    );
    return () => window.clearTimeout(id);
  }, [manualMediaUntilMs, manualMediaId, finishOneOffMedia]);

  const scorer = state?.activeGoalScorerId
    ? allPlayers[state.activeGoalScorerId] ?? null
    : null;
  const subIn = state?.activeSubInId
    ? allPlayers[state.activeSubInId] ?? null
    : null;
  const subOut = state?.activeSubOutId
    ? allPlayers[state.activeSubOutId] ?? null
    : null;
  const activePlayer = state?.activePlayerId
    ? allPlayers[state.activePlayerId] ?? null
    : null;

  const goalSide: "home" | "away" = useMemo(() => {
    if (!scorer || !match) return "home";
    return scorer.teamId === match.homeTeamId ? "home" : "away";
  }, [scorer, match]);

  const subTeam = useMemo(() => {
    if (!match) return null;
    const playerForTeam = subIn ?? subOut;
    if (!playerForTeam) return null;
    return playerForTeam.teamId === match.homeTeamId
      ? match.homeTeam
      : match.awayTeam;
  }, [subIn, subOut, match]);

  const cardPlayer = activePlayer;
  const layoutPreviewActive = layoutPreviewReplacesIdle(themePreviewJson, mode);
  /** "Probeer op scherm": hetzelfde vlak, dezelfde sport en dezelfde stand als het editor-canvas. */
  const layoutPreview = useMemo(() => {
    if (!layoutPreviewActive) return null;
    const meta = layoutPreviewMeta(themePreviewJson);
    const sport = meta.sport ?? normalizeSport(match?.sport);
    const picked = layoutPreviewMatch({
      live: match,
      sport,
      home: match?.homeTeam ?? teamFromHomeBranding(homeTeamBranding),
      away: match?.awayTeam ?? SCOREBOARD_PREVIEW_AWAY,
    });
    return { ...picked, surface: meta.surface, sport, theme: themeForPreviewSport(scoreboardTheme, sport) };
  }, [layoutPreviewActive, themePreviewJson, match, homeTeamBranding, scoreboardTheme]);
  const period = tMatchPeriod(t, match);
  const scoreboardClock = sportClockSeconds(
    match?.sport,
    elapsed,
    match?.periodDurationSec,
    match?.currentPeriod ?? 1,
  );
  /** Sporten zonder wedstrijdklok (volleybal) tonen nooit een klok, ongeacht het thema. */
  const currentMinute = Math.floor(elapsed / 60);
  const addedTimeMinutes = Math.max(0, state?.addedTimeMinutes ?? 0);

  const sponsorBudgetFallbackScoreboard = useMemo(() => {
    if (!state) return null;
    if (match) {
      return (
        <FullBoard
          match={match}
          elapsed={scoreboardClock}
          shotClock={shotClock}
          running={state.timerRunning ?? false}
          period={period}
          addedTime={addedTimeMinutes}
          theme={liveTheme}
        />
      );
    }
    return (
      <SponsorRotation
        playlist={playlists.PREMATCH ?? playlists.IDLE}
        showPreviewProgress={embedInControl}
        idleEmptyFallback={idleEmptyFallback}
      />
    );
  }, [state, match, scoreboardClock, shotClock, period, addedTimeMinutes, liveTheme, playlists, embedInControl, idleEmptyFallback]);
  /** In het L-vak nooit het fullscreen-scorebord: dat geeft een bord-in-bord. */
  const sponsorBesideFallback = null;

  const matchTimerRunning = state?.timerRunning ?? false;
  const periodBreakPending = !!state?.sponsorPeriodBreakPending;
  const sponsorWindow = useResolvedSponsorWindow(
    match,
    matchTimerRunning,
    periodBreakPending,
    sponsorLayoutsJson,
  );
  const matchClockFrozen = sponsorMatchClockFrozen(sponsorWindow, matchTimerRunning);
  const wallClockPlay = !!sponsorWindow && !sponsorWindow.footballEngine && sponsorWindow.clock === "wall";
  const rotationBudgetSeconds = useMemo(() => {
    if (!match || !sponsorWindow) return null;
    return sponsorWindowBudgetResolver(sponsorWindow, match.sport);
  }, [match, sponsorWindow]);
  const hasWindowSponsors =
    !!match &&
    !!sponsorWindow &&
    activeSponsorsForWindow(sponsors, sponsorWindow, match.sport).length > 0;
  const periodBreakActive =
    sponsorWindow?.id === "periodBreak" &&
    mode === "SPONSOR_ROTATION" &&
    !!match &&
    activeSponsorsForWindow(sponsors, sponsorWindow, match.sport).length > 0;

  const sponsorBesideConfigured = useMemo(
    () =>
      !!match &&
      !!state &&
      sponsorRotationBesideScoreboard(match.status) &&
      !periodBreakActive &&
      sponsorBesideShowsPanel(match, sponsors, playlists, hasWindowSponsors),
    [match, state, mode, sponsors, playlists, periodBreakActive, hasWindowSponsors],
  );

  const liveAutoBeside = sponsorBesideConfigured && mode === "SPONSOR_ROTATION";

  const liveAutoHalftime = useMemo(
    () =>
      periodBreakActive ||
      (!!match &&
        !!state &&
        mode === "SPONSOR_ROTATION" &&
        match.status === "HALF_TIME" &&
        sponsorHalftimeShowsPanel(match, sponsors, playlists, hasWindowSponsors)),
    [match, state, mode, sponsors, playlists, periodBreakActive, hasWindowSponsors],
  );

  /** Pre-match fullscreen/IDLE: zelfde slot-rooster als helft/rust i.p.v. alle clips achter elkaar. */
  const prematchSpreadActive = useMemo(() => {
    if (!state) return false;
    if (
      !hasSponsorsForSectionOrWindow(
        sponsors,
        "prematch",
        match?.status,
        sponsorWindow,
        match?.sport,
      )
    ) {
      return false;
    }
    return !!(
      mode === "SPONSOR_ROTATION" &&
      match &&
      !sponsorRotationBesideScoreboard(match.status) &&
      !liveAutoHalftime &&
      sectionForStatus(match.status) === "prematch"
    );
  }, [state, mode, match, sponsors, liveAutoHalftime, sponsorWindow]);

  /**
   * Matchsponsor: de laatste minuten vóór de aftrap staat zijn clip fullscreen en herhaalt tot de
   * aftrap. Het sponsorrooster "voor wedstrijd" eindigt al vóór dat venster
   * (`prematchMatchSponsorReservedSec`), dus eronder telt er geen sponsor mee.
   */
  const prematchMatchSponsorOverlay = automaticSponsorMediaAllowed(mode) && prematchMatchSponsorShow;

  const matchSponsorPinProps = useMemo(
    () => ({
      matchSponsorMediaId: match?.matchSponsorMediaId ?? null,
      matchSponsorMedia: match?.matchSponsorMedia ?? null,
    }),
    [match?.matchSponsorMediaId, match?.matchSponsorMedia],
  );

  const rustEpochRef = useRef<number | null>(null);
  useEffect(() => {
    if (liveAutoHalftime && (match?.status === "HALF_TIME" || periodBreakActive)) {
      if (rustEpochRef.current == null) rustEpochRef.current = Date.now();
    } else {
      rustEpochRef.current = null;
    }
  }, [match?.status, liveAutoHalftime, periodBreakActive]);

  const playWallEpochRef = useRef<number | null>(null);
  useEffect(() => {
    const wallPlay = sponsorWindow?.clock === "wall" && sponsorWindow.section === "match";
    if (wallPlay) {
      if (playWallEpochRef.current == null) playWallEpochRef.current = Date.now();
    } else {
      playWallEpochRef.current = null;
    }
  }, [sponsorWindow?.clock, sponsorWindow?.section, sponsorWindow?.id, match?.id]);

  /**
   * Na de wedstrijd is er geen vast ankerpunt zoals de aftrap, dus de tijdlijn start
   * op het moment dat de wedstrijd op FULL_TIME / POST_MATCH gaat.
   */
  const postmatchSpreadActive = useMemo(() => {
    if (!state || !match) return false;
    if (mode !== "SPONSOR_ROTATION") return false;
    if (sectionForStatus(match.status) !== "postmatch") return false;
    return hasSponsorsForSectionOrWindow(
      sponsors,
      "postmatch",
      match.status,
      sponsorWindow,
      match.sport,
    );
  }, [state, match, mode, sponsors, sponsorWindow]);

  const postmatchEpochRef = useRef<number | null>(null);
  useEffect(() => {
    if (postmatchSpreadActive) {
      if (postmatchEpochRef.current == null) postmatchEpochRef.current = Date.now();
    } else {
      postmatchEpochRef.current = null;
      postmatchPhaseHangRef.current = null;
    }
  }, [postmatchSpreadActive]);

  const [phaseTick, setPhaseTick] = useState(0);
  useEffect(() => {
    if (
      !sponsorBesideConfigured &&
      !liveAutoHalftime &&
      !prematchSpreadActive &&
      !postmatchSpreadActive
    ) {
      return;
    }
    const id = setInterval(() => setPhaseTick((n) => n + 1), 400);
    return () => clearInterval(id);
  }, [sponsorBesideConfigured, liveAutoHalftime, prematchSpreadActive, postmatchSpreadActive]);

  const sponsorSlotMapMatch = useMemo(() => {
    if (!match || !sponsorWindow) return [] as (string | null)[];
    if (sponsorWindow.footballEngine) {
      const active = activeSponsorsForSection(sponsors, "match", match.status);
      return buildSponsorSlotMap(active, "match", Math.max(60, match.halfDurationSec), match.status);
    }
    return buildWindowSponsorSlotMap(sponsors, sponsorWindow, match);
  }, [match, sponsorWindow, sponsors]);

  const sponsorSlotMapHalftime = useMemo(() => {
    if (!match) return [] as (string | null)[];
    if (sponsorWindow && sponsorWindow.section === "halftime") {
      return buildWindowSponsorSlotMap(sponsors, sponsorWindow, match);
    }
    const active = activeSponsorsForSection(sponsors, "halftime");
    const H = Math.max(60, match.halfBreakSec);
    return buildSponsorSlotMap(active, "halftime", H);
  }, [match, sponsorWindow, sponsors]);

  const sponsorSlotMapPrematch = useMemo(() => {
    if (match && sponsorWindow && sponsorWindow.section === "prematch") {
      return buildWindowSponsorSlotMap(sponsors, sponsorWindow, match);
    }
    const active = activeSponsorsForSection(sponsors, "prematch");
    const H = prematchSpreadTimelineSeconds(match ?? undefined, sponsors);
    return buildSponsorSlotMap(active, "prematch", H);
  }, [sponsors, match, sponsorWindow]);

  const sponsorSlotMapPostmatch = useMemo(() => {
    if (match && sponsorWindow && sponsorWindow.section === "postmatch") {
      return buildWindowSponsorSlotMap(sponsors, sponsorWindow, match);
    }
    const active = activeSponsorsForSection(sponsors, "postmatch");
    return buildSponsorSlotMap(active, "postmatch", postmatchSpreadTimelineSeconds(sponsors));
  }, [sponsors, match, sponsorWindow]);

  /** Tijd in de helft bevriest tijdens doelpunt/wissel/kaart (geen sponsor-tijd â€œverlorenâ€ door die modus). */
  const tInterruptFrozen = useRef(0);

  /** Slotmap = 1 sponsor-index per wedstrijdseconde; slides duren langer â†’ fase vasthouden. */
  const sponsorPhaseHangRef = useRef<{
    sponsorId: string;
    untilMs: number;
    startedAtMs: number;
    startedAtSlotIdx?: number;
    lastSeenAtMs?: number;
  } | null>(null);
  const sponsorScheduleClockRef = useRef<SponsorScheduleClock>(createSponsorScheduleClock());
  const halftimeScheduleClockRef = useRef<SponsorScheduleClock>(createSponsorScheduleClock());
  const postmatchScheduleClockRef = useRef<SponsorScheduleClock>(createSponsorScheduleClock());
  const prematchScheduleClockRef = useRef<SponsorScheduleClock>(createSponsorScheduleClock());
  const postmatchPhaseHangRef = useRef<{
    sponsorId: string;
    untilMs: number;
    startedAtMs: number;
    startedAtSlotIdx?: number;
    lastSeenAtMs?: number;
  } | null>(null);
  const prematchPhaseHangRef = useRef<{
    sponsorId: string;
    untilMs: number;
    startedAtMs: number;
    startedAtSlotIdx?: number;
    lastSeenAtMs?: number;
  } | null>(null);
  const prematchOriginRef = useRef<number | null>(null);
  /** Was â€œscorebord + sponsorsâ€ vorige tick actief? (sync bij late inschakeling) */
  const matchSponsorRotationWasActiveRef = useRef(false);
  const sponsorDistTickRef = useRef<{ key: string; value: SponsorSpreadPhaseView } | null>(null);
  const prematchDistTickRef = useRef<{ key: string; value: SponsorSpreadPhaseView } | null>(null);
  const postmatchDistTickRef = useRef<{ key: string; value: SponsorSpreadPhaseView } | null>(null);

  useEffect(() => {
    sponsorPhaseHangRef.current = null;
    prematchPhaseHangRef.current = null;
    prematchOriginRef.current = null;
    sponsorScheduleClockRef.current.initialized = false;
    halftimeScheduleClockRef.current.initialized = false;
    prematchScheduleClockRef.current.initialized = false;
    matchSponsorRotationWasActiveRef.current = false;
  }, [match?.id]);

  /** Nieuwe fase (bijv. helft â†’ rust): hang uit vorig segment mag niet doorlopen. */
  useEffect(() => {
    sponsorPhaseHangRef.current = null;
    sponsorScheduleClockRef.current.initialized = false;
    halftimeScheduleClockRef.current.initialized = false;
    matchSponsorRotationWasActiveRef.current = false;
  }, [match?.status, sponsorBesideConfigured, liveAutoHalftime]);

  useEffect(() => {
    if (!prematchSpreadActive) {
      prematchOriginRef.current = null;
      prematchPhaseHangRef.current = null;
      prematchScheduleClockRef.current.initialized = false;
    }
  }, [prematchSpreadActive]);

  useEffect(() => {
    if (prematchSpreadActive && prematchOriginRef.current == null) {
      prematchOriginRef.current = Date.now();
    }
  }, [prematchSpreadActive]);

  /**
   * Tijdelijke schermcontent bevriest het sponsorrooster en de lopende sponsortijd.
   * Na de onderbreking start dezelfde clip opnieuw vanaf het begin.
   */
  const captureCovers = externalCaptureCoversDisplay(state);
  const timeoutCovers = timeoutCoversDisplay(state);
  const sponsorInterrupted = isSponsorPlaybackInterrupted(
    mode,
    activeScheduledCue != null,
    captureCovers,
    timeoutCovers,
  );

  const sponsorDistView = useMemo(() => {
    const tickKey = `${phaseTick}|${elapsed}|${mode}|${Number(matchTimerRunning)}|${Number(sponsorInterrupted)}|${match?.id}|${match?.status}|${sponsorWindow?.id ?? ""}`;
    return applySponsorSpreadTick(sponsorDistTickRef, tickKey, () => {
    const now = Date.now();

    if (sponsorBesideConfigured && match && sponsorWindow) {
      /**
       * Tijdens een speelhelft volgt het sponsorrooster de wedstrijdklok:
       * pauze â‡’ geen voortgang / hang / video; Set time / preset â‡’ hard reset + hang wissen.
       */
      const football = sponsorWindow.footballEngine;
      const rotationActive = mode === "SPONSOR_ROTATION";
      const scheduleFrozen = !rotationActive || sponsorInterrupted || matchClockFrozen;
      const hangFrozen = sponsorInterrupted || matchClockFrozen;

      const wallElapsedSec = sponsorPlayWallElapsedSec({
        state,
        localEpochMs: playWallEpochRef.current,
        nowMs: now,
      });
      const tLive = football
        ? halfWindowElapsed(elapsed, match.status, match.halfDurationSec)
        : windowScheduleElapsed({
            window: sponsorWindow,
            elapsedSec: elapsed,
            status: match.status,
            halfDurationSec: match.halfDurationSec,
            periodDurationSec: match.periodDurationSec,
            currentPeriod: match.currentPeriod,
            periodCount: getSportProfile(match.sport).periodCount,
            wallElapsedSec,
          });
      if (rotationActive) {
        if (!hangFrozen) tInterruptFrozen.current = tLive;
        /**
         * Bij switch van â€œalleen scorebordâ€ â†’ â€œscorebord + sponsorsâ€ moet het rooster
         * naar de actuele wedstrijdtijd springen (niet blijven hangen op bevroren tâ‰ˆ0).
         */
        if (!matchSponsorRotationWasActiveRef.current) {
          sponsorScheduleClockRef.current.initialized = false;
          sponsorPhaseHangRef.current = null;
        }
      }
      matchSponsorRotationWasActiveRef.current = sponsorRotationStaysActive(
        matchSponsorRotationWasActiveRef.current,
        rotationActive,
        sponsorInterrupted,
      );
      /**
       * Tijdens een goal of kaart is de modus niet SPONSOR_ROTATION, maar de klok moet de
       * actuele tijd blijven zien. Anders ziet hij na een onderbreking van meer dan 15 s een
       * sprong vooruit en begint het rooster opnieuw.
       */
      /** Zonder plafond op de helftduur: in de blessuretijd haalt het rooster achterstand nog in. */
      const tLiveOpen = football
        ? halfWindowElapsedOpenEnded(elapsed, match.status, match.halfDurationSec)
        : tLive;
      const scheduleRawT = rotationActive || sponsorInterrupted ? tLiveOpen : tInterruptFrozen.current;

      const matchH = football
        ? Math.max(60, match.halfDurationSec)
        : windowTimelineSeconds(sponsorWindow, match, sponsors);
      const section = football ? sectionForStatus(match.status) : sponsorWindow.section;
      sponsorScheduleTime(
        sponsorScheduleClockRef,
        football ? `${match.id}:${match.status}:match` : `${match.id}:${sponsorWindow.id}:match`,
        scheduleRawT,
        scheduleFrozen,
        matchH,
      );
      const t = catchUpSponsorSchedule({
        clock: sponsorScheduleClockRef.current,
        rawT: scheduleRawT,
        frozen: scheduleFrozen,
        hang: sponsorPhaseHangRef.current,
        nowMs: now,
        slotMap: sponsorSlotMapMatch,
        maxT: matchH,
      });
      if (sponsorScheduleClockRef.current.hardReset) {
        sponsorPhaseHangRef.current = null;
      }
      if (
        sponsorWallPlayTimelineComplete({
          clock: sponsorWindow.clock,
          section: sponsorWindow.section,
          cycleBudgetForever: sponsorRepeatBudgetCycles,
          wallElapsedSec: t,
          timelineSec: matchH,
        })
      ) {
        sponsorPhaseHangRef.current = null;
        return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
      }
      const v = lookupSponsorAtSecond(sponsorSlotMapMatch, t);
      if (
        periodStartHoldsFullScoreboard({
          matchStatus: match.status,
          halfElapsedSec: tLive,
          timerRunning: matchTimerRunning,
          wallClockPlay,
        })
      ) {
        sponsorPhaseHangRef.current = null;
        return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
      }
      const base = resolveSponsorSpreadPhase(v, sponsors, section, football ? match.status : sponsorWindow.mediaStatus, now, sponsorPhaseHangRef, {
        slotMap: sponsorSlotMapMatch,
        slotT: t,
        interrupted: hangFrozen,
        restartsClip: sponsorInterrupted,
        scheduleClock: sponsorScheduleClockRef.current,
        liveClipSponsorId: match
          ? rotationLiveClipSponsorId(match, section, sponsorLedger, now)
          : null,
        skipAppearance: sponsorSpreadBudgetReached(match, section, football ? match.status : sponsorWindow.mediaStatus, sponsorLedger, sponsorSlotMapMatch, t, sponsors, sponsorRepeatBudgetCycles, now, rotationBudgetSeconds ?? undefined),
      });
      return finalizeSponsorDistPhase(
        match,
        section,
        football ? match.status : sponsorWindow.mediaStatus,
        sponsorLedger,
        base,
        sponsorPhaseHangRef,
        sponsorSlotMapMatch,
        t,
        sponsors,
        sponsorRepeatBudgetCycles,
        now,
        sponsorInterrupted,
        rotationBudgetSeconds ?? undefined,
      );
    }
    if (liveAutoHalftime && match && rustEpochRef.current != null) {
      const H = Math.max(60, match.halfBreakSec);
      const rawElapsed = (Date.now() - rustEpochRef.current) / 1000;
      const { t: loopT } = sectionSpreadClock(rawElapsed, H, true);
      sponsorScheduleTime(
        halftimeScheduleClockRef,
        `${match.id}:${match.status}:halftime`,
        sponsorRepeatBudgetCycles ? loopT : rawElapsed,
        sponsorInterrupted,
        H,
      );
      const t = catchUpSponsorSchedule({
        clock: halftimeScheduleClockRef.current,
        rawT: sponsorRepeatBudgetCycles ? loopT : rawElapsed,
        frozen: sponsorInterrupted,
        hang: sponsorPhaseHangRef.current,
        nowMs: now,
        slotMap: sponsorSlotMapHalftime,
        maxT: H,
      });
      if (sectionPlayheadExhausted(t, H, sponsorRepeatBudgetCycles)) {
        sponsorPhaseHangRef.current = null;
        return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
      }
      if (halftimeScheduleClockRef.current.hardReset) {
        sponsorPhaseHangRef.current = null;
      }
      const v = lookupSponsorAtSecond(sponsorSlotMapHalftime, t);
      const base = resolveSponsorSpreadPhase(v, sponsors, "halftime", undefined, now, sponsorPhaseHangRef, {
        slotMap: sponsorSlotMapHalftime,
        slotT: t,
        interrupted: sponsorInterrupted,
        restartsClip: sponsorInterrupted,
        scheduleClock: halftimeScheduleClockRef.current,
        liveClipSponsorId: match
          ? rotationLiveClipSponsorId(match, "halftime", sponsorLedger, now)
          : null,
        skipAppearance: sponsorSpreadBudgetReached(match, "halftime", undefined, sponsorLedger, sponsorSlotMapHalftime, t, sponsors, sponsorRepeatBudgetCycles, now, rotationBudgetSeconds ?? undefined),
      });
      return finalizeSponsorDistPhase(
        match,
        "halftime",
        undefined,
        sponsorLedger,
        base,
        sponsorPhaseHangRef,
        sponsorSlotMapHalftime,
        t,
        sponsors,
        sponsorRepeatBudgetCycles,
        now,
        sponsorInterrupted,
        rotationBudgetSeconds ?? undefined,
      );
    }
    sponsorPhaseHangRef.current = null;
    return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
    });
  }, [
    sponsorBesideConfigured,
    liveAutoHalftime,
    match,
    sponsors,
    elapsed,
    scoreboardClock,
    shotClock,
    mode,
    sponsorInterrupted,
    matchTimerRunning,
    matchClockFrozen,
    wallClockPlay,
    sponsorSlotMapMatch,
    sponsorSlotMapHalftime,
    phaseTick,
    embedInControl,
    sponsorLedger,
    sponsorRepeatBudgetCycles,
    sponsorWindow,
    state?.liveWallCueOrigin,
    state?.liveWallCueBlock,
    state?.liveWallCueFrozenSec,
    state?.matchId,
    rotationBudgetSeconds,
  ]);

  const prematchDistView = useMemo(() => {
    const tickKey = `${phaseTick}|${Number(prematchSpreadActive)}|${Number(sponsorInterrupted)}|${match?.id}`;
    return applySponsorSpreadTick(prematchDistTickRef, tickKey, () => {
    const now = Date.now();
    if (!prematchSpreadActive) {
      return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
    }
    const timing = computePrematchSpreadTiming(
      match,
      sponsors,
      now,
      prematchOriginRef.current,
    );
    const H = timing.timelineLenSec;
    if (timing.beforeWindow || timing.timelineComplete || !timing.rosterRunning) {
      prematchPhaseHangRef.current = null;
      return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
    }
    const { t: rawT } = prematchSpreadClock(timing.elapsedSec, H);
    sponsorScheduleTime(
      prematchScheduleClockRef,
      "prematch",
      rawT,
      sponsorInterrupted,
      H,
    );
    const t = catchUpSponsorSchedule({
      clock: prematchScheduleClockRef.current,
      rawT: rawT,
      frozen: sponsorInterrupted,
      hang: prematchPhaseHangRef.current,
      nowMs: now,
      slotMap: sponsorSlotMapPrematch,
      maxT: H,
    });
    if (prematchScheduleClockRef.current.hardReset) {
      prematchPhaseHangRef.current = null;
    }
    const v = lookupSponsorAtSecond(sponsorSlotMapPrematch, t);
    const base = resolveSponsorSpreadPhase(v, sponsors, "prematch", undefined, now, prematchPhaseHangRef, {
      slotMap: sponsorSlotMapPrematch,
      slotT: t,
      interrupted: sponsorInterrupted,
      restartsClip: sponsorInterrupted,
      scheduleClock: prematchScheduleClockRef.current,
      liveClipSponsorId: match
        ? rotationLiveClipSponsorId(match, "prematch", sponsorLedger, now)
        : null,
      skipAppearance: match
          ? sponsorSpreadBudgetReached(match, "prematch", undefined, sponsorLedger, sponsorSlotMapPrematch, t, sponsors, sponsorRepeatBudgetCycles, now, rotationBudgetSeconds ?? undefined)
          : undefined,
    });
    /**
     * Zelfde ledger-regel als helft/rust: de telemetry mag een lopende clip **bevestigen**,
     * maar nooit een start annuleren. Deed dit eerder wÃ©l (else â†’ scorebord + hang wissen),
     * dan bleef het rooster hangen: de clip mocht pas starten als de ledger al een actieve
     * clip had, en de ledger kreeg er pas een als de clip startte. Na de eerste clip
     * betekende dat: nooit meer een sponsor, terwijl de HUD wel bleef aftellen.
     */
    if (!match || !timing.rosterRunning) return base;
    return finalizeSponsorDistPhase(
      match,
      "prematch",
      undefined,
      sponsorLedger,
      base,
      prematchPhaseHangRef,
      sponsorSlotMapPrematch,
      t,
      sponsors,
      sponsorRepeatBudgetCycles,
      now,
      sponsorInterrupted,
      rotationBudgetSeconds ?? undefined,
    );
    });
  }, [
    prematchSpreadActive,
    sponsorSlotMapPrematch,
    sponsors,
    phaseTick,
    embedInControl,
    match,
    sponsorLedger,
    sponsorInterrupted,
    rotationBudgetSeconds,
  ]);

  const postmatchDistView = useMemo(() => {
    const tickKey = `${phaseTick}|${Number(postmatchSpreadActive)}|${Number(sponsorInterrupted)}|${match?.id}`;
    return applySponsorSpreadTick(postmatchDistTickRef, tickKey, () => {
    const now = Date.now();
    if (!postmatchSpreadActive || !match || postmatchEpochRef.current == null) {
      return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
    }
    const H = postmatchSpreadTimelineSeconds(sponsors);
    const rawElapsed = (now - postmatchEpochRef.current) / 1000;
    const { t: loopT } = sectionSpreadClock(rawElapsed, H, true);
    sponsorScheduleTime(
      postmatchScheduleClockRef,
      `${match.id}:postmatch`,
      sponsorRepeatBudgetCycles ? loopT : rawElapsed,
      sponsorInterrupted,
      H,
    );
    const t = catchUpSponsorSchedule({
      clock: postmatchScheduleClockRef.current,
      rawT: sponsorRepeatBudgetCycles ? loopT : rawElapsed,
      frozen: sponsorInterrupted,
      hang: postmatchPhaseHangRef.current,
      nowMs: now,
      slotMap: sponsorSlotMapPostmatch,
      maxT: H,
    });
    if (sectionPlayheadExhausted(t, H, sponsorRepeatBudgetCycles)) {
      postmatchPhaseHangRef.current = null;
      return { phase: "scoreboard" as const, sponsorFilterId: null as string | null };
    }
    if (postmatchScheduleClockRef.current.hardReset) {
      postmatchPhaseHangRef.current = null;
    }
    const v = lookupSponsorAtSecond(sponsorSlotMapPostmatch, t);
    const base = resolveSponsorSpreadPhase(v, sponsors, "postmatch", undefined, now, postmatchPhaseHangRef, {
      slotMap: sponsorSlotMapPostmatch,
      slotT: t,
      interrupted: sponsorInterrupted,
      restartsClip: sponsorInterrupted,
      scheduleClock: postmatchScheduleClockRef.current,
      liveClipSponsorId: match
        ? rotationLiveClipSponsorId(match, "postmatch", sponsorLedger, now)
        : null,
      skipAppearance: sponsorSpreadBudgetReached(match, "postmatch", undefined, sponsorLedger, sponsorSlotMapPostmatch, t, sponsors, sponsorRepeatBudgetCycles, now, rotationBudgetSeconds ?? undefined),
    });
    return finalizeSponsorDistPhase(
      match,
      "postmatch",
      undefined,
      sponsorLedger,
      base,
      postmatchPhaseHangRef,
      sponsorSlotMapPostmatch,
      t,
      sponsors,
      sponsorRepeatBudgetCycles,
      now,
      sponsorInterrupted,
      rotationBudgetSeconds ?? undefined,
    );
    });
  }, [
    postmatchSpreadActive,
    match,
    sponsors,
    sponsorSlotMapPostmatch,
    phaseTick,
    sponsorInterrupted,
    sponsorLedger,
    sponsorRepeatBudgetCycles,
    rotationBudgetSeconds,
  ]);

  const autoLeftLatchRef = useRef<AutoLeftLatch | null>(null);

  const sponsorClipBesideLiveBoard =
    !!match && sponsorRotationBesideScoreboard(match.status);

  const autoLeftLayoutRaw =
    !!match &&
    !liveAutoBeside &&
    !liveAutoHalftime &&
    (LEFT_PANEL_INTERRUPT_MODES.has(mode) ||
      (mode === "SPONSOR_ROTATION" && sponsorBesideShowsPanel(match, sponsors, playlists, hasWindowSponsors)) ||
      (mode === "SPONSOR" && sponsorClipBesideLiveBoard));

  /**
   * Binnen een speelhelft blijft de vorm staan: zonder latch klapte de muur van
   * L-frame naar fullscreen zodra de laatste sponsor zijn budget op had.
   */
  const autoLeftLayout = resolveAutoLeftLayout(
    autoLeftLatchRef,
    match?.id,
    match?.status,
    autoLeftLayoutRaw,
  );
  const previewForcesSponsorBeside =
    embedInControl &&
    mode === "SPONSOR_ROTATION" &&
    previewFollowClip != null &&
    sponsorBesideConfigured &&
    sponsorDistView.phase === "sponsor";
  const allowScoreFrame =
    scoreFrameAllowed({
      mode,
      matchStatus: match?.status,
      previewForcesSponsorBeside,
    }) &&
    // Clubstijl RAFC: een kaart vult het hele scherm (wit vlak), niet het vak boven de scorebalk.
    !(rafcStyle && mode === "CARD" && state?.activeCardColor !== "GREEN");
  const playFullscreenBoard =
    !!match &&
    shouldShowFullScreenMatchBoard(
      match,
      mode,
      sponsors,
      playlists,
      mode === "SPONSOR_ROTATION" && sponsorRotationBesideScoreboard(match.status)
        ? sponsorDistView.phase
        : undefined,
    );
  const useCustomLayout =
    !playFullscreenBoard &&
    allowScoreFrame &&
    scoreboardUsesCustom(scoreboardTheme) &&
    !!match;
  const useStripLayout =
    !playFullscreenBoard &&
    allowScoreFrame &&
    !useCustomLayout &&
    scoreboardUsesStrip(scoreboardTheme) &&
    !!match;
  const useLeftLayout =
    !playFullscreenBoard &&
    allowScoreFrame &&
    !useCustomLayout &&
    !useStripLayout &&
    !!match &&
    scoreboardUsesLeftFrame(scoreboardTheme, autoLeftLayout);
  // Welke indeling de club koos — bewust los van `allowScoreFrame`. Die vlag bepaalt of er een
  // frame komt, niet welk. Stond hij hier wél in, dan viel de keuze terug op de L-balk zodra de
  // vlag wegviel, en kreeg een sponsorclip `leftBarWidthPx` in plaats van het mediavak van de
  // club. Bereikbaar bij SPONSOR_ROTATION of SPONSOR met een status die geen spelende helft is
  // en een lopende geplande clip; de overige gevallen zijn exclusief fullscreen en slaan het
  // frame toch over.
  const frameKind = scoreboardFrameKind(scoreboardTheme, autoLeftLayout);
  const ScoreFrame =
    frameKind === "custom"
      ? CustomScoreboardLayout
      : frameKind === "strip"
        ? StripScoreboardLayout
        : LeftScoreboardLayout;
  const showScoreFrame = useLeftLayout || useStripLayout || useCustomLayout;
  const sponsorBudgetSponsorFilter =
    previewForcesSponsorBeside && previewFollowClip
      ? previewFollowClip.sponsorId
      : sponsorDistView.phase === "sponsor"
        ? sponsorDistView.sponsorFilterId
        : null;

  const liveSponsorBesideContent = useMemo(() => {
    if (!state || !match || !sponsorBesideConfigured) {
      return null;
    }
    const section = sectionForStatus(match.status);
    if (hasSponsorsForSectionOrWindow(sponsors, section, match.status, sponsorWindow, match.sport)) {
      if (
        sponsorDistView.phase !== "sponsor" &&
        !previewForcesSponsorBeside &&
        !sponsorInterrupted
      ) {
        return null;
      }
      return (
        <SponsorBudgetRotation
          key={`sbr-beside-${match.id}-${section}-${match.status}`}
          sponsors={sponsors}
          section={section}
          matchStatus={match.status}
          sponsorIdFilter={sponsorBudgetSponsorFilter}
          scheduledAppearanceKey={scheduledAppearanceKeyOf(sponsorDistView)}
          scheduledMediaIndex={scheduledMediaIndexOf(sponsorDistView)}
          playbackTelemetry={sponsorPlaybackTelemetry}
          offScreen={!displayWindowVisible}
          followPlayback={embedInControl}
          followClip={previewForcesSponsorBeside ? previewFollowClip : null}
          showPreviewProgress={embedInControl}
          renderVideo={mode !== "SPONSOR"}
          fallback={sponsorBesideFallback}
          cycleBudgetForever={sponsorRepeatBudgetCycles}
          paused={
            sponsorInterrupted ||
            mode !== "SPONSOR_ROTATION" ||
            matchClockFrozen ||
            (sponsorDistView.phase !== "sponsor" && !previewForcesSponsorBeside)
          }
          restartCurrentOnResume={sponsorInterrupted}
          budgetSeconds={rotationBudgetSeconds}
          {...matchSponsorPinProps}
        />
      );
    }
    return (
      <SponsorRotation
        key="sr-panel-stable"
        playlist={pickSponsorPlaylist(playlists, match.status) ?? playlists.IDLE}
        showPreviewProgress={embedInControl}
        idleEmptyFallback={idleEmptyFallback}
      />
    );
  }, [
    state,
    match,
    sponsorBesideConfigured,
    sponsorDistView.phase,
    sponsorDistView.appearanceStartedAtMs,
    previewForcesSponsorBeside,
    sponsorBudgetSponsorFilter,
    sponsors,
    playlists,
    embedInControl,
    embedInControl,
    previewFollowClip,
    sponsorPlaybackTelemetry,
    sponsorRepeatBudgetCycles,
    sponsorInterrupted,
    matchClockFrozen,
    mode,
    idleEmptyFallback,
    rotationBudgetSeconds,
    sponsorWindow,
    displayWindowVisible,
  ]);

  const keepLiveSponsorBesideMounted =
    !!state &&
    !!match &&
    sponsorBesideConfigured &&
    // MATCH mag ook tijdens de afbouw van een vorige cue geen sponsorpaneel tonen.
    (mode === "SPONSOR_ROTATION" || (mode !== "MATCH" && sponsorInterrupted)) &&
    liveSponsorBesideContent != null;
  const besideInterruptOverlay = isBesideInterruptOverlay(mode, !!activeMedia);
  const exclusiveFullscreen = isExclusiveFullscreenDisplayMode(mode);
  const shootout = useMemo(() => parseShootout(match?.shootoutJson), [match?.shootoutJson]);
  /**
   * Alleen over het scorebord na het eindsignaal: dan draait er geen sponsorclip ernaast die de
   * overlay zou afdekken (en als zendtijd zou tellen). Goal-, kaart- en mediaschermen gaan voor.
   */
  const showShootout =
    !!shootout &&
    !!match &&
    !layoutPreviewActive &&
    shootoutScreenBlock({
      onScreen: shootout.onScreen,
      displayMode: mode,
      periodPlaying: sponsorRotationBesideScoreboard(match.status),
    }) === null;
  const showLiveSponsorBeside = liveSponsorBesideVisible({
    mounted: keepLiveSponsorBesideMounted,
    phase: sponsorDistView.phase,
    interruptOverlay: besideInterruptOverlay,
    previewFollowClip: previewForcesSponsorBeside,
    scheduledCue: activeScheduledCue != null,
    exclusiveFullscreen,
  });

  /**
   * Staat de cue echt op het scherm? Zelfde voorwaarden als de twee lagen die hem tekenen
   * (mediavak naast het scorebord, of volledig scherm), en het venster moet zichtbaar zijn.
   * Alleen dan telt zijn schermtijd.
   */
  const sponsorPanelVisible = frameKind !== "custom" || liveTheme.elements.sponsor.some(el => el.type === "media" && !el.hidden);
  const scheduledCueOnScreen =
    activeScheduledCue != null &&
    displayWindowVisible &&
    ((!layoutPreviewActive &&
      mode !== "MATCH" &&
      mode !== "BLACKOUT" &&
      !exclusiveFullscreen &&
      !!match && sponsorPanelVisible &&
      sponsorRotationBesideScoreboard(match.status)) ||
      (mode === "SPONSOR_ROTATION" && !(match && sponsorRotationBesideScoreboard(match.status))));
  const cueTelemetry = useScheduledCueTelemetry({
    cue: activeScheduledCue,
    cycle: scheduledCueCycle,
    stint: scheduledCueStint,
    match: match ? { id: match.id, status: match.status } : null,
    enabled: !embedInControl && !previewIframe && mode !== "BLACKOUT" &&
      (!match || !sponsorRotationBesideScoreboard(match.status) || sponsorPanelVisible),
    playheadSec: scheduledCuePlayheadSec,
    visible: scheduledCueOnScreen,
  });
  const cueShownKey = scheduledCueShownKey(activeScheduledCue, scheduledCueCycle, scheduledCueStint);
  const onCueShown = (positionSec?: number) => cueTelemetry.onShown(cueShownKey, positionSec);

  /**
   * Een sponsorclip die de operator met de hand start (losse clip). Wordt altijd bewaard als
   * vertoning met bron "manual"; of hij meetelt voor de sponsor, kiest de operator.
   */
  const manualSponsorMedia =
    mode === "SPONSOR" && activeMedia?.sponsorId && match ? activeMedia : null;
  const manualStartRef = useRef<{ mediaId: string; startedAtMs: number } | null>(null);
  if (!manualSponsorMedia) manualStartRef.current = null;
  else if (manualStartRef.current?.mediaId !== manualSponsorMedia.id) {
    manualStartRef.current = { mediaId: manualSponsorMedia.id, startedAtMs: Date.now() };
  }
  const manualStartedAtMs = manualStartRef.current?.startedAtMs ?? null;
  const manualPlay = useMemo<VisiblePlay | null>(() => {
    if (!manualSponsorMedia?.sponsorId || !match || manualStartedAtMs == null) return null;
    return {
      key: manualSponsorPlayKey(manualSponsorMedia.id, manualStartedAtMs),
      clipSessionId: `manual:${match.id}:${manualSponsorMedia.id}:${manualStartedAtMs}`,
      sponsorId: manualSponsorMedia.sponsorId,
      mediaId: manualSponsorMedia.id,
      mediaType: manualSponsorMedia.type,
      expectedPlaySec: Math.max(1, manualSponsorMedia.durationSec || 10),
      source: "manual",
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manualSponsorMedia?.id, match?.id, manualStartedAtMs]);
  const manualTelemetry = useVisiblePlayTelemetry({
    play: manualPlay,
    match: match ? { id: match.id, status: match.status } : null,
    enabled: !embedInControl && !previewIframe && (!showScoreFrame || sponsorPanelVisible),
    visible: manualPlay != null && displayWindowVisible && (!showScoreFrame || sponsorPanelVisible),
  });
  const manualPlayKey = manualPlay?.key;
  const onManualShown = manualPlayKey
    ? (positionSec?: number) => manualTelemetry.onShown(manualPlayKey, positionSec)
    : undefined;

  /** Scorebord met mediavak voor goal, kaart of een losse clip (niet de sponsorrotatie zelf). */
  const showFramedContent =
    showScoreFrame &&
    !layoutPreviewActive &&
    !!match &&
    (!keepLiveSponsorBesideMounted || !showLiveSponsorBeside);
  /**
   * Stond dat vak er bij de vorige tekenbeurt? Dan verschijnt het volledige scorebord erna in één
   * keer. Het vak verdwijnt zelf ook in één keer; een infade liet het scherm dan eerst zwart zien.
   */
  const scoreFrameOnScreenRef = useRef(false);
  useEffect(() => {
    scoreFrameOnScreenRef.current = showFramedContent;
  }, [showFramedContent]);

  // Content that goes in the right panel (when the left scoreboard is shown)
  // or fullscreen (when it isn't).
  const activeContent = useMemo(() => {
    if (!state) return null;
    if (mode === "MATCH" && match) {
      return null;
    }
    if (mode === "SPONSOR_ROTATION" && match && sponsorRotationBesideScoreboard(match.status)) {
      const section = sectionForStatus(match.status);
      if (hasSponsorsForSectionOrWindow(sponsors, section, match.status, sponsorWindow, match.sport)) {
        if (sponsorDistView.phase !== "sponsor" && !previewForcesSponsorBeside) {
          return null;
        }
        return (
          <SponsorBudgetRotation
            key={`sbr-fs-panel-${match.id}-${section}-${match.status}`}
            sponsors={sponsors}
            section={section}
            matchStatus={match.status}
            sponsorIdFilter={sponsorBudgetSponsorFilter}
            scheduledAppearanceKey={scheduledAppearanceKeyOf(sponsorDistView)}
            scheduledMediaIndex={scheduledMediaIndexOf(sponsorDistView)}
            playbackTelemetry={sponsorPlaybackTelemetry}
            offScreen={!displayWindowVisible}
            followPlayback={embedInControl}
            followClip={previewForcesSponsorBeside ? previewFollowClip : null}
            showPreviewProgress={embedInControl}
            renderVideo
            fallback={sponsorBesideFallback}
            cycleBudgetForever={sponsorRepeatBudgetCycles}
            paused={
              sponsorInterrupted ||
              mode !== "SPONSOR_ROTATION" ||
              matchClockFrozen ||
              (sponsorDistView.phase !== "sponsor" && !previewForcesSponsorBeside)
            }
            restartCurrentOnResume={sponsorInterrupted}
            budgetSeconds={rotationBudgetSeconds}
            {...matchSponsorPinProps}
          />
        );
      }
      return (
        <SponsorRotation
          key="sr-panel"
          playlist={pickSponsorPlaylist(playlists, match.status) ?? playlists.IDLE}
          showPreviewProgress={embedInControl}
          idleEmptyFallback={idleEmptyFallback}
        />
      );
    }
    if (mode === "GOAL" && match) {
      return (
        <GoalMode key="goal" match={match} scorer={scorer} side={goalSide} />
      );
    }
    if (mode === "CARD" && match) {
      return (
        rafcStyle && state?.activeCardColor !== "GREEN" ? (
          <RafcCard
            key="card"
            player={cardPlayer}
            color={state?.activeCardColor === "YELLOW_RED" ? "YELLOW_RED" : state?.activeCardColor === "RED" ? "RED" : "YELLOW"}
          />
        ) : (
          <CardMode
            key="card"
            player={cardPlayer}
            color={
              state?.activeCardColor === "RED" || state?.activeCardColor === "YELLOW_RED"
                ? "RED"
                : state?.activeCardColor === "GREEN"
                  ? "GREEN"
                  : "YELLOW"
            }
            minute={currentMinute}
          />
        )
      );
    }
    if (mode === "SPONSOR" && match && sponsorClipBesideLiveBoard) {
      if (activeMedia) {
        return (
          <SingleMediaMode
            key={`sm-panel-${activeMedia.id}`}
            media={activeMedia}
            holdSlot="panel"
            loop={manualMediaLoops}
            showPreviewProgress={embedInControl}
            shownKey={manualPlayKey}
            onShown={onManualShown}
            onPlayheadSec={manualPlayKey ? manualTelemetry.onPlayheadSec : undefined}
            finishAfterMs={oneOffMediaHoldMs(activeMedia)}
            onVideoEnded={() => finishOneOffMedia(activeMedia.id)}
          />
        );
      }
      return (
        <FullBoard
          key="sponsor-panel-scoreboard"
          match={match}
          elapsed={scoreboardClock}
          shotClock={shotClock}
          running={state.timerRunning ?? false}
          period={period}
          addedTime={addedTimeMinutes}
          theme={liveTheme}
        />
      );
    }
    return null;
  }, [
    state,
    mode,
    match,
    sponsors,
    playlists,
    embedInControl,
    scorer,
    goalSide,
    cardPlayer,
    currentMinute,
    activeMedia,
    sponsorBudgetSponsorFilter,
    sponsorDistView.phase,
    sponsorDistView.sponsorFilterId,
    period,
    addedTimeMinutes,
    sponsorPlaybackTelemetry,
    embedInControl,
    previewFollowClip,
    liveTheme,
    sponsorBudgetFallbackScoreboard,
    sponsorRepeatBudgetCycles,
    idleEmptyFallback,
    sponsorInterrupted,
    matchClockFrozen,
    previewForcesSponsorBeside,
    finishOneOffMedia,
    manualMediaLoops,
    manualPlayKey,
    displayWindowVisible,
    rotationBudgetSeconds,
    sponsorWindow,
  ]);

  /**
   * Presentatie: het scherm toont alleen de presentatie. De wedstrijd (modus, klok, sponsors)
   * loopt eronder gewoon door en komt terug zodra de presentatie uit gaat.
   */
  if (state?.presentationActive) {
    const presentationPlayKey = state.presentationPlayKey;
    const presentationItem = presentationItems.find((item) => item.id === state.presentationItemId) ?? null;
    const transition = normalizePresentationTransition(state.presentationTransition);
    const drivesPresentation = !embedInControl && !previewIframe;
    return (
      <ScaleContainer
        variant={embedInControl ? "embedded" : "fullscreen"}
        width={displayCanvas.width}
        height={displayCanvas.height}
        scalingMode={displayCanvas.mode}
        safeZoneVisible={false}
        safeZoneMarginPx={displayCanvas.safeZoneMarginPx}
      >
        {!embedInControl && <DisplayWatchdog />}
        <PresentationScreen
          item={presentationItem}
          playKey={presentationPlayKey}
          audio={state.presentationAudio && drivesPresentation}
          transition={transition}
          transitionMs={presentationTransitionMs(transition, state.presentationTransitionMs)}
          onFinished={
            state.presentationAuto && drivesPresentation
              ? () =>
                  void sendCommand({
                    type: "presentation:step",
                    direction: "next",
                    expectPlayKey: presentationPlayKey,
                  })
              : undefined
          }
        />
      </ScaleContainer>
    );
  }

  return (
    <ScaleContainer
      variant={embedInControl ? "embedded" : "fullscreen"}
      width={displayCanvas.width}
      height={displayCanvas.height}
      scalingMode={displayCanvas.mode}
      safeZoneVisible={displayCanvas.safeZoneVisible && !embedInControl}
      safeZoneMarginPx={displayCanvas.safeZoneMarginPx}
    >
      {!embedInControl && <DisplayWatchdog />}

      {/* Fullscreen modes */}
      <AnimatePresence mode="sync">
        {!state && <IdleScreen key="ix" connecting={!connected} />}

        {state && mode === "IDLE" && !layoutPreviewActive && (() => {
          if (idleMayPlayPrematchSponsors(match) && hasSponsorsForSectionOrWindow(sponsors, "prematch", match.status, sponsorWindow, match.sport)) {
            return (
              <DisplaySpreadLayers
                key="idle-prematch-spread"
                scoreboard={
                  <FullBoard
                    match={match}
                    elapsed={scoreboardClock}
                    shotClock={shotClock}
                    running={state.timerRunning ?? false}
                    period={period}
                    addedTime={addedTimeMinutes}
                    theme={liveTheme}
                  />
                }
                showMedia={spreadShowsMedia(prematchDistView.phase)}
                media={
                  <SponsorBudgetRotation
                    sponsors={sponsors}
                    section="prematch"
                    sponsorIdFilter={prematchDistView.sponsorFilterId ?? undefined}
                    scheduledAppearanceKey={scheduledAppearanceKeyOf(prematchDistView)}
                    scheduledMediaIndex={scheduledMediaIndexOf(prematchDistView)}
                    playbackTelemetry={sponsorPlaybackTelemetry}
                    offScreen={!displayWindowVisible}
                    followPlayback={embedInControl}
                    followClip={previewFollowClip}
                    showPreviewProgress={embedInControl}
                    renderVideo
                    chrome="clear"
                    fallback={undefined}
                    cycleBudgetForever={sponsorRepeatBudgetCycles}
                    paused={sponsorInterrupted}
                    restartCurrentOnResume={sponsorInterrupted}
                    matchSponsorMediaId={null}
                    matchSponsorMedia={null}
                    budgetSeconds={rotationBudgetSeconds}
                  />
                }
              />
            );
          }
          return (
            <SponsorRotation
              key="idle"
              playlist={playlists.IDLE}
              showPreviewProgress={embedInControl}
              idleEmptyFallback={idleEmptyFallback}
            />
          );
        })()}

        {/* Sponsor-slides fullscreen wanneer gÃ©Ã©n actieve speelhelft (rust, prematch, â€¦). */}
        {state &&
          mode === "SPONSOR_ROTATION" &&
          !layoutPreviewActive &&
          !(match && sponsorRotationBesideScoreboard(match.status)) &&
          !liveAutoHalftime && (
            <SponsorRotationLiveContent
              key="sponsor-rotation-fs"
              match={match}
              playlists={playlists}
              sponsors={sponsors}
              showPreviewProgress={embedInControl}
              playbackTelemetry={sponsorPlaybackTelemetry}
              offScreen={!displayWindowVisible}
              followPlayback={embedInControl}
              followClip={previewFollowClip}
              prematchSpread={prematchSpreadActive ? prematchDistView : null}
              postmatchSpread={postmatchSpreadActive ? postmatchDistView : null}
              prematchScoreboardNode={
                match && state ? (
                  <FullBoard
                    key="prematch-spread-gap-board"
                    match={match}
                    elapsed={scoreboardClock}
                    shotClock={shotClock}
                    running={state.timerRunning ?? false}
                    period={period}
                    addedTime={addedTimeMinutes}
                    theme={liveTheme}
                  />
                ) : null
              }
              sponsorBudgetFallback={sponsorBudgetFallbackScoreboard}
              cycleBudgetForever={sponsorRepeatBudgetCycles}
              idleEmptyFallback={idleEmptyFallback}
              paused={sponsorInterrupted}
              restartCurrentOnResume={sponsorInterrupted}
              budgetSeconds={rotationBudgetSeconds}
              sponsorWindow={sponsorWindow}
            />
          )}

        {state &&
          match &&
          playFullscreenBoard &&
          !liveAutoHalftime &&
          !showScoreFrame &&
          !previewForcesSponsorBeside &&
          !showLiveSponsorBeside && (
            <div className="absolute inset-0 z-[8]">
            <FullBoard
              key="match-board-full"
              match={match}
              elapsed={scoreboardClock}
              shotClock={shotClock}
              running={state.timerRunning ?? false}
              period={period}
              addedTime={addedTimeMinutes}
              theme={liveTheme}
              instant={scoreFrameOnScreenRef.current}
            />
            </div>
          )}

        {state && match && liveAutoHalftime && (
          <DisplaySpreadLayers
            scoreboard={
              /**
               * Rust tussen de sponsorblokken: het scorebord van de club (zelfde indeling en
               * regels als zonder sponsors), niet het vaste rustscherm. Een setpauze (volleybal)
               * houdt het rustscherm met de setstanden.
               */
              periodBreakActive ? (
                <HalfTimeMode key="ht-live-cycle" match={match} />
              ) : (
                <FullBoard
                  key="ht-spread-gap-board"
                  match={match}
                  elapsed={scoreboardClock}
                  shotClock={shotClock}
                  running={state.timerRunning ?? false}
                  period={period}
                  addedTime={addedTimeMinutes}
                  theme={liveTheme}
                />
              )
            }
            showMedia={spreadShowsMedia(sponsorDistView.phase)}
            media={
              hasSponsorsForSectionOrWindow(
                sponsors,
                "halftime",
                match.status,
                sponsorWindow,
                match.sport,
              ) ? (
                <SponsorBudgetRotation
                  key={`ht-sbr-${match.id}`}
                  sponsors={sponsors}
                  section="halftime"
                  sponsorIdFilter={sponsorDistView.sponsorFilterId ?? undefined}
                  scheduledAppearanceKey={scheduledAppearanceKeyOf(sponsorDistView)}
                  scheduledMediaIndex={scheduledMediaIndexOf(sponsorDistView)}
                  playbackTelemetry={sponsorPlaybackTelemetry}
                  offScreen={!displayWindowVisible}
                  followPlayback={embedInControl}
                  followClip={previewFollowClip}
                  showPreviewProgress={embedInControl}
                  renderVideo
                  chrome="clear"
                  fallback={undefined}
                  cycleBudgetForever={sponsorRepeatBudgetCycles}
                  paused={sponsorInterrupted}
                  budgetSeconds={rotationBudgetSeconds}
                  {...matchSponsorPinProps}
                />
              ) : (
                <SponsorRotationLiveContent
                  match={match}
                  playlists={playlists}
                  sponsors={sponsors}
                  showPreviewProgress={embedInControl}
                  idleEmptyFallback={idleEmptyFallback}
                  budgetSeconds={rotationBudgetSeconds}
                  sponsorWindow={sponsorWindow}
                />
              )
            }
          />
        )}

        {state && mode === "TEAM_INTRO" && match && (
          <TeamIntroMode key="ti" match={match} />
        )}

        {state &&
          mode === "PLAYER_INTRO" &&
          match &&
          !activePlayer && (
            <FullBoard
              key="player-intro-fallback-board"
              match={match}
              elapsed={scoreboardClock}
              shotClock={shotClock}
              running={state.timerRunning ?? false}
              period={period}
              addedTime={addedTimeMinutes}
              theme={liveTheme}
            />
          )}

        {state &&
          mode === "PLAYER_INTRO" &&
          activePlayer &&
          match &&
          (activePlayer.teamId === match.homeTeamId ? match.homeTeam : match.awayTeam) && (
            <PlayerIntroMode
              key="pi"
              player={activePlayer}
              team={
                activePlayer.teamId === match.homeTeamId ? match.homeTeam : match.awayTeam!
              }
            />
          )}

        {state && mode === "HALFTIME" && match && (
          <HalfTimeMode key="ht" match={match} />
        )}

        {state && mode === "FULLTIME" && match && (
          <FullTimeMode key="ft" match={match} />
        )}

        {/* Clubstijl RAFC: een kaart vult het hele scherm (wit vlak), zoals de wissel. */}
        {state && mode === "CARD" && match && rafcStyle && state.activeCardColor !== "GREEN" && (
          <div className="absolute inset-0 z-[20]">
            <RafcCard
              key="card-fs"
              player={cardPlayer}
              color={state.activeCardColor === "YELLOW_RED" ? "YELLOW_RED" : state.activeCardColor === "RED" ? "RED" : "YELLOW"}
            />
          </div>
        )}

        {/* Wissel: fullscreen (geen scorestrip); tijdens speelhelft blijft score bij handmatige SPONSOR wel zichtbaar. */}
        {state && mode === "SUBSTITUTION" && match && (
          <SubTakeover
            // Per wissel een eigen sleutel: bij meerdere wissels na elkaar begint elke wissel opnieuw.
            key={`sub-fs-${subOut?.id ?? ""}-${subIn?.id ?? ""}`}
            team={subTeam}
            playerIn={subIn}
            playerOut={subOut}
            showIntro={subShowsIntro}
            minute={currentMinute}
            showMinute={sportHasMainClock(match.sport)}
          />
        )}

        {state &&
          mode === "SPONSOR" &&
          !(match && sponsorRotationBesideScoreboard(match.status)) &&
          activeMedia && (
            <SingleMediaMode
              key={`sm-${activeMedia.id}`}
              media={activeMedia}
              holdSlot="fullscreen"
              loop={manualMediaLoops}
              showPreviewProgress={embedInControl}
              shownKey={manualPlayKey}
              onShown={onManualShown}
              onPlayheadSec={manualPlayKey ? manualTelemetry.onPlayheadSec : undefined}
              finishAfterMs={oneOffMediaHoldMs(activeMedia)}
              onVideoEnded={() => finishOneOffMedia(activeMedia.id)}
            />
          )}
        {state &&
          mode === "SPONSOR" &&
          !(match && sponsorRotationBesideScoreboard(match.status)) &&
          !activeMedia &&
          match && (
            <FullBoard
              key="sponsor-fs-scoreboard"
              match={match}
              elapsed={scoreboardClock}
              shotClock={shotClock}
              running={state.timerRunning ?? false}
              period={period}
              addedTime={addedTimeMinutes}
              theme={liveTheme}
            />
          )}

        {/* Goal-intro en spelervideo altijd fullscreen (niet in het L-frame). */}
        {state && mode === "GOAL_INTRO_VIDEO" && (
          <div key="goal-intro-fs" className="absolute inset-0 z-[20] bg-black">
            <SingleMediaMode
              media={activeMedia}
              loop
              fallback={<GoalIntroFallback />}
              showPreviewProgress={embedInControl}
            />
          </div>
        )}

        {state && mode === "GOAL_PLAYER_VIDEO" && activeMedia && (
          <div key={`goal-player-fs-${activeMedia.id}`} className="absolute inset-0 z-[20] bg-black">
            <SingleMediaMode
              media={activeMedia}
              showPreviewProgress={embedInControl}
              onVideoEnded={() => {
                if (embedInControl) return;
                sendCommand({
                  type: "display:setMode",
                  mode: programResumeModeRef.current,
                });
              }}
            />
          </div>
        )}

        {state && mode === "BLACKOUT" && <BlackoutMode key="bo" />}
      </AnimatePresence>

      {showShootout && match && shootout ? (
        rafcStyle ? (
          <RafcShootout match={match} shootout={shootout} />
        ) : (
          <ShootoutOverlay match={match} shootout={shootout} theme={scoreboardTheme} />
        )
      ) : null}

      {state &&
        match &&
        mode !== "BLACKOUT" &&
        timeoutRemaining > 0 && (
          <TimeoutOverlay
            match={match}
            side={
              state.timeoutSide === "home" || state.timeoutSide === "away" || state.timeoutSide === "technical"
                ? state.timeoutSide
                : null
            }
            remaining={timeoutRemaining}
          />
        )}

      {state &&
        match &&
        mode !== "BLACKOUT" &&
        breakRemaining > 0 && (
          <BreakOverlay
            match={match}
            remaining={breakRemaining}
            baseSec={state.breakBaseSec ?? 0}
          />
        )}

      {activeScheduledCue &&
        !layoutPreviewActive &&
        mode !== "MATCH" &&
        mode !== "BLACKOUT" &&
        !exclusiveFullscreen &&
        match &&
        sponsorRotationBesideScoreboard(match.status) && (
        <div className="absolute inset-0 z-[88]">
          <ScoreFrame
            match={match}
            elapsed={scoreboardClock}
            shotClock={shotClock}
            running={state?.timerRunning ?? false}
            period={period}
            addedTime={addedTimeMinutes}
            theme={liveTheme}
          >
            <SingleMediaMode
              key={scheduledCueMediaKey("panel")}
              media={activeScheduledCue.media}
              holdSlot="panel"
              imageHoldSec={scheduledCueImageHoldSec}
              shownKey={cueShownKey}
              onShown={onCueShown}
              onPlayheadSec={cueTelemetry.onPlayheadSec}
              showPreviewProgress={embedInControl}
              loop={
                activeScheduledCue.media.type === "VIDEO" &&
                cueHasClockWindow(activeScheduledCue)
              }
              finishAfterMs={
                !cueHasClockWindow(activeScheduledCue) ? oneOffMediaHoldMs(activeScheduledCue.media) : undefined
              }
              onVideoEnded={
                activeScheduledCue.media.type === "VIDEO" &&
                cueHasClockWindow(activeScheduledCue)
                  ? undefined
                  : () => dismissActiveScheduledCue()
              }
            />
          </ScoreFrame>
        </div>
      )}

      {activeScheduledCue &&
        mode === "SPONSOR_ROTATION" &&
        !(match && sponsorRotationBesideScoreboard(match.status)) && (
        <div className="absolute inset-0 z-[88] bg-black">
            <SingleMediaMode
              key={scheduledCueMediaKey("fullscreen")}
              media={activeScheduledCue.media}
              holdSlot="fullscreen"
              imageHoldSec={scheduledCueImageHoldSec}
              shownKey={cueShownKey}
              onShown={onCueShown}
              onPlayheadSec={cueTelemetry.onPlayheadSec}
              showPreviewProgress={embedInControl}
              loop={
                activeScheduledCue.media.type === "VIDEO" &&
                cueHasClockWindow(activeScheduledCue)
              }
              finishAfterMs={
                !cueHasClockWindow(activeScheduledCue) ? oneOffMediaHoldMs(activeScheduledCue.media) : undefined
              }
              onVideoEnded={
                activeScheduledCue.media.type === "VIDEO" &&
                cueHasClockWindow(activeScheduledCue)
                  ? undefined
                  : () => dismissActiveScheduledCue()
              }
            />
        </div>
      )}

      {state &&
        prematchMatchSponsorOverlay &&
        match?.matchSponsorMedia &&
        mode !== "BLACKOUT" && (
          <div className="absolute inset-0 z-[87] pointer-events-none" aria-hidden>
            <SingleMediaMode
              key={`prematch-ms-${match.matchSponsorMedia.id}`}
              media={match.matchSponsorMedia}
              loop
              showPreviewProgress={embedInControl}
              previewProgressWallClock={
                embedInControl && match.kickoffAt
                  ? (() => {
                      const ko = new Date(match.kickoffAt).getTime();
                      return {
                        windowStartMs: ko - PREMATCH_MATCH_SPONSOR_LEAD_MS,
                        windowEndMs: ko,
                        tick: prematchClock,
                      };
                    })()
                  : undefined
              }
            />
          </div>
        )}

      {/* Speelhelft + “Scorebord + sponsors”: rotatie blijft gemount (decoder).
          Zonder clip: opacity-0 onder het volledige scorebord. Goal/kaart/één-off
          als overlay over het mediavlak. */}
      {keepLiveSponsorBesideMounted && !layoutPreviewActive && match && liveSponsorBesideContent && (
        <div
          className={
            showLiveSponsorBeside
              ? sponsorInterrupted && !besideInterruptOverlay
                ? "absolute inset-0 z-0"
                : "absolute inset-0 z-[12]"
              : "pointer-events-none absolute inset-0 z-0 opacity-0"
          }
          aria-hidden={!showLiveSponsorBeside}
        >
          <ScoreFrame
            match={match}
            elapsed={scoreboardClock}
            shotClock={shotClock}
            running={state.timerRunning ?? false}
            period={period}
            addedTime={addedTimeMinutes}
            theme={liveTheme}
          >
            <div className="absolute inset-0">
              {liveSponsorBesideContent}
              {besideInterruptOverlay && activeContent ? (
                <div className="absolute inset-0 z-[3] bg-black">
                  {activeContent}
                </div>
              ) : null}
            </div>
          </ScoreFrame>
        </div>
      )}

      {/* Active-match modes: wrap content in the left-scoreboard / strip layout.
          Boven het volledige scorebord: dat faadt nog uit als dit vak verschijnt en lag er
          anders een moment overheen. */}
      {showFramedContent && match && (
        <div className="absolute inset-0 z-[12]">
          <ScoreFrame
            match={match}
            elapsed={scoreboardClock}
            shotClock={shotClock}
            running={state?.timerRunning ?? false}
            period={period}
            addedTime={addedTimeMinutes}
            theme={liveTheme}
          >
            <AnimatePresence mode="wait">{activeContent}</AnimatePresence>
          </ScoreFrame>
        </div>
      )}

      {state && layoutPreview && (
        <div className="absolute inset-0 z-[89] bg-black" data-layout-preview={layoutPreview.surface}>
          <ScoreboardSurfaceBoard
            surface={layoutPreview.surface}
            theme={layoutPreview.theme}
            match={layoutPreview.match}
            elapsed={layoutPreview.live ? scoreboardClock : sportPreviewElapsed(layoutPreview.sport)}
            running={layoutPreview.live ? (state.timerRunning ?? false) : true}
            period={
              layoutPreview.live
                ? period
                : tPeriodName(t, layoutPreview.sport, layoutPreview.match.currentPeriod)
            }
            addedTime={
              layoutPreview.live
                ? addedTimeMinutes
                : getSportProfile(layoutPreview.sport).supportsInjuryTime
                  ? SCOREBOARD_PREVIEW_ADDED_TIME
                  : 0
            }
            shotClock={layoutPreview.live ? shotClock : sportPreviewShotClock(layoutPreview.sport)}
          />
        </div>
      )}

      {state?.externalCaptureToDisplay &&
        state.externalCaptureSourceId &&
        mode !== "BLACKOUT" && (
          <div className="absolute inset-0 z-[55] bg-black">
            <ExternalCaptureVideo
              sourceId={state.externalCaptureSourceId}
              audio={!!state.externalCaptureAudio}
            />
          </div>
        )}

      <DisplayExtrasLayer
        extras={displayExtras}
        match={match}
        mode={mode}
        canvasWidth={displayCanvas.width}
        canvasHeight={displayCanvas.height}
        marginPx={displayCanvas.safeZoneMarginPx}
      />
    </ScaleContainer>
  );
}

/** Fullscreen sponsor-slides tijdens "Sponsors (Live)" â€” zelfde logica als voorheen, maar niet in LeftScoreboardLayout. */
function SponsorRotationLiveContent({
  match,
  playlists,
  sponsors,
  showPreviewProgress = false,
  playbackTelemetry = null,
  followPlayback = false,
  followClip = null,
  prematchSpread = null,
  postmatchSpread = null,
  prematchScoreboardNode = null,
  sponsorBudgetFallback = null,
  cycleBudgetForever = false,
  idleEmptyFallback = null,
  paused = false,
  restartCurrentOnResume = false,
  budgetSeconds = null,
  sponsorWindow = null,
  offScreen = false,
}: {
  match: Match | null;
  playlists: Record<PlaylistSlot, Playlist | null>;
  sponsors: Sponsor[];
  showPreviewProgress?: boolean;
  playbackTelemetry?: { matchId: string; matchStatus: string } | null;
  followPlayback?: boolean;
  followClip?: {
    sponsorId: string;
    mediaId: string;
    startedAtMs: number;
    expectedPlaySec: number;
    clipSessionId: string;
  } | null;
  prematchSpread?: SponsorSpreadPhaseView | null;
  /** Na-wedstrijd-rooster, zelfde vorm als `prematchSpread`. */
  postmatchSpread?: SponsorSpreadPhaseView | null;
  /** Tijdens prematch-rooster in Â«scoreboardÂ»-gap: echte scorebordweergave i.p.v. PREMATCH-playlist. */
  prematchScoreboardNode?: ReactNode | null;
  sponsorBudgetFallback?: ReactNode;
  cycleBudgetForever?: boolean;
  idleEmptyFallback?: IdleEmptyFallback | null;
  paused?: boolean;
  restartCurrentOnResume?: boolean;
  budgetSeconds?: ((sponsor: Sponsor) => number) | null;
  sponsorWindow?: ResolvedSponsorWindow | null;
  /** Stadionvenster verborgen: proof-of-play-klok stil, beeld speelt door. */
  offScreen?: boolean;
}) {
  if (!match) {
    return (
      <SponsorRotation
        playlist={playlists.IDLE}
        showPreviewProgress={showPreviewProgress}
        idleEmptyFallback={idleEmptyFallback}
      />
    );
  }
  const section = sectionForStatus(match.status);
  if (
    section === "prematch" &&
    prematchSpread &&
    hasSponsorsForSectionOrWindow(sponsors, "prematch", match.status, sponsorWindow, match.sport)
  ) {
    const showPrematchMedia = spreadShowsMedia(prematchSpread.phase);
    return (
      <DisplaySpreadLayers
        scoreboard={prematchScoreboardNode}
        showMedia={showPrematchMedia}
        media={
          <SponsorBudgetRotation
            sponsors={sponsors}
            section="prematch"
            sponsorIdFilter={prematchSpread.sponsorFilterId ?? undefined}
            scheduledAppearanceKey={scheduledAppearanceKeyOf(prematchSpread)}
            scheduledMediaIndex={scheduledMediaIndexOf(prematchSpread)}
            playbackTelemetry={playbackTelemetry}
            offScreen={offScreen}
            followPlayback={followPlayback}
            followClip={followClip}
            showPreviewProgress={showPreviewProgress}
            renderVideo
            chrome="clear"
            fallback={undefined}
            cycleBudgetForever={cycleBudgetForever}
            paused={paused}
            restartCurrentOnResume={restartCurrentOnResume}
            /**
             * Géén matchsponsor-pin op het rooster: `applyMatchSponsorMediaPin` vervangt dan
             * de hele medialijst van de sponsor door die ene clip, waardoor een sponsor met
             * meerdere bestanden er in «voor wedstrijd» maar één afspeelt. De matchsponsor krijgt
             * zijn eigen fullscreen-venster na het rooster (`prematchMatchSponsorOverlay`).
             */
            matchSponsorMediaId={null}
            matchSponsorMedia={null}
            budgetSeconds={budgetSeconds}
          />
        }
      />
    );
  }
  if (
    section === "postmatch" &&
    postmatchSpread &&
    hasSponsorsForSectionOrWindow(sponsors, "postmatch", match.status, sponsorWindow, match.sport)
  ) {
    const showPostmatchMedia = spreadShowsMedia(postmatchSpread.phase);
    return (
      <DisplaySpreadLayers
        scoreboard={prematchScoreboardNode}
        showMedia={showPostmatchMedia}
        media={
          <SponsorBudgetRotation
            sponsors={sponsors}
            section="postmatch"
            matchStatus={match.status}
            sponsorIdFilter={postmatchSpread.sponsorFilterId ?? undefined}
            scheduledAppearanceKey={scheduledAppearanceKeyOf(postmatchSpread)}
            scheduledMediaIndex={scheduledMediaIndexOf(postmatchSpread)}
            playbackTelemetry={playbackTelemetry}
            offScreen={offScreen}
            followPlayback={followPlayback}
            followClip={followClip}
            showPreviewProgress={showPreviewProgress}
            renderVideo
            chrome="clear"
            fallback={undefined}
            cycleBudgetForever={cycleBudgetForever}
            paused={paused}
            restartCurrentOnResume={restartCurrentOnResume}
            /** Zelfde reden als bij het prematch-rooster: geen pin over de rotatie heen. */
            matchSponsorMediaId={null}
            matchSponsorMedia={null}
            budgetSeconds={budgetSeconds}
          />
        }
      />
    );
  }
      if (hasSponsorsForSectionOrWindow(sponsors, section, match.status, sponsorWindow, match.sport)) {
    const spread =
      section === "prematch" ? prematchSpread : section === "postmatch" ? postmatchSpread : null;
    const inSponsorSlot = !spread || spread.phase === "sponsor";
    return (
      <SponsorBudgetRotation
        sponsors={sponsors}
        section={section}
        matchStatus={match.status}
        sponsorIdFilter={inSponsorSlot ? (spread?.sponsorFilterId ?? undefined) : null}
        scheduledAppearanceKey={inSponsorSlot ? scheduledAppearanceKeyOf(spread) : null}
        scheduledMediaIndex={inSponsorSlot ? scheduledMediaIndexOf(spread) : null}
        playbackTelemetry={playbackTelemetry}
        offScreen={offScreen}
        followPlayback={followPlayback}
        followClip={followClip}
        showPreviewProgress={showPreviewProgress}
        renderVideo
        fallback={
          !inSponsorSlot && prematchScoreboardNode
            ? prematchScoreboardNode
            : (sponsorBudgetFallback ?? undefined)
        }
        cycleBudgetForever={cycleBudgetForever}
        paused={paused}
        restartCurrentOnResume={restartCurrentOnResume}
        matchSponsorMediaId={match.matchSponsorMediaId ?? null}
        matchSponsorMedia={match.matchSponsorMedia ?? null}
        budgetSeconds={budgetSeconds}
      />
    );
  }
  return (
    <SponsorRotation
      /** Na de wedstrijd hoort de POSTMATCH-playlist te draaien, niet die van vÃ³Ã³r de match. */
      playlist={pickSponsorPlaylist(playlists, match.status) ?? playlists.IDLE}
      showPreviewProgress={showPreviewProgress}
      idleEmptyFallback={idleEmptyFallback}
    />
  );
}

function IdleScreen({ connecting }: { connecting: boolean }) {
  return (
    <div className="absolute inset-0 flex flex-col items-center justify-center gap-8 bg-black">
      <div className="text-[140px] font-black text-white/90 tracking-tight">
        STADIUM
      </div>
      <div className="text-[48px] text-white/40">
        {connecting ? "Connecting..." : "Ready"}
      </div>
    </div>
  );
}

function BlackoutMode() {
  return <div className="absolute inset-0 z-[90] bg-black" aria-hidden />;
}

function SingleMediaMode({
  media,
  loop = false,
  fallback,
  showPreviewProgress = false,
  previewProgressWallClock,
  onVideoEnded,
  finishAfterMs,
  imageHoldSec,
  holdSlot,
  onShown,
  onPlayheadSec,
  shownKey,
}: {
  media: MediaItem | null;
  loop?: boolean;
  fallback?: React.ReactNode;
  showPreviewProgress?: boolean;
  /**
   * Het vak dat deze clip vult: het mediavak naast het scorebord, of het hele scherm. Een foto
   * sluit aan op de foto die daar net stond, ook als die uit een andere laag kwam (sponsor uit het
   * programma, losse clip), zodat het vak tussendoor niet zwart wordt.
   */
  holdSlot?: "panel" | "fullscreen";
  /** Hoe lang een foto blijft staan als dat niet haar eigen duur is, bv. het venster van een cue. */
  imageHoldSec?: number;
  /** Preview-balk over muurklok-tijdvenster (bijv. 5 min matchsponsor), niet media-duur. */
  previewProgressWallClock?: {
    windowStartMs: number;
    windowEndMs: number;
    tick: number;
  };
  /** Callback wanneer de video natuurlijk eindigt (alleen relevant zonder loop). */
  onVideoEnded?: () => void;
  /** Vangnet: beeldduur of vastgelopen video die nooit `ended` stuurt. */
  finishAfterMs?: number;
  /**
   * Het beeld staat echt op het scherm (foto gedecodeerd, eerste videoframe getekend), met de
   * speelkop van dat frame. Bewijs voor proof-of-play.
   */
  onShown?: (positionSec?: number) => void;
  /** Echte speelkop van de video, voor proof-of-play. */
  onPlayheadSec?: (sec: number) => void;
  /** Wisselt per vertoning; dezelfde foto in een volgende vertoning meldt zich dan opnieuw. */
  shownKey?: string;
}) {
  const imageKey = JSON.stringify([media?.id, media?.path, shownKey]);
  const [readyImageKey, setReadyImageKey] = useState<string | null>(null);
  const [videoElapsed01, setVideoElapsed01] = useState(0);
  const [videoDurSec, setVideoDurSec] = useState(0);

  const imageTotalMs =
    media?.type === "IMAGE" &&
    showPreviewProgress &&
    !previewProgressWallClock
      ? Math.max(1500, Math.max(1, imageHoldSec ?? media.durationSec) * 1000)
      : 0;
  const imageElapsed = useTimedSlideProgress(
    imageTotalMs,
    media?.type === "IMAGE" ? media.id : "img-off",
  );
  const videoRef = useRef<HTMLVideoElement>(null);
  const finishedRef = useRef(false);
  const everPlayedRef = useRef(false);
  const stallTimerRef = useRef<number | null>(null);
  const onVideoEndedRef = useRef(onVideoEnded);
  onVideoEndedRef.current = onVideoEnded;

  const finishOnce = () => {
    if (loop || finishedRef.current) return;
    finishedRef.current = true;
    if (stallTimerRef.current != null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
    onVideoEndedRef.current?.();
  };

  const armStallWatchdog = () => {
    if (loop || !onVideoEnded || showPreviewProgress) return;
    if (!everPlayedRef.current) return;
    if (stallTimerRef.current != null) window.clearTimeout(stallTimerRef.current);
    stallTimerRef.current = window.setTimeout(() => finishOnce(), 10_000);
  };

  const clearStallWatchdog = () => {
    if (stallTimerRef.current != null) {
      window.clearTimeout(stallTimerRef.current);
      stallTimerRef.current = null;
    }
  };

  const logMediaDiag = (event: string, v: HTMLVideoElement) => {
    if (showPreviewProgress || !media || media.type !== "VIDEO") return;
    const throttleMs =
      event === "error"
        ? 0
        : event === "loaded_metadata"
          ? 5000
          : event === "stalled" || event === "waiting" || event === "suspend"
            ? 15000
            : 0;
    reportDisplayMediaDiagnostic(
      {
        source: "single-media",
        event,
        mediaId: media.id,
        mediaTitle: media.title,
        mediaPath: media.path,
        ...videoElementDiagnosticFields(v),
        atMs: Date.now(),
      },
      throttleMs,
    );
  };

  useEffect(() => {
    setVideoElapsed01(0);
    setVideoDurSec(0);
    finishedRef.current = false;
    everPlayedRef.current = false;
  }, [media?.id, media?.path, shownKey]);

  useEffect(() => {
    if (!finishAfterMs || loop || !onVideoEnded) return;
    // A still owes its full duration after decode. A bounded load timeout releases a file
    // that never produces either an image or a browser error.
    const waitingForImage = media?.type === "IMAGE" && readyImageKey !== imageKey;
    const id = window.setTimeout(() => finishOnce(), waitingForImage ? 12000 : finishAfterMs);
    return () => window.clearTimeout(id);
    // finishOnce leest onVideoEnded via ref; niet herstarten bij elke parent-render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [finishAfterMs, loop, imageKey, readyImageKey, media?.type]);

  useEffect(() => {
    if (loop || !onVideoEnded || media?.type !== "VIDEO") return;
    const id = window.setTimeout(() => {
      if (!everPlayedRef.current) finishOnce();
    }, 12_000);
    return () => window.clearTimeout(id);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [loop, media?.id, media?.path, media?.type, onVideoEnded]);

  useEffect(() => () => clearStallWatchdog(), []);

  useEffect(() => {
    if (media?.type !== "VIDEO" || !(media.playAudio ?? false)) return;
    const v = videoRef.current;
    if (!v) return;
    const id = window.setTimeout(() => {
      void v.play().catch(() => {});
    }, 0);
    return () => clearTimeout(id);
  }, [media?.id, media?.path, media?.playAudio, media?.type]);

  useEffect(() => {
    if (media?.type !== "VIDEO") return;
    return () => {
      finishedRef.current = true;
      clearStallWatchdog();
    };
  }, [media?.id, media?.path, media?.type]);

  useEffect(() => {
    if (showPreviewProgress) return;
    if (!media) return;
    reportDisplayPlaybackToMain({
      source: "single-media",
      mediaId: media.id,
      mediaTitle: media.title,
      mediaPath: media.path,
      mediaType: media.type,
      atMs: Date.now(),
    });
  }, [media?.id, media?.path, media?.title, media?.type, showPreviewProgress]);

  if (!media) {
    return <>{fallback ?? <div className="absolute inset-0 bg-black" />}</>;
  }

  const videoTotalMs =
    videoDurSec > 0
      ? videoDurSec * 1000
      : Math.max(1500, Math.max(1, media.durationSec) * 1000);

  let wallClockBar: ReactNode = null;
  if (showPreviewProgress && previewProgressWallClock) {
    void previewProgressWallClock.tick;
    const span = Math.max(
      1,
      previewProgressWallClock.windowEndMs - previewProgressWallClock.windowStartMs,
    );
    const elapsed01 = Math.min(
      1,
      Math.max(0, (Date.now() - previewProgressWallClock.windowStartMs) / span),
    );
    wallClockBar = <PreviewSlideProgressBar elapsed01={elapsed01} totalMs={span} />;
  }

  return (
    <div className="absolute inset-0 overflow-hidden bg-black">
      <DisplayMediaStage>
      {media.type === "VIDEO" ? (
        <DisplayVideo
          ref={videoRef}
          src={mediaUrl(media.path)}
          autoPlay
          muted={!(media.playAudio ?? false)}
          playsInline
          loop={loop}
          preload="auto"
          style={DISPLAY_COVER_MEDIA_STYLE}
          onLoadedMetadata={(e) => {
            const d = e.currentTarget.duration;
            if (d > 0 && Number.isFinite(d)) setVideoDurSec(d);
            logMediaDiag("loaded_metadata", e.currentTarget);
          }}
          onFirstFrame={(t) => onShown?.(t)}
          onTimeUpdate={(e) => {
            onPlayheadSec?.(e.currentTarget.currentTime);
            if (!showPreviewProgress || previewProgressWallClock) return;
            const v = e.currentTarget;
            const d = v.duration;
            if (d > 0 && Number.isFinite(d)) {
              setVideoElapsed01(Math.min(1, v.currentTime / d));
            }
          }}
          onEnded={(e) => {
            onPlayheadSec?.(e.currentTarget.currentTime);
            if (!everPlayedRef.current) return;
            finishOnce();
          }}
          onPlaying={() => {
            everPlayedRef.current = true;
            clearStallWatchdog();
          }}
          onStalled={(e) => {
            logMediaDiag("stalled", e.currentTarget);
            armStallWatchdog();
          }}
          onWaiting={(e) => {
            logMediaDiag("waiting", e.currentTarget);
            armStallWatchdog();
          }}
          onSuspend={(e) => logMediaDiag("suspend", e.currentTarget)}
          onError={(e) => {
            logMediaDiag("error", e.currentTarget);
            finishOnce();
          }}
        />
      ) : (
        <DisplayHeldImage
          src={mediaUrl(media.path)}
          style={DISPLAY_COVER_MEDIA_STYLE}
          slot={holdSlot}
          shownKey={shownKey}
          onShown={() => { setReadyImageKey(imageKey); onShown?.(); }}
          onError={() => finishOnce()}
        />
      )}
      </DisplayMediaStage>
      {wallClockBar}
      {showPreviewProgress &&
        !previewProgressWallClock &&
        media.type === "IMAGE" &&
        imageTotalMs > 0 && (
          <PreviewSlideProgressBar elapsed01={imageElapsed} totalMs={imageTotalMs} />
        )}
      {showPreviewProgress && !previewProgressWallClock && media.type === "VIDEO" && (
        <PreviewSlideProgressBar elapsed01={videoElapsed01} totalMs={videoTotalMs} />
      )}
    </div>
  );
}

function GoalIntroFallback() {
  const { t } = useTranslation();
  return (
    <div className="absolute inset-0 flex items-center justify-center bg-gradient-to-br from-green-600 via-emerald-700 to-slate-900">
      <div
        className="font-black text-white leading-none animate-pulse"
        style={{ fontSize: 360, textShadow: "0 20px 80px rgba(0,0,0,0.5)" }}
      >
        {tBoard(t, "goal", "GOAL!")}
      </div>
    </div>
  );
}

let hornAudioContext: AudioContext | null = null;

async function playHornSound(reason: HornPayload["reason"]) {
  try {
    if (typeof window === "undefined" || typeof AudioContext === "undefined") return;
    hornAudioContext ??= new AudioContext();
    const ctx = hornAudioContext;
    if (ctx.state === "suspended") await ctx.resume();
    const pattern =
      reason === "period_end"
        ? [{ at: 0, dur: 1.6, freq: 420 }]
        : reason === "shot_clock"
          ? [
              { at: 0, dur: 0.35, freq: 520 },
              { at: 0.45, dur: 0.35, freq: 520 },
            ]
          : reason === "timeout_warning"
            ? [{ at: 0, dur: 0.28, freq: 660 }]
            : reason === "break_warning"
              ? [
                  { at: 0, dur: 0.22, freq: 440 },
                  { at: 0.32, dur: 0.22, freq: 440 },
                ]
              : reason === "break_end"
                ? [{ at: 0, dur: 1.1, freq: 392 }]
                : [{ at: 0, dur: 0.5, freq: 480 }];
    const now = ctx.currentTime;
    for (const tone of pattern) {
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "square";
      osc.frequency.value = tone.freq;
      gain.gain.setValueAtTime(0.0001, now + tone.at);
      gain.gain.exponentialRampToValueAtTime(0.6, now + tone.at + 0.02);
      gain.gain.setValueAtTime(0.6, now + tone.at + tone.dur - 0.05);
      gain.gain.exponentialRampToValueAtTime(0.0001, now + tone.at + tone.dur);
      osc.connect(gain);
      gain.connect(ctx.destination);
      osc.start(now + tone.at);
      osc.stop(now + tone.at + tone.dur + 0.05);
    }
  } catch {
    /* geen audio-uitgang: zoemer is een hulpmiddel, geen vereiste */
  }
}

function humanPeriod(match: Match | null): string {
  const status = match?.status;
  if (match && (status === "FIRST_HALF" || status === "SECOND_HALF" || status === "EXTRA_TIME")) {
    return sportPeriodLabel(match.sport, match.currentPeriod);
  }
  switch (status) {
    case "FIRST_HALF":
      return "1ST HALF";
    case "SECOND_HALF":
      return "2ND HALF";
    case "HALF_TIME":
      return match ? sportBreakLabel(match.sport) : "PAUZE";
    case "FULL_TIME":
      return match && getSportProfile(match.sport).hasSets ? "MATCH" : "FULL-TIME";
    case "EXTRA_TIME":
      return "EXTRA TIME";
    default:
      return "LIVE";
  }
}

