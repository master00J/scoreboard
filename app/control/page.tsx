"use client";

import { useEffect, useState } from "react";
import { useTranslation } from "react-i18next";
import { translateCommandError } from "@/lib/i18n/command-error";
import { useSocketSync, sendCommand, onDisplayError, onDisplayHorn } from "@/lib/use-socket";
import { useDisplayStore } from "@/lib/store";
import { useApi } from "@/lib/use-api";
import { Tabs, TabsList, TabsTrigger, TabsContent } from "@/components/ui/tabs";
import { ToastViewport, toast } from "@/components/ui/toast";
import { TimerPanel } from "./_components/timer-panel";
import { GoalScorerOverlay, MatchLivePanel } from "./_components/match-live-panel";
import { SetupPanel, MatchDialog } from "./_components/setup-panel";
import { MediaPanel } from "./_components/media-panel";
import { ProofOfPlayPanel } from "./_components/proof-of-play-panel";
import { DisplayControlPanel, EventLog } from "./_components/display-control-panel";
import { SponsorLiveOverview } from "./_components/sponsor-live-overview";
import { SponsorTimelinePreview } from "./_components/sponsor-timeline-preview";
import { ExternalCapturePanel } from "./_components/external-capture-panel";
import { LivestreamStudio } from "./_components/livestream-studio";
import { LivestreamLivePanel } from "./_components/livestream-live-panel";
import { PlayerIntroLauncher } from "./_components/player-intro-launcher";
import { CrashRecoveryBanner } from "./_components/crash-recovery";
import { SponsorPhaseHud } from "./_components/sponsor-phase-hud";
import { UpdateNudgeBanner } from "./_components/update-nudge-banner";
import { LicenseActivationGate } from "./_components/license-activation-gate";
import { PresentationPanel } from "./_components/presentation-panel";
import {
  StartupModeChooser,
  readAppMode,
  rememberAppMode,
  type AppMode,
} from "./_components/startup-mode-chooser";
import type { AppSettings, Match, Team } from "@/lib/types";
import type { MobileBridgeInfo } from "@/lib/desktop-bridge";
import { isFullMatch } from "@/lib/is-full-match";
import { isMatchInPlay } from "@/lib/match-in-play";
import { exportMatch, focusDisplayWindow } from "@/lib/electron";
import { Button } from "@/components/ui/button";
import { CLUB_BRAND } from "@/lib/club-brand";
import { ensureClubFont } from "@/lib/club-brand/font";
import { MatchTabGrid, LivePreviewPanel } from "./_components/match-tab-grid";
import { InterfaceProfileControl } from "./_components/interface-profile-control";
import { MusicPanel, MusicPlayingIndicator } from "./_components/music-panel";
import { useMusicPlayer } from "@/lib/use-music-player";
import { activeInterfaceProfile, parseInterfaceProfileStore, type ControlTabId, type InterfaceProfile } from "@/lib/interface-profiles";
import { AppResourceMeter } from "./_components/app-resource-meter";
import { MobileBridgeMenu } from "./_components/mobile-bridge-menu";
import { FeatureRequestButton } from "./_components/feature-request-button";
import { useLicenseFeatures } from "@/lib/use-license-features";
import { tMatchStatus } from "@/lib/i18n/t-phase";
import {
  FileBarChart,
  Gauge,
  Images,
  Presentation,
  Trophy,
  MonitorUp,
  Plus,
  Radio,
  Settings2,
  Square,
  Video,
  Wifi,
  WifiOff,
} from "lucide-react";

