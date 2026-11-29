"use client";

import type { CSSProperties } from "react";
import { motion } from "framer-motion";
import { StableClockText } from "@/components/stable-clock-text";
import { FitText } from "@/components/fit-text";
import type { Match } from "@/lib/types";
import { mediaUrl } from "@/lib/media-url";
import { type ResolvedScoreboardTheme, mergeScoreboardTheme, scoreboardSurfaceBackgroundPath } from "@/lib/scoreboard-theme";
import type { LayoutElement } from "@/lib/scoreboard-elements";
import { formatSportClock, getSportProfile } from "@/lib/sports";
import { ExtraElement, elementBoxStyle, elementInnerStyle, themeTextShadow } from "./layout-elements";
import { TeamLogo } from "./scoreboard-strip";
import { ShotClockReadout, SportMatchMeta, SportTeamExtras, useShotClockOff } from "./sport-score-extras";

/**
 * Volledig scherm tijdens de match zonder sponsorpaneel: thuis, klok en uit
 * en alles wat de club erbij zette, als elementen in laagvolgorde (theme.elements.full).
 */
export function MatchScoreboardFull({
  match,
  elapsed,
  running,
  period,
  addedTime = 0,
  shotClock = 0,
  theme: themeProp,
  instant = false,
}: {
  match: Match;
  elapsed: number;
  running: boolean;
  period: string;
  addedTime?: number;
  shotClock?: number;
  theme?: ResolvedScoreboardTheme;
  /**
   * Meteen op volle sterkte verschijnen in plaats van in te faden. Voor wie een scorebord met
   * mediavak opvolgt: dat vak verdwijnt in één keer, en een infade liet dan eerst zwart zien.
   */
  instant?: boolean;
}) {
  const theme = themeProp ?? mergeScoreboardTheme(null);
  const shotOff = useShotClockOff();
  const showShot = getSportProfile(match.sport).shotClockPresets.length > 0 && !shotOff;
  const backgroundSrc = mediaUrl(scoreboardSurfaceBackgroundPath(theme, "full"));

  return (
    <motion.div
      initial={instant ? false : { opacity: 0 }}
      animate={{ opacity: 1 }}
      exit={{ opacity: 0 }}
      transition={{ duration: 0.35 }}
      className="absolute inset-0"
      style={{
        fontFamily: theme.fontFamily,
        background: theme.contentAreaBg,
      }}
    >
      {backgroundSrc ? (
        <img
          src={backgroundSrc}
          alt=""
          className="pointer-events-none absolute inset-0 z-0 h-full w-full object-cover"
        />
      ) : null}
      <div
        className="pointer-events-none absolute inset-0 z-[1]"
        style={{
          background: `
            radial-gradient(ellipse 55% 70% at 18% 50%, ${match.homeTeam.primaryColor}${theme.fullTeamRadialAlphaHex} 0%, transparent 65%),
            radial-gradient(ellipse 55% 70% at 82% 50%, ${match.awayTeam.primaryColor}${theme.fullTeamRadialAlphaHex} 0%, transparent 65%)`,
        }}
      />
      {theme.elements.full.map((element, index) => {
        if (element.hidden) return null;
        const box = elementBoxStyle(element, index);
        const inner = elementInnerStyle(element);
        const side = element.side === "away" ? "away" : "home";
        switch (element.type) {
          case "teamLogo":
            return (
              <TeamSide
                key={element.id}
                team={side === "away" ? match.awayTeam : match.homeTeam}
                match={match}
                side={side}
                theme={theme}
                element={element}
                style={box}
                inner={inner}
              />
            );
          case "teamScore":
            return (
              <TeamScore
                key={element.id}
                score={side === "away" ? match.awayScore : match.homeScore}
                match={match}
                side={side}
                theme={theme}
                element={element}
                style={box}
                inner={inner}
              />
            );
          case "clock":
            return (
              <CenterBlock
                key={element.id}
                match={match}
                elapsed={elapsed}
                running={running}
                period={period}
                addedTime={addedTime}
                shotClock={shotClock}
                theme={theme}
                element={element}
                style={box}
                inner={inner}
              />
            );
          case "shotClock":
            if (!showShot) return null;
            return (
              <div
                key={element.id}
                className="absolute box-border overflow-hidden"
                style={{ ...box, containerType: "size" }}
              >
                <ShotClockReadout seconds={shotClock} fontSize="min(72cqh, 78cqw)" />
              </div>
            );
          case "media":
            return null;
          default:
            return (
              <ExtraElement
                key={element.id}
                element={element}
                index={index}
                match={match}
                period={period}
                theme={theme}
              />
            );
        }
      })}
    </motion.div>
  );
}

