"use client";

import { useMemo, useEffect, useRef, useState, type Dispatch, type SetStateAction } from "react";
import { useTranslation } from "react-i18next";
import { Button } from "@/components/ui/button";
import {
  Dialog,
  DialogContent,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogTitle,
} from "@/components/ui/dialog";
import { useDisplayStore } from "@/lib/store";
import { sendCommand } from "@/lib/use-socket";
import { playerIntroIntervalSec } from "@/lib/operator-guards";
import { displayModeToResume, programmedDisplayMode } from "@/lib/live-cycle-settings";
import { useLicenseFeatures } from "@/lib/use-license-features";
import { toast } from "@/components/ui/toast";
import { getSportProfile } from "@/lib/sports";
import { fieldLineupFromIntroOrders } from "@/lib/intro-lineup-sync";
import { isLastIntroPlayer, playerIntroStep } from "@/lib/player-intro-step";
import type { Match, Player, Team } from "@/lib/types";

export function PlayerIntroLauncher({ match }: { match: Match | null }) {
  const { t } = useTranslation();
  const state = useDisplayStore((s) => s.state);
  const [autoAdvance, setAutoAdvance] = useState(false);
  const [intervalSec, setIntervalSec] = useState(3);
  const [selectedTeamId, setSelectedTeamId] = useState<string | null>(null);
  const [orderDialogOpen, setOrderDialogOpen] = useState(false);
  /**
   * Ploeg die klaarstaat: "Toon intro" zet de opstelling klaar zonder iets op het scherm te
   * zetten. Pas "Start" stuurt de eerste speler naar het scherm.
   */
  const [readyTeamId, setReadyTeamId] = useState<string | null>(null);
  const [introOrders, setIntroOrders] = useState<Record<string, string[]>>({});
  const { isFeatureAllowed } = useLicenseFeatures();
  /** Modus van het scherm vóór de intro: daar gaat het na de laatste speler naartoe terug. */
  const resumeModeRef = useRef<"IDLE" | "MATCH" | "SPONSOR_ROTATION" | null>(null);

  function programmedMode() {
    return programmedDisplayMode({
      matchStatus: match?.status,
      automaticSponsorsAllowed: isFeatureAllowed("automatic_sponsor_rotation"),
      preferSponsorRotation: state?.preferSponsorRotation,
    });
  }

  /** Onthoud waar het scherm stond, tenzij er al een intro loopt (dan staat het al vast). */
  function rememberResumeMode() {
    if (state?.mode === "PLAYER_INTRO" || state?.mode === "TEAM_INTRO") return;
    resumeModeRef.current = displayModeToResume(state?.mode, programmedMode());
  }

  const currentId = state?.activePlayerId ?? null;

  const activeTeam: Team | null = useMemo(() => {
    if (!match) return null;
    if (currentId) {
      const onHome = match.homeTeam.players?.some((p) => p.id === currentId);
      if (onHome) return match.homeTeam;
      const onAway = match.awayTeam.players?.some((p) => p.id === currentId);
      if (onAway) return match.awayTeam;
    }
    return selectedTeamId === match.awayTeamId ? match.awayTeam : match.homeTeam;
  }, [match, currentId, selectedTeamId]);

  useEffect(() => {
    if (!match || !currentId || selectedTeamId !== null) return;
    const onHome = match.homeTeam.players?.some((p) => p.id === currentId);
    setSelectedTeamId(onHome ? match.homeTeamId : match.awayTeamId);
  }, [match, currentId, selectedTeamId]);

  /**
   * De intro-volgorde volgt de opstelling op het veld: verandert die (via "Opstelling veld" of
   * na het opslaan van de intro-volgorde), dan neemt de intro de nieuwe basis over.
   */
  const fieldSeenRef = useRef<Record<string, string>>({});
  useEffect(() => {
    if (!match) return;
    const sides = [
      { team: match.homeTeam, field: match.homeFieldPlayerIds },
      { team: match.awayTeam, field: match.awayFieldPlayerIds },
    ];
    setIntroOrders((prev) => {
      const next = { ...prev };
      for (const { team, field } of sides) {
        const key = JSON.stringify(field ?? []);
        const changed = fieldSeenRef.current[team.id] !== key;
        fieldSeenRef.current[team.id] = key;
        if (changed || !next[team.id]) next[team.id] = defaultIntroOrder(match, team);
      }
      return next;
    });
  }, [match]);

  const players = useMemo(
    () => playersFromOrder(activeTeam, introOrders[activeTeam?.id ?? ""]),
    [activeTeam, introOrders],
  );

  const idx = players.findIndex((p) => p.id === currentId);
  /** Het veld mag even leeg zijn tijdens het typen; de intro loopt dan op het standaardtempo. */
  const advanceEverySec = playerIntroIntervalSec(intervalSec);

  /**
   * Intro afgelopen: terug naar wat er stond vóór de intro (bv. scorebord met sponsors), niet
   * altijd naar alleen het scorebord.
   */
  function finishIntro() {
    setAutoAdvance(false);
    const resume = resumeModeRef.current ?? programmedMode();
    resumeModeRef.current = null;
    sendCommand({ type: "display:setMode", mode: resume });
  }

  /** Automatisch of met Volgende/Vorige: na de laatste speler sluit de intro af. */
  function step(dir: -1 | 1) {
    const next = playerIntroStep(idx, players.length, dir);
    if (!next) return;
    if (next.kind === "end") {
      finishIntro();
      return;
    }
    sendCommand({
      type: "display:setMode",
      mode: "PLAYER_INTRO",
      meta: { activePlayerId: players[next.index]!.id },
    });
  }

  useEffect(() => {
    if (!autoAdvance) return;
    if (state?.mode !== "PLAYER_INTRO") return;
    if (players.length === 0) return;
    const id = setInterval(() => step(1), advanceEverySec * 1000);
    return () => clearInterval(id);
  }, [autoAdvance, advanceEverySec, players, idx, state?.mode]);

  /** Loopt de intro al (ook vanaf een ander paneel), dan staat er niets meer klaar. */
  useEffect(() => {
    if (state?.mode === "PLAYER_INTRO" || state?.mode === "TEAM_INTRO") setReadyTeamId(null);
  }, [state?.mode]);

  if (!match) return null;
  const currentMatch = match;

  function introTeam(teamId: string | null): Team | null {
    if (teamId === currentMatch.homeTeamId) return currentMatch.homeTeam;
    if (teamId === currentMatch.awayTeamId) return currentMatch.awayTeam;
    return null;
  }

  function firstIntroPlayer(team: Team): Player | undefined {
    const order = introOrders[team.id] ?? defaultIntroOrder(currentMatch, team);
    return playersFromOrder(team, order)[0];
  }

  /**
   * Wat links staat in "Intro-volgorde klaarzetten" is de basis: die wordt ook de opstelling op
   * het veld, zodat de wissels de juiste spelers op het veld zien.
   */
  async function saveFieldLineupFromIntro(editedTeamIds: string[]) {
    if (editedTeamIds.length === 0) return;
    const maxFieldPlayers = getSportProfile(currentMatch.sport).fieldPlayers;
    const { patch, skipped } = fieldLineupFromIntroOrders({
      homeTeamId: currentMatch.homeTeamId,
      awayTeamId: currentMatch.awayTeamId,
      homeFieldPlayerIds: currentMatch.homeFieldPlayerIds,
      awayFieldPlayerIds: currentMatch.awayFieldPlayerIds,
      orders: introOrders,
      editedTeamIds,
      maxFieldPlayers,
    });
    for (const skip of skipped) {
      const team = introTeam(skip.teamId);
      toast({
        title: t("playerIntro.fieldLineupSkipped", {
          team: team?.shortName ?? team?.name ?? "",
          count: skip.count,
          n: maxFieldPlayers,
        }),
        variant: "error",
      });
    }
    if (Object.keys(patch).length === 0) return;
    try {
      const res = await fetch(`/api/matches/${currentMatch.id}`, {
        method: "PATCH",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(patch),
      });
      const body = (await res.json().catch(() => ({}))) as { error?: string };
      if (!res.ok) {
        toast({ title: body.error ?? t("media.saveFailed"), variant: "error" });
        return;
      }
      toast({ title: t("playerIntro.fieldLineupSaved"), variant: "success" });
    } catch {
      toast({ title: t("media.saveFailed"), variant: "error" });
    }
  }

  /** Zet de opstelling van deze ploeg klaar; het scherm verandert nog niet. */
  function prepare(side: "home" | "away") {
    const selected = side === "home" ? currentMatch.homeTeam : currentMatch.awayTeam;
    setSelectedTeamId(selected.id);
    setReadyTeamId(selected.id);
  }

  function launch(teamId: string) {
    const selected = introTeam(teamId);
    setReadyTeamId(null);
    if (!selected) return;
    setSelectedTeamId(selected.id);
    const first = firstIntroPlayer(selected);
    rememberResumeMode();
    if (!first) {
      sendCommand({ type: "display:setMode", mode: "TEAM_INTRO" });
      return;
    }
    sendCommand({
      type: "display:setMode",
      mode: "PLAYER_INTRO",
      meta: { activePlayerId: first.id },
    });
  }

  function pickPlayer(p: Player) {
    const teamId =
      p.teamId === currentMatch.homeTeamId ? currentMatch.homeTeamId : currentMatch.awayTeamId;
    setSelectedTeamId(teamId);
    rememberResumeMode();
    sendCommand({
      type: "display:setMode",
      mode: "PLAYER_INTRO",
      meta: { activePlayerId: p.id },
    });
  }

  const readyTeam = introTeam(readyTeamId);
  const readyFirst = readyTeam ? firstIntroPlayer(readyTeam) : undefined;

  return (
    <div className="bg-card border border-border rounded-xl p-6 flex flex-col gap-3">
      <div>
        <h2 className="text-lg font-semibold">{t("playerIntro.title")}</h2>
        <p className="text-xs text-muted-foreground mt-1 leading-relaxed">
          {t("playerIntro.help", { title: t("playerIntro.title") })}
        </p>
        <p className="text-[11px] text-muted-foreground leading-relaxed border-l-2 border-primary/40 pl-2">
          {t("playerIntro.customVisuals")}
        </p>
      </div>
      <div className="grid grid-cols-2 gap-2">
        <Button type="button" onClick={() => prepare("home")}>
          {t("playerIntro.start")}: {currentMatch.homeTeam.shortName ?? currentMatch.homeTeam.name}
        </Button>
        <Button type="button" onClick={() => prepare("away")}>
          {t("playerIntro.start")}: {currentMatch.awayTeam.shortName ?? currentMatch.awayTeam.name}
        </Button>
      </div>
      <Button type="button" variant="outline" onClick={() => setOrderDialogOpen(true)}>
        {t("playerIntro.prepareOrder")}
      </Button>

      {readyTeam && state?.mode !== "PLAYER_INTRO" && (
        <div className="flex flex-col gap-2 rounded-lg border border-primary/50 bg-primary/10 p-3" data-intro-ready>
          <div className="text-sm font-semibold">
            {t("playerIntro.readyTitle", { team: readyTeam.shortName ?? readyTeam.name })}
          </div>
          {readyFirst ? (
            <div className="text-xs">
              {t("playerIntro.readyFirst", {
                player: `#${readyFirst.number} ${readyFirst.firstName} ${readyFirst.lastName}`,
              })}
            </div>
          ) : null}
          <div className="text-[11px] text-muted-foreground leading-snug">{t("playerIntro.readyHelp")}</div>
          <div className="grid grid-cols-[2fr_1fr] gap-2">
            <Button type="button" onClick={() => launch(readyTeam.id)}>
              {t("playerIntro.startNow")}
            </Button>
            <Button type="button" variant="outline" onClick={() => setReadyTeamId(null)}>
              {t("common.cancel")}
            </Button>
          </div>
        </div>
      )}

      {state?.mode === "PLAYER_INTRO" && (
        <>
          <div className="flex flex-wrap items-center justify-between gap-2 border border-border rounded-lg p-2 bg-muted/20">
            <div className="text-[11px] text-muted-foreground leading-snug">
              {t("playerIntro.readyHint")}
            </div>
            <div className="flex gap-2">
            <Button
              type="button"
              size="sm"
              variant={selectedTeamId === currentMatch.homeTeamId ? "default" : "outline"}
              onClick={() => setSelectedTeamId(currentMatch.homeTeamId)}
            >
              {currentMatch.homeTeam.shortName ?? t("common.home")}
            </Button>
            <Button
              type="button"
              size="sm"
              variant={selectedTeamId === currentMatch.awayTeamId ? "default" : "outline"}
              onClick={() => setSelectedTeamId(currentMatch.awayTeamId)}
            >
              {currentMatch.awayTeam.shortName ?? t("common.away")}
            </Button>
            </div>
          </div>

          <div className="text-xs font-medium text-muted-foreground uppercase tracking-wider">
            {t("playerIntro.liveOrder", {
              team: activeTeam?.shortName ?? activeTeam?.name ?? "—",
            })}
          </div>
          <div className="rounded-lg border border-border bg-muted/20 p-3">
            <div className="flex items-center justify-between gap-3">
              <div className="min-w-0">
                <div className="text-xs text-muted-foreground">{t("playerIntro.current")}</div>
                <div className="truncate text-sm font-semibold">
                  {idx >= 0 && players[idx]
                    ? `#${players[idx]!.number} ${players[idx]!.firstName} ${players[idx]!.lastName}`
                    : t("playerIntro.noPlayers")}
                </div>
              </div>
              <div className="min-w-0 text-right">
                <div className="text-xs text-muted-foreground">{t("playerIntro.next")}</div>
                <div className="truncate text-sm font-semibold text-primary">
                  {players[idx + 1] ?? (idx < 0 ? players[0] : null)
                    ? (() => {
                        const p = players[idx + 1] ?? players[0]!;
                        return `#${p.number} ${p.firstName} ${p.lastName}`;
                      })()
                    : t("playerIntro.endOfList")}
                </div>
              </div>
            </div>
            <div className="mt-2 flex flex-wrap gap-1.5">
              {players.map((p, i) => (
                <button
                  key={p.id}
                  type="button"
                  onClick={() => pickPlayer(p)}
                  className={`rounded border px-2 py-1 text-[10px] ${
                    p.id === currentId
                      ? "border-primary bg-primary/20 text-foreground"
                      : i < idx
                        ? "border-border bg-background/40 text-muted-foreground"
                        : "border-border bg-background hover:bg-muted/50"
                  }`}
                >
                  {i + 1}. #{p.number}
                </button>
              ))}
            </div>
          </div>

          <div className="flex items-center justify-between gap-2 pt-1">
            <div className="text-sm tabular-nums">
              <span className="text-muted-foreground">{idx >= 0 ? idx + 1 : "—"}/</span>
              {players.length}
            </div>
            <div className="flex items-center gap-2 text-xs flex-wrap justify-end">
              <label className="flex items-center gap-2 cursor-pointer select-none">
                <input
                  type="checkbox"
                  checked={autoAdvance}
                  onChange={(e) => setAutoAdvance(e.target.checked)}
                />
                {t("playerIntro.auto")}
              </label>
              <input
                type="number"
                value={intervalSec}
                min={1}
                max={30}
                onChange={(e) => setIntervalSec(Number(e.target.value))}
                className="w-14 h-7 rounded bg-background border border-border px-2 text-xs"
              />
              <span>{t("common.seconds")}</span>
            </div>
          </div>
          <div className="grid grid-cols-2 gap-2">
            <Button type="button" variant="outline" disabled={idx === 0} onClick={() => step(-1)}>
              {t("playerIntro.prev")}
            </Button>
            {isLastIntroPlayer(idx, players.length) ? (
              <Button type="button" onClick={() => step(1)} data-intro-finish>
                {t("playerIntro.finishBtn")}
              </Button>
            ) : (
              <Button type="button" variant="outline" onClick={() => step(1)}>
                {t("playerIntro.nextBtn")}
              </Button>
            )}
          </div>
        </>
      )}

      <Button
        type="button"
        variant="secondary"
        size="sm"
        onClick={() => sendCommand({ type: "display:setMode", mode: "TEAM_INTRO" })}
      >
        {t("playerIntro.showTeamIntro")}
      </Button>

      {orderDialogOpen && (
        <IntroOrderDialog
          match={currentMatch}
          orders={introOrders}
          setOrders={setIntroOrders}
          selectedTeamId={selectedTeamId}
          onSelectTeam={setSelectedTeamId}
          onClose={(editedTeamIds) => {
            setOrderDialogOpen(false);
            void saveFieldLineupFromIntro(editedTeamIds);
          }}
        />
      )}
    </div>
  );
}

