"use client";

import type { CSSProperties, ReactNode } from "react";
import { motion } from "framer-motion";
import type { Match } from "@/lib/types";
import { DisplayMediaStage } from "@/components/display-media-stage";
import { StableClockText } from "@/components/stable-clock-text";
import { formatSportClock, getSportProfile } from "@/lib/sports";
import { mediaUrl } from "@/lib/media-url";
import { useTrimmedLogo } from "@/components/use-trimmed-logo";
import {
  frameGradientCss,
  mergeScoreboardTheme,
  scoreboardSurfaceBackgroundPath,
  type ResolvedScoreboardTheme,
} from "@/lib/scoreboard-theme";
import { ShotClockReadout, SportMatchMeta, SportTeamExtras, useShotClockOff } from "./sport-score-extras";

export function ScoreboardStrip({
  match,
  elapsed,
  running,
  addedTime = 0,
  period,
  shotClock = 0,
  theme: themeProp,
  placement = "bottom",
}: {
  match: Match;
  elapsed: number;
  running: boolean;
  addedTime?: number;
  period?: string;
  shotClock?: number;
  theme?: ResolvedScoreboardTheme;
  placement?: "top" | "bottom";
}) {
  const theme = themeProp ?? mergeScoreboardTheme(null);
  const accent = running ? theme.timerRunningColor : theme.timerPausedColor;
  const shotOff = useShotClockOff();
  const showShot = getSportProfile(match.sport).shotClockPresets.length > 0 && !shotOff;
  const extrasPx = Math.max(30, Math.round(theme.stripScorePx * 0.32));
  const offscreen = placement === "top" ? -theme.stripHeightPx : theme.stripHeightPx;
  const frameSrc = mediaUrl(scoreboardSurfaceBackgroundPath(theme, "sponsor"));
  return (
    <motion.div
      key={`scoreboard-strip-${placement}`}
      initial={{ y: offscreen, opacity: 0 }}
      animate={{ y: 0, opacity: 1 }}
      exit={{ y: offscreen, opacity: 0 }}
      transition={{ duration: 0.45, ease: "easeOut" }}
      className={placement === "top" ? "absolute left-0 right-0 top-0" : "absolute left-0 right-0 bottom-0"}
      style={{ height: theme.stripHeightPx, fontFamily: theme.fontFamily }}
    >
      <div className="absolute inset-0" style={{ background: frameGradientCss(theme) }} />
      {frameSrc ? (
        <img
          src={frameSrc}
          alt=""
          className="pointer-events-none absolute inset-0 h-full w-full object-cover"
        />
      ) : null}
      <div
        className={placement === "top" ? "absolute inset-x-0 bottom-0 h-[6px]" : "absolute inset-x-0 top-0 h-[6px]"}
        style={{
          background: `linear-gradient(90deg, ${match.homeTeam.primaryColor} 0%, ${match.homeTeam.primaryColor} 50%, ${match.awayTeam.primaryColor} 50%, ${match.awayTeam.primaryColor} 100%)`,
        }}
      />
      <div className="relative h-full flex items-center px-10">
        <div className="flex items-center gap-5 flex-1 min-w-0">
          {theme.showLogos ? <TeamLogo team={match.homeTeam} size={theme.stripLogoPx} /> : null}
          {theme.fullShowTeamNames ? (
            <div
              className={`font-black leading-none truncate ${theme.fullTeamNameUppercase ? "uppercase" : ""}`}
              style={{ fontSize: theme.stripPeriodPx + 8, color: theme.teamNameColor }}
            >
              {match.homeTeam.shortName || match.homeTeam.name}
            </div>
          ) : null}
          <SportTeamExtras match={match} side="home" fontSize={extrasPx} />
        </div>
        <div className="flex items-center gap-8 px-8 shrink-0">
          {theme.showScores ? (
            <div
              className="font-black tabular-nums leading-none"
              style={{ fontSize: theme.stripScorePx, color: theme.scoreColor }}
            >
              {match.homeScore}
            </div>
          ) : null}
          <div className="flex flex-col items-center gap-1">
            {theme.fullShowPeriod ? (
              <div
                className="uppercase tracking-widest text-white/50"
                style={{ fontSize: theme.stripPeriodPx }}
              >
                {period ?? "LIVE"}
              </div>
            ) : null}
            {theme.showClock ? (
              <StableClockText
                value={formatSportClock(match.sport, elapsed)}
                className="font-black leading-none"
                style={{ fontSize: theme.stripTimerPx, color: accent }}
              />
            ) : null}
            {theme.showClock && theme.fullShowAddedTime && addedTime > 0 && (
              <div
                className="rounded-md px-3 py-1 font-bold tabular-nums"
                style={{
                  fontSize: Math.max(14, theme.stripPeriodPx),
                  background: accent,
                  color: "#0a0a0a",
                }}
              >
                +{addedTime}
              </div>
            )}
            <SportMatchMeta match={match} shotClock={shotClock} />
          </div>
          {showShot ? (
            <div className="shrink-0" style={{ width: Math.round(theme.stripTimerPx * 2.3), height: "86%" }}>
              <ShotClockReadout seconds={shotClock} fontSize={Math.round(theme.stripTimerPx * 0.92)} />
            </div>
          ) : null}
          {theme.showScores ? (
            <div
              className="font-black tabular-nums leading-none"
              style={{ fontSize: theme.stripScorePx, color: theme.scoreColor }}
            >
              {match.awayScore}
            </div>
          ) : null}
        </div>
        <div className="flex items-center gap-5 flex-1 justify-end min-w-0">
          <SportTeamExtras match={match} side="away" fontSize={extrasPx} />
          {theme.fullShowTeamNames ? (
            <div
              className={`font-black leading-none truncate ${theme.fullTeamNameUppercase ? "uppercase" : ""}`}
              style={{ fontSize: theme.stripPeriodPx + 8, color: theme.teamNameColor }}
            >
              {match.awayTeam.shortName || match.awayTeam.name}
            </div>
          ) : null}
          {theme.showLogos ? <TeamLogo team={match.awayTeam} size={theme.stripLogoPx} /> : null}
        </div>
      </div>
    </motion.div>
  );
}