function TeamSide({
  team,
  match,
  side,
  theme,
  element,
  style,
  inner,
}: {
  team: Match["homeTeam"];
  match: Match;
  side: "home" | "away";
  theme: ResolvedScoreboardTheme;
  element: LayoutElement;
  style: CSSProperties;
  inner: CSSProperties | undefined;
}) {
  const nameEl = theme.fullShowTeamNames ? (
    <div
      className={`max-w-full shrink-0 px-[4cqw] text-center font-bold leading-tight ${theme.fullTeamNameUppercase ? "uppercase tracking-wide" : ""}`}
      style={{
        fontSize: `min(${theme.fullTeamNamePx}px, 14cqh, 12cqw)`,
        color: element.style?.color ?? theme.teamNameColor,
        textShadow: themeTextShadow(theme, "0 4px 24px rgba(0,0,0,0.45)"),
      }}
    >
      <span className="line-clamp-3">{team.shortName || team.name}</span>
    </div>
  ) : null;
  const logoEl = theme.showLogos ? (
    <TeamLogo
      team={team}
      trim={theme.trimLogos}
      style={{
        width: "min(86cqw, 78cqh)",
        height: "min(86cqw, 78cqh)",
        maxWidth: "100%",
        maxHeight: theme.fullShowTeamNames ? "72%" : "92%",
        flexShrink: 1,
        minHeight: 0,
      }}
    />
  ) : null;
  const nameFirst =
    theme.fullTeamStackOrder === "name-logo-score" || theme.fullTeamStackOrder === "score-name-logo";
  const stack = nameFirst ? [nameEl, logoEl] : [logoEl, nameEl];

  return (
    <div className="absolute box-border overflow-hidden" style={{ ...style, containerType: "size" }}>
      <div
        className="flex h-full w-full flex-col items-center justify-center min-w-0"
        style={{ gap: `${Math.min(theme.fullTeamStackGapPx, 10)}cqh`, ...inner }}
      >
        {stack}
        {!theme.showScores ? (
          <div className="w-full min-w-0 shrink-0">
            <SportTeamExtras match={match} side={side} compact />
          </div>
        ) : null}
      </div>
    </div>
  );
}

function TeamScore({
  score,
  match,
  side,
  theme,
  element,
  style,
  inner,
}: {
  score: number;
  match: Match;
  side: "home" | "away";
  theme: ResolvedScoreboardTheme;
  element: LayoutElement;
  style: CSSProperties;
  inner: CSSProperties | undefined;
}) {
  if (!theme.showScores) return null;
  return (
    <div className="absolute box-border overflow-hidden" style={{ ...style, containerType: "size" }} data-fit-box>
      <div
        className="flex h-full w-full flex-col items-center justify-center gap-[6cqh] px-[4cqw] py-[4cqh]"
        style={inner}
      >
        <FitText
          as="div"
          boost={element.style?.fontScale ?? 1}
          className="shrink-0 font-black tabular-nums leading-none"
          style={{
            fontSize: `min(${theme.fullScorePx}px, 72cqh, 70cqw)`,
            color: element.style?.color ?? theme.scoreColor,
            ...(theme.plainDigits ? { fontVariantNumeric: "normal", fontFeatureSettings: "normal" } : {}),
            textShadow: themeTextShadow(theme, "0 8px 40px rgba(0,0,0,0.55)"),
          }}
        >
          {score}
        </FitText>
        <div className="w-full min-w-0 shrink-0">
          <SportTeamExtras match={match} side={side} compact />
        </div>
      </div>
    </div>
  );
}

function CenterBlock({
  match,
  elapsed,
  running,
  period,
  addedTime,
  shotClock,
  theme,
  element,
  style,
  inner,
}: {
  match: Match;
  elapsed: number;
  running: boolean;
  period: string;
  addedTime: number;
  shotClock: number;
  theme: ResolvedScoreboardTheme;
  element: LayoutElement;
  style: CSSProperties;
  inner: CSSProperties | undefined;
}) {
  const accent = running ? theme.timerRunningColor : theme.timerPausedColor;
  return (
    <div
      className="absolute box-border overflow-hidden"
      style={{ ...style, containerType: "size" }}
      data-fit-box
    >
      <div
        className="flex h-full w-full flex-col items-center justify-center min-w-0"
        style={{ gap: `${Math.min(theme.fullCenterStackGapPx, 10)}cqh`, ...inner }}
      >
        {theme.fullShowPeriod && (
          <div
            className="uppercase leading-none tracking-[0.35em] text-white/55"
            style={{ fontSize: `min(${theme.fullPeriodPx}px, 14cqh, 10cqw)` }}
          >
            {period}
          </div>
        )}
        {theme.showClock ? (
          <div className="flex items-end justify-center gap-4">
            <StableClockText
              digitEm={theme.clockDigitEm}
              plainDigits={theme.plainDigits}
              fitBoost={element.style?.fontScale ?? 1}
              value={formatSportClock(match.sport, elapsed)}
              className="font-black leading-none"
              style={{
                fontSize: `min(${theme.fullTimerPx}px, 48cqh, 36cqw)`,
                color: element.style?.color ?? accent,
                textShadow: themeTextShadow(theme, "0 6px 36px rgba(0,0,0,0.5)"),
                opacity: running ? 1 : 0.82,
              }}
            />
            {theme.fullShowAddedTime && addedTime > 0 ? (
              <div
                className="mb-1 rounded-md px-4 py-2 font-black tabular-nums"
                style={{
                  fontSize: `min(${Math.max(18, theme.fullTimerPx * 0.27)}px, 16cqh, 12cqw)`,
                  background: accent,
                  color: "#0a0a0a",
                }}
              >
                +{addedTime}
              </div>
            ) : null}
          </div>
        ) : null}
        <SportMatchMeta match={match} shotClock={shotClock} />
      </div>
    </div>
  );
}