function IntroOrderDialog({
  match,
  orders,
  setOrders,
  selectedTeamId,
  onSelectTeam,
  onClose,
}: {
  match: Match;
  orders: Record<string, string[]>;
  setOrders: Dispatch<SetStateAction<Record<string, string[]>>>;
  selectedTeamId: string | null;
  onSelectTeam: (id: string) => void;
  onClose: (editedTeamIds: string[]) => void;
}) {
  const { t } = useTranslation();
  const team = selectedTeamId === match.awayTeamId ? match.awayTeam : match.homeTeam;
  const allPlayers = sortedPlayers(team);
  const selectedIds = orders[team.id] ?? defaultIntroOrder(match, team);
  const selectedPlayers = playersFromOrder(team, selectedIds);
  const selectedSet = new Set(selectedIds);
  const available = allPlayers.filter((p) => !selectedSet.has(p.id));
  const [draggingId, setDraggingId] = useState<string | null>(null);
  /** Teams die de operator hier aanpaste; alleen die worden de opstelling op het veld. */
  const editedTeamIdsRef = useRef<Set<string>>(new Set());
  const close = () => onClose([...editedTeamIdsRef.current]);

  function setTeamOrder(ids: string[]) {
    const allowed = new Set(allPlayers.map((p) => p.id));
    const clean = ids.filter((id, i) => allowed.has(id) && ids.indexOf(id) === i);
    editedTeamIdsRef.current.add(team.id);
    setOrders((prev) => ({ ...prev, [team.id]: clean }));
  }

  function move(id: string, dir: -1 | 1) {
    const idx = selectedIds.indexOf(id);
    const nextIdx = idx + dir;
    if (idx < 0 || nextIdx < 0 || nextIdx >= selectedIds.length) return;
    const next = [...selectedIds];
    [next[idx], next[nextIdx]] = [next[nextIdx]!, next[idx]!];
    setTeamOrder(next);
  }

  function moveToIndex(id: string, toIndex: number) {
    const fromIndex = selectedIds.indexOf(id);
    if (fromIndex < 0 || toIndex < 0 || toIndex >= selectedIds.length || fromIndex === toIndex) return;
    const next = [...selectedIds];
    const [moved] = next.splice(fromIndex, 1);
    next.splice(toIndex, 0, moved!);
    setTeamOrder(next);
  }

  return (
    <Dialog
      open
      onOpenChange={(open) => {
        if (!open) close();
      }}
    >
      <DialogContent size="xl">
        <DialogHeader>
          <DialogTitle>{t("playerIntro.orderDialogTitle")}</DialogTitle>
          <DialogDescription>
            {t("playerIntro.orderDialogDesc")} {t("playerIntro.orderDialogLinkHint")}
          </DialogDescription>
        </DialogHeader>

        <div className="flex flex-wrap gap-2 mb-4">
          {[match.homeTeam, match.awayTeam].map((teamOpt) => (
            <Button
              key={teamOpt.id}
              type="button"
              size="sm"
              variant={team.id === teamOpt.id ? "default" : "outline"}
              onClick={() => onSelectTeam(teamOpt.id)}
            >
              {teamOpt.shortName || teamOpt.name}
            </Button>
          ))}
          <Button type="button" size="sm" variant="outline" onClick={() => setTeamOrder(defaultIntroOrder(match, team))}>
            {t("playerIntro.resetBase11")}
          </Button>
          <Button type="button" size="sm" variant="outline" onClick={() => setTeamOrder(allPlayers.slice(0, 11).map((p) => p.id))}>
            {t("playerIntro.first11ByNumber")}
          </Button>
          <Button type="button" size="sm" variant="ghost" onClick={() => setTeamOrder([])}>
            {t("playerIntro.clearOrder")}
          </Button>
        </div>

        <div className="grid grid-cols-1 lg:grid-cols-[1.2fr_1fr] gap-4">
          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 flex items-center justify-between">
              <div className="text-sm font-semibold">
                {t("playerIntro.chosenOrder", { count: selectedPlayers.length })}
              </div>
              <div className="text-[10px] text-muted-foreground">{t("playerIntro.dragHint")}</div>
            </div>
            <div className="flex flex-col gap-1.5">
              {selectedPlayers.map((p, i) => (
                <div
                  key={p.id}
                  draggable
                  onDragStart={(e) => {
                    setDraggingId(p.id);
                    e.dataTransfer.effectAllowed = "move";
                    e.dataTransfer.setData("text/plain", p.id);
                  }}
                  onDragEnd={() => setDraggingId(null)}
                  onDragOver={(e) => {
                    e.preventDefault();
                    e.dataTransfer.dropEffect = "move";
                  }}
                  onDrop={(e) => {
                    e.preventDefault();
                    const id = e.dataTransfer.getData("text/plain") || draggingId;
                    if (id) moveToIndex(id, i);
                    setDraggingId(null);
                  }}
                  className={`flex cursor-grab items-center gap-2 rounded border px-2 py-1.5 active:cursor-grabbing ${
                    draggingId === p.id
                      ? "border-primary bg-primary/15 opacity-70"
                      : "border-border bg-background"
                  }`}
                >
                  <span className="w-6 text-[10px] font-semibold text-muted-foreground">{i + 1}.</span>
                  <span className="w-8 text-[11px] font-black tabular-nums">#{p.number}</span>
                  <span className="min-w-0 flex-1 truncate text-xs">
                    {p.firstName} {p.lastName}
                  </span>
                  <span className="text-[10px] text-muted-foreground">↕</span>
                  <Button type="button" size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => move(p.id, -1)}>
                    ↑
                  </Button>
                  <Button type="button" size="sm" variant="ghost" className="h-6 px-1.5 text-[10px]" onClick={() => move(p.id, 1)}>
                    ↓
                  </Button>
                  <Button
                    type="button"
                    size="sm"
                    variant="ghost"
                    className="h-6 px-1.5 text-[10px]"
                    onClick={() => setTeamOrder(selectedIds.filter((id) => id !== p.id))}
                  >
                    ×
                  </Button>
                </div>
              ))}
              {selectedPlayers.length === 0 && (
                <div className="text-xs text-muted-foreground">{t("playerIntro.noneChosen")}</div>
              )}
            </div>
          </section>

          <section className="rounded-lg border border-border p-3">
            <div className="mb-2 text-sm font-semibold">{t("playerIntro.availablePlayers")}</div>
            <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-1 gap-1.5">
              {available.map((p) => (
                <button
                  key={p.id}
                  type="button"
                  className="flex items-center gap-2 rounded border border-border bg-background px-2 py-1.5 text-left hover:bg-muted/50"
                  onClick={() => setTeamOrder([...selectedIds, p.id])}
                >
                  <span className="w-8 text-[11px] font-black tabular-nums text-muted-foreground">#{p.number}</span>
                  <span className="min-w-0 flex-1 truncate text-xs">
                    {p.firstName} {p.lastName}
                  </span>
                  {(p.lineupVideoPath || p.photoPath) && (
                    <span className="text-[9px] text-primary">
                      {p.lineupVideoPath ? t("media.typeVideo") : t("media.typeImage")}
                    </span>
                  )}
                </button>
              ))}
              {available.length === 0 && (
                <div className="text-xs text-muted-foreground">{t("playerIntro.allInOrder")}</div>
              )}
            </div>
          </section>
        </div>

        <DialogFooter>
          <Button variant="outline" onClick={close}>{t("common.close")}</Button>
        </DialogFooter>
      </DialogContent>
    </Dialog>
  );
}

function sortedPlayers(team: Team | null | undefined): Player[] {
  return [...(team?.players ?? [])]
    .filter((p) => !p.isCoach)
    .sort((a, b) => a.number - b.number);
}

function defaultIntroOrder(match: Match, team: Team): string[] {
  const all = sortedPlayers(team);
  const existing =
    team.id === match.homeTeamId ? match.homeFieldPlayerIds : match.awayFieldPlayerIds;
  if (existing && existing.length > 0) {
    const valid = new Set(all.map((p) => p.id));
    const ordered = existing.filter((id) => valid.has(id));
    if (ordered.length > 0) return ordered.slice(0, 11);
  }
  return all.slice(0, 11).map((p) => p.id);
}

function playersFromOrder(team: Team | null | undefined, order: string[] | undefined): Player[] {
  const all = sortedPlayers(team);
  if (!order || order.length === 0) return [];
  const byId = new Map(all.map((p) => [p.id, p]));
  return order.map((id) => byId.get(id)).filter((p): p is Player => !!p);
}