/** Onderstrip + content erboven (sponsors / leeg vlak). */
export function StripScoreboardLayout({
  match,
  elapsed,
  running,
  period,
  addedTime = 0,
  shotClock = 0,
  theme: themeProp,
  children,
}: {
  match: Match;
  elapsed: number;
  running: boolean;
  period: string;
  addedTime?: number;
  shotClock?: number;
  theme?: ResolvedScoreboardTheme;
  children?: ReactNode;
}) {
  const theme = themeProp ?? mergeScoreboardTheme(null);
  return (
    <div className="absolute inset-0" style={{ fontFamily: theme.fontFamily }}>
      <div
        className="absolute inset-0 overflow-hidden"
        style={{ background: theme.contentAreaBg }}
      >
        <DisplayMediaStage>{children}</DisplayMediaStage>
      </div>
      <ScoreboardStrip
        match={match}
        elapsed={elapsed}
        running={running}
        period={period}
        addedTime={addedTime}
        shotClock={shotClock}
        theme={theme}
      />
    </div>
  );
}

export function TeamLogo({
  team,
  size,
  className,
  style,
  trim = false,
}: {
  team: { logoPath: string | null; primaryColor: string; shortName: string };
  size?: number;
  className?: string;
  style?: CSSProperties;
  /** Doorzichtige rand rond het logo wegsnijden, zodat het logo zijn vak vult (thema "trimLogos"). */
  trim?: boolean;
}) {
  const src = team.logoPath ? mediaUrl(team.logoPath) : "";
  const viewBox = useTrimmedLogo(src, trim);
  const box = size != null ? { width: size, height: size } : undefined;
  const fit: CSSProperties = { minWidth: 0, minHeight: 0, flexShrink: 1 };
  if (team.logoPath) {
    return (
      <img
        src={src}
        alt=""
        width={size}
        height={size}
        className={className}
        style={{
          ...box,
          objectFit: "contain",
          ...fit,
          ...style,
          ...(viewBox ? ({ objectViewBox: viewBox } as CSSProperties) : {}),
        }}
      />
    );
  }
  return (
    <div
      className={`flex items-center justify-center rounded-full font-black text-white ${className ?? ""}`}
      style={{
        ...box,
        ...fit,
        background: team.primaryColor,
        // De tekst schaalt mee met de cirkel zoals die werkelijk uitvalt: de indeling kan hem kleiner
        // maken dan `size` (smalle L-balk) of de maat helemaal zelf bepalen (vrije indeling).
        // ("40%" was 40% van de lettergrootte van de ouder en gaf een onleesbaar klein opschrift.)
        containerType: "size",
        // Met een vaste maat blijft het een cirkel, ook als de indeling de breedte op "auto" zet.
        ...(size != null ? { aspectRatio: "1 / 1" } : null),
        ...style,
      }}
    >
      <span style={{ fontSize: "40cqmin", lineHeight: 1 }}>{team.shortName.slice(0, 2)}</span>
    </div>
  );
}