export default function ControlPage() {
  const { t } = useTranslation();
  const musicPlayer = useMusicPlayer();
  useSocketSync();
  const connected = useDisplayStore((s) => s.connected);
  const state = useDisplayStore((s) => s.state);
  const { isFeatureAllowed } = useLicenseFeatures();
  const [mobileBridge, setMobileBridge] = useState<MobileBridgeInfo | null>(null);
  const [activeTab, setActiveTab] = useState("match");
  const [newMatchOpen, setNewMatchOpen] = useState(false);
  /** Wedstrijd of presentatie; null = nog niet gekozen bij deze start. */
  const [appMode, setAppMode] = useState<AppMode | null>(() =>
    typeof window === "undefined" ? null : readAppMode(),
  );
  const { data: match, reload: reloadMatch } = useApi<Match>(
    state?.matchId ? `/api/matches/${state.matchId}` : null,
  );
  const { data: teams, reload: reloadTeams } = useApi<Team[]>("/api/teams");
  const { data: settings, reload: reloadSettings } = useApi<AppSettings>("/api/settings");
  const homeTeam = (teams ?? []).find((team) => team.id === settings?.homeTeamId) ?? null;

  /**
   * Presentatie zet het stadionscherm op alleen media; de wedstrijd loopt eronder door. Wedstrijd
   * kiezen zet een presentatie die nog aan stond uit, en verandert verder niets.
   */
  function chooseMode(mode: AppMode) {
    if (
      mode === "presentation" &&
      appMode !== "presentation" &&
      isMatchInPlay(isFullMatch(match) ? match : null) &&
      !confirm(t("shell.toPresentationConfirm"))
    ) {
      return;
    }
    rememberAppMode(mode);
    setAppMode(mode);
    const active = mode === "presentation";
    if (state?.presentationActive !== active) void sendCommand({ type: "presentation:setActive", active });
  }

  const interfaceStore = parseInterfaceProfileStore(settings?.interfaceProfilesJson);
  const [draftProfile, setDraftProfile] = useState<InterfaceProfile | null>(null);
  const interfaceProfile = draftProfile ?? activeInterfaceProfile(interfaceStore);

  // Clubbuild: het lettertype van de club, voor de voorbeelden in "Scherm indelen".
  useEffect(() => {
    if (CLUB_BRAND) void ensureClubFont();
  }, []);

  useEffect(() => {
    const onHomeTeam = () => {
      reloadSettings();
      reloadTeams();
    };
    window.addEventListener("arenacue:home-team", onHomeTeam);
    return () => window.removeEventListener("arenacue:home-team", onHomeTeam);
  }, [reloadSettings, reloadTeams]);

  useEffect(() => {
    if (!interfaceProfile.tabs.includes(activeTab as ControlTabId)) {
      setActiveTab(interfaceProfile.tabs[0] ?? "match");
    }
  }, [interfaceProfile, activeTab]);

  useEffect(() => {
    reloadMatch();
  }, [state?.updatedAt, reloadMatch]);

  // Na een herstart waarbij een venue-back-up is teruggezet: één keer melden hoe het afliep.
  useEffect(() => {
    void window.electronAPI?.takeRestoreNotice?.().then((notice) => {
      if (!notice) return;
      if (notice.kind === "failed") {
        toast({ title: t("backup.restoreFailed"), description: notice.error, variant: "error" });
        return;
      }
      if (notice.source === "rollback") {
        toast({ title: t("backup.rolledBack"), description: t("backup.rolledBackDetail"), variant: "success" });
        return;
      }
      toast({
        title: t("backup.restored"),
        description: t("backup.restoredDetail", {
          date: notice.backupCreatedAt ? new Date(notice.backupCreatedAt).toLocaleString() : "?",
          count: notice.restoredFiles,
        }),
        variant: "success",
      });
    });
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    let cancelled = false;
    async function loadMobileBridge() {
      const info = await window.electronAPI?.getMobileBridgeInfo();
      if (!cancelled && info) setMobileBridge(info);
    }
    void loadMobileBridge();
    const id = window.setInterval(() => void loadMobileBridge(), 10_000);
    return () => {
      cancelled = true;
      window.clearInterval(id);
    };
  }, []);

  // Surface server error toasts
  useEffect(() => {
    const onErr = (p: { message: string; code?: string; params?: Record<string, string | number> }) => {
      toast({
        title: t("shell.commandFailed"),
        description: translateCommandError(t, p),
        variant: "error",
      });
    };
    return onDisplayError(onErr);
  }, [t]);

  // Zoemer uit de tick-loop (einde periode / shotclock / time-out) ook in het bedieningspaneel melden.
  useEffect(() => {
    return onDisplayHorn((p) => {
      const title =
        p.reason === "period_end"
          ? t("timer.hornPeriodEnd")
          : p.reason === "shot_clock"
            ? t("timer.hornShotClock")
            : p.reason === "timeout_warning"
              ? t("timer.hornTimeoutWarning")
              : p.reason === "break_warning"
                ? t("timer.hornBreakWarning")
                : p.reason === "break_end"
                  ? t("timer.hornBreakEnd")
                  : t("timer.hornTimeoutEnd");
      toast({ title, variant: p.reason === "period_end" ? "success" : "default" });
    });
  }, [t]);

  return (
    <LicenseActivationGate>
      <main
        data-control-shell
        className="flex h-dvh w-full max-w-none flex-col overflow-hidden px-3 py-3 sm:px-5 sm:py-4"
      >
      <ToastViewport />

      <UpdateNudgeBanner matchInPlay={isMatchInPlay(isFullMatch(match) ? match : null)} />

      <header className="mb-3 flex shrink-0 flex-wrap items-center justify-between gap-3 rounded-2xl border border-border/80 bg-card/80 px-3 py-3 shadow-lg shadow-black/10 backdrop-blur sm:px-4">
        <div className="flex min-w-0 items-center gap-3">
          {CLUB_BRAND ? (
            <img src={CLUB_BRAND.headerLogoSrc} alt={t("shell.clubName")} className="h-12 w-auto shrink-0" draggable={false} />
          ) : (
            <div className="grid size-11 shrink-0 place-items-center rounded-xl bg-primary text-primary-foreground shadow-lg shadow-primary/15">
              <Gauge className="size-6" />
            </div>
          )}
          <div className="min-w-0">
            <div className="text-[10px] font-bold uppercase tracking-[0.22em] text-primary">
              {CLUB_BRAND ? `${t("shell.clubName")} · ${t("shell.title")}` : t("shell.title")}
            </div>
            {appMode === "presentation" ? (
              <h1 className="truncate text-base font-black sm:text-xl">{t("presentation.title")}</h1>
            ) : isFullMatch(match) ? (
              <div className="flex min-w-0 items-baseline gap-2">
                <h1 className="truncate text-base font-black sm:text-xl">
                  {match.homeTeam.name}
                  <span className="mx-2 font-mono text-primary tabular-nums">
                    {match.homeScore} – {match.awayScore}
                  </span>
                  {match.awayTeam.name}
                </h1>
                <span className="hidden shrink-0 text-xs text-muted-foreground lg:inline">
                  {tMatchStatus(t, match.status, match.sport)}
                </span>
              </div>
            ) : (
              <h1 className="truncate text-base font-black text-muted-foreground sm:text-xl">
                {!state?.matchId ? t("shell.noActiveMatch") : t("shell.matchLoading")}
              </h1>
            )}
          </div>
        </div>
        <div className="flex shrink-0 flex-wrap items-center justify-end gap-2">
          <MusicPlayingIndicator player={musicPlayer} />
          <div className="hidden items-center gap-2 xl:flex">
            <AppResourceMeter />
            <MobileBridgeMenu info={mobileBridge} onChange={setMobileBridge} />
          </div>
          <span
            className={`inline-flex h-8 items-center gap-1.5 rounded-lg border px-2.5 text-xs font-semibold ${
              connected
                ? "border-green-500/30 bg-green-500/10 text-green-400"
                : "border-red-500/30 bg-red-500/10 text-red-400"
            }`}
          >
            {connected ? <Wifi className="size-3.5" /> : <WifiOff className="size-3.5" />}
            <span className="hidden sm:inline">
              {connected ? t("common.connected") : t("common.disconnected")}
            </span>
          </span>
          {appMode !== "presentation" ? (
          <span className="hidden h-8 items-center rounded-lg border border-border bg-background/70 px-2.5 text-xs font-mono text-muted-foreground md:inline-flex">
            {t("shell.mode")}:
            <strong className="ml-1 text-foreground">{state?.mode ?? "…"}</strong>
          </span>
          ) : null}
          {appMode ? (
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-8 gap-2"
              data-switch-app-mode
              onClick={() => chooseMode(appMode === "presentation" ? "match" : "presentation")}
            >
              {appMode === "presentation" ? <Trophy className="size-4" /> : <Presentation className="size-4" />}
              <span className="hidden sm:inline">
                {appMode === "presentation" ? t("shell.toMatch") : t("shell.toPresentation")}
              </span>
            </Button>
          ) : null}
          <FeatureRequestButton />
          <Button
            type="button"
            size="sm"
            variant="secondary"
            className="h-8 gap-2"
            onClick={() => void focusDisplayWindow()}
          >
            <MonitorUp className="size-4" />
            <span className="hidden sm:inline">{t("shell.openDisplay")}</span>
          </Button>
        </div>
      </header>

      {appMode === null ? (
        <StartupModeChooser onChoose={chooseMode} />
      ) : appMode === "presentation" ? (
        <PresentationPanel />
      ) : (
      <>
      <div className="shrink-0">
        <CrashRecoveryBanner />
      </div>

      <Tabs value={activeTab} onValueChange={setActiveTab} className="flex min-h-0 flex-1 flex-col">
        <div className="flex shrink-0 flex-wrap items-center justify-between gap-2">
          <TabsList className="h-auto max-w-full overflow-x-auto rounded-xl border border-border/70 bg-card/70 p-1">
            <TabsTrigger value="match" className="h-10 gap-2 px-3 sm:px-4">
              <Radio className="size-4" />
              {t("shell.tabMatch")}
            </TabsTrigger>
            {interfaceProfile.tabs.includes("setup") && (
            <TabsTrigger value="setup" className="h-10 gap-2 px-3 sm:px-4">
              <Settings2 className="size-4" />
              {t("shell.tabSetup")}
            </TabsTrigger>
            )}
            {interfaceProfile.tabs.includes("media") && (
            <TabsTrigger value="media" className="h-10 gap-2 px-3 sm:px-4">
              <Images className="size-4" />
              {t("shell.tabMedia")}
            </TabsTrigger>
            )}
            {interfaceProfile.tabs.includes("reports") && (
            <TabsTrigger value="reports" className="h-10 gap-2 px-3 sm:px-4">
              <FileBarChart className="size-4" />
              {t("shell.tabReports")}
            </TabsTrigger>
            )}
            {interfaceProfile.tabs.includes("livestream") && (
            <TabsTrigger value="livestream" className="h-10 gap-2 px-3 sm:px-4">
              <Video className="size-4" />
              {t("shell.tabLivestream")}
            </TabsTrigger>
            )}
          </TabsList>
          <div className="flex items-center gap-2">
            <InterfaceProfileControl
              raw={settings?.interfaceProfilesJson}
              onSaved={reloadSettings}
              onPreview={setDraftProfile}
            />
            <Button
              type="button"
              size="sm"
              className="h-10 gap-2 px-3 sm:px-4"
              onClick={() => setNewMatchOpen(true)}
            >
              <Plus className="size-4" />
              {t("shell.startNewMatch")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="outline"
              className="h-10 gap-2 border-destructive/30 px-3 text-muted-foreground hover:bg-destructive/15 hover:text-foreground"
              disabled={!state?.matchId || !isFullMatch(match) || !!match.closedAt}
              onClick={() => {
              if (!isFullMatch(match) || match.closedAt) {
                toast({ title: t("shell.stopMatchNone"), variant: "error" });
                return;
              }
              if (
                !confirm(
                  t("shell.stopMatchConfirm", {
                    home: match.homeTeam.name,
                    away: match.awayTeam.name,
                  }),
                )
              ) {
                return;
              }
              void (async () => {
                const res = await fetch(`/api/matches/${match.id}`, {
                  method: "PATCH",
                  headers: { "Content-Type": "application/json" },
                  body: JSON.stringify({ closedAt: new Date().toISOString() }),
                });
                if (!res.ok) {
                  toast({
                    title: t("shell.stopMatchFailed"),
                    description: await res.text(),
                    variant: "error",
                  });
                  return;
                }
                await reloadMatch();
                toast({ title: t("shell.stopMatchDone"), variant: "success" });
              })();
              }}
            >
              <Square className="size-3.5" />
              <span className="hidden sm:inline">{t("shell.stopMatch")}</span>
            </Button>
          </div>
        </div>

        <TabsContent value="match" forceMount className="min-h-0 overflow-hidden">
          {interfaceProfile.panels.length === 0 ? (
            <p className="m-4 text-sm text-muted-foreground">{t("shell.profileEmptyLive")}</p>
          ) : (
          <MatchTabGrid
            panels={Object.fromEntries(
              Object.entries({
              music: <MusicPanel player={musicPlayer} />,
              timer: <TimerPanel />,
              display: <DisplayControlPanel activeMatch={isFullMatch(match) ? match : null} />,
              "sponsor-hud": <SponsorPhaseHud match={isFullMatch(match) ? match : null} />,
              "sponsor-overview": <SponsorLiveOverview activeMatch={isFullMatch(match) ? match : null} />,
              "sponsor-timeline": <SponsorTimelinePreview match={isFullMatch(match) ? match : null} />,
              ...(isFullMatch(match)
                ? ({ "player-intro": <PlayerIntroLauncher match={match} /> } as const)
                : {}),
              external: <ExternalCapturePanel />,
              preview: <LivePreviewPanel embedInControl active={activeTab === "match"} />,
              "match-live": <MatchLivePanel />,
              "event-log": <EventLog match={isFullMatch(match) ? match : null} />,
              "match-info": <MatchInfoCard match={isFullMatch(match) ? match : null} />,
              livestream: (
                <LivestreamLivePanel
                  active={activeTab === "match"}
                  onOpenStudio={() => {
                    if (interfaceProfile.tabs.includes("livestream")) setActiveTab("livestream");
                  }}
                />
              ),
              }).filter(([id]) => interfaceProfile.panels.includes(id as (typeof interfaceProfile.panels)[number])),
            )}
          />
          )}
        </TabsContent>

        <TabsContent value="setup" className="min-h-0 overflow-y-auto">
          <SetupPanel />
        </TabsContent>

        <TabsContent value="media" className="min-h-0 overflow-y-auto">
          <MediaPanel />
        </TabsContent>

        <TabsContent value="reports" className="min-h-0 overflow-y-auto">
          <ProofOfPlayPanel />
        </TabsContent>

        <TabsContent value="livestream" forceMount className="flex min-h-0 flex-1 flex-col overflow-hidden">
          <LivestreamStudio active={activeTab === "livestream"} />
        </TabsContent>
      </Tabs>

      <GoalScorerOverlay match={isFullMatch(match) ? match : null} />
      </>
      )}

      {newMatchOpen && teams && (
        <MatchDialog
          quickStart
          teams={teams}
          homeTeam={homeTeam}
          onClose={() => setNewMatchOpen(false)}
          onSaved={(created, start) => {
            void (async () => {
              setNewMatchOpen(false);
              if (!created?.id) return;
              if (!start?.activate) {
                setActiveTab("setup");
                toast({ title: t("shell.newMatchCreatedOnly"), variant: "success" });
                return;
              }
              const sponsorsOk =
                !!start.sponsorRotation && isFeatureAllowed("automatic_sponsor_rotation");
              await sendCommand({ type: "match:setActive", matchId: created.id });
              await sendCommand({ type: "match:setStatus", status: "PREMATCH" });
              await sendCommand({
                type: "display:setMode",
                mode: sponsorsOk ? "SPONSOR_ROTATION" : "MATCH",
                meta: { persistSponsorPreference: true },
              });
              setActiveTab("match");
              toast({
                title: sponsorsOk
                  ? t("shell.newMatchStartedWithSponsors")
                  : t("shell.newMatchStarted"),
                variant: "success",
              });
            })();
          }}
        />
      )}
    </main>
    </LicenseActivationGate>
  );
}

function MatchInfoCard({ match }: { match: Match | null }) {
  const { t } = useTranslation();
  if (!match) {
    return (
      <div className="rounded-xl border border-border bg-card p-6 text-sm text-muted-foreground">
        {t("shell.activateMatchHint")}
      </div>
    );
  }
  return (
    <div className="flex flex-col gap-4 rounded-xl border border-border bg-card p-6">
      <div className="text-xs uppercase tracking-widest text-muted-foreground">
        {t("shell.matchInfoTitle")}
      </div>
      <p className="text-sm text-foreground">
        {match.homeTeam.name} vs {match.awayTeam.name}
      </p>
      <p className="text-xs text-muted-foreground">
        {t("shell.matchInfoPhaseHint")}{" "}
        <span className="font-mono text-foreground">{tMatchStatus(t, match.status, match.sport)}</span>
      </p>
      <div className="border-t border-border pt-2 text-xs text-muted-foreground">
        Match ID: <span className="font-mono">{match.id.slice(0, 8)}</span>
        <br />
        Created: {new Date(match.createdAt).toLocaleString()}
      </div>
      <div className="flex gap-2 border-t border-border pt-2">
        <button
          type="button"
          onClick={() => void exportMatch(match.id, "json")}
          className="inline-flex h-9 flex-1 items-center justify-center rounded-lg border border-input px-3 text-sm hover:bg-secondary"
        >
          {t("shell.exportJson")}
        </button>
        <button
          type="button"
          onClick={() => void exportMatch(match.id, "html")}
          className="inline-flex h-9 flex-1 items-center justify-center rounded-lg border border-input px-3 text-sm hover:bg-secondary"
        >
          {t("shell.exportHtml")}
        </button>
      </div>
    </div>
  );
}
