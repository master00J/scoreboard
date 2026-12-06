import { describe, expect, it } from "vitest";
import { computePrematchSpreadTiming } from "./prematch-spread-timing";
import { isPrematchMatchSponsorWindow, normalizePrematchAnnouncerSec, prematchRosterEndOffsetSec } from "./prematch-match-sponsor";
import { prematchSpreadTimelineSeconds } from "./sponsor-distribution";
import type { Sponsor } from "./types";

const sponsors: Sponsor[] = [
  {
    id: "s1",
    name: "Test",
    active: true,
    prematchSeconds: 120,
    halftimeSeconds: 0,
    postmatchSeconds: 0,
    matchSeconds: 0,
    matchFirstHalfSeconds: 0,
    matchSecondHalfSeconds: 0,
    imageDefaultSec: 10,
    media: [],
    createdAt: "",
  },
];

describe("computePrematchSpreadTiming", () => {
  it("ankert venster op kickoff minus H", () => {
    const kickoffAt = "2030-01-01T20:00:00.000Z";
    const match = { kickoffAt, prematchSpreadWindowSec: 1800 };
    const ko = new Date(kickoffAt).getTime();
    const before = computePrematchSpreadTiming(match, sponsors, ko - 31 * 60_000, null);
    expect(before.beforeWindow).toBe(true);
    expect(before.rosterRunning).toBe(false);

    const mid = computePrematchSpreadTiming(match, sponsors, ko - 15 * 60_000, null);
    expect(mid.beforeWindow).toBe(false);
    expect(mid.rosterRunning).toBe(true);
    expect(mid.elapsedSec).toBeCloseTo(15 * 60, 0);

    const after = computePrematchSpreadTiming(match, sponsors, ko + 1000, null);
    expect(after.timelineComplete).toBe(true);
  });

  it("eindigt vóór de minuten van de matchsponsor, maar start op hetzelfde moment", () => {
    const kickoffAt = "2030-01-01T20:00:00.000Z";
    const match = { kickoffAt, prematchSpreadWindowSec: 1800, matchSponsorMediaId: "ms" };
    const ko = new Date(kickoffAt).getTime();
    expect(computePrematchSpreadTiming(match, sponsors, ko - 31 * 60_000, null).beforeWindow).toBe(true);
    const start = computePrematchSpreadTiming(match, sponsors, ko - 29 * 60_000, null);
    expect(start.rosterRunning).toBe(true);
    expect(start.timelineLenSec).toBe(25 * 60);
    expect(start.elapsedSec).toBeCloseTo(60, 0);
    // In de laatste 5 minuten draait het rooster niet meer: die zijn voor de matchsponsor.
    const last = computePrematchSpreadTiming(match, sponsors, ko - 4 * 60_000, null);
    expect(last.rosterRunning).toBe(false);
    expect(last.timelineComplete).toBe(true);
  });

  it("verandert niets zonder matchsponsor of zonder geplande aftrap", () => {
    const kickoffAt = "2030-01-01T20:00:00.000Z";
    const ko = new Date(kickoffAt).getTime();
    const without = computePrematchSpreadTiming({ kickoffAt, prematchSpreadWindowSec: 1800 }, sponsors, ko - 4 * 60_000, null);
    expect(without.rosterRunning).toBe(true);
    expect(without.timelineLenSec).toBe(1800);
    const noKickoff = computePrematchSpreadTiming(
      { kickoffAt: null, prematchSpreadWindowSec: 1800, matchSponsorMediaId: "ms" },
      sponsors,
      ko,
      ko - 60_000,
    );
    expect(noKickoff.timelineLenSec).toBe(1800);
  });
});

describe("omroepertijd vóór de aftrap", () => {
  const kickoffAt = "2030-01-01T20:00:00.000Z";
  const ko = new Date(kickoffAt).getTime();

  it("stopt het rooster 15 min vóór de aftrap en spreidt het over de tijd daarvoor", () => {
    const match = { kickoffAt, prematchSpreadWindowSec: 3600, prematchAnnouncerSec: 900 };
    expect(prematchSpreadTimelineSeconds(match, sponsors)).toBe(45 * 60);
    expect(computePrematchSpreadTiming(match, sponsors, ko - 61 * 60_000, null).beforeWindow).toBe(true);
    const start = computePrematchSpreadTiming(match, sponsors, ko - 59 * 60_000, null);
    expect(start.rosterRunning).toBe(true);
    expect(start.elapsedSec).toBeCloseTo(60, 0);
    expect(computePrematchSpreadTiming(match, sponsors, ko - 16 * 60_000, null).rosterRunning).toBe(true);
    const announcer = computePrematchSpreadTiming(match, sponsors, ko - 14 * 60_000, null);
    expect(announcer.rosterRunning).toBe(false);
    expect(announcer.timelineComplete).toBe(true);
  });

  it("laat de matchsponsor zijn laatste minuten houden binnen de omroepertijd", () => {
    const match = {
      kickoffAt,
      status: "PREMATCH",
      prematchSpreadWindowSec: 3600,
      prematchAnnouncerSec: 900,
      matchSponsorMediaId: "ms",
    };
    expect(prematchRosterEndOffsetSec(match)).toBe(900);
    expect(computePrematchSpreadTiming(match, sponsors, ko - 10 * 60_000, null).rosterRunning).toBe(false);
    expect(isPrematchMatchSponsorWindow(match, ko - 10 * 60_000)).toBe(false);
    expect(isPrematchMatchSponsorWindow(match, ko - 4 * 60_000)).toBe(true);
    // Een omroepertijd korter dan die van de matchsponsor verandert niets.
    expect(prematchRosterEndOffsetSec({ ...match, prematchAnnouncerSec: 120 })).toBe(300);
  });

  it("verandert niets zonder omroepertijd of zonder geplande aftrap", () => {
    expect(prematchRosterEndOffsetSec({ kickoffAt, prematchAnnouncerSec: 0 })).toBe(0);
    expect(prematchRosterEndOffsetSec({ kickoffAt: null, prematchAnnouncerSec: 900 })).toBe(0);
    expect(prematchSpreadTimelineSeconds({ kickoffAt: null, prematchSpreadWindowSec: 3600, prematchAnnouncerSec: 900 }, sponsors)).toBe(3600);
    expect(normalizePrematchAnnouncerSec(-5)).toBe(0);
    expect(normalizePrematchAnnouncerSec("900")).toBe(0);
    expect(normalizePrematchAnnouncerSec(99_999)).toBe(7200);
  });
});
