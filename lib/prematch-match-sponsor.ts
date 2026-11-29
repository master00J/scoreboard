import type { Match } from "./types";

/** Duur vóór kickoffAt waarin de matchsponsor automatisch fullscreen wordt getoond. */
export const PREMATCH_MATCH_SPONSOR_LEAD_MS = 5 * 60 * 1000;

type PrematchMatchPick =
  | (Pick<Match, "status" | "kickoffAt"> & { matchSponsorMediaId?: string | null })
  | null
  | undefined;

/**
 * Met een matchsponsor en een geplande aftrap horen de laatste minuten vóór de aftrap aan de
 * matchsponsor: het sponsorrooster "voor wedstrijd" stopt dan zoveel seconden eerder.
 */
export function prematchMatchSponsorReservedSec(
  match: { kickoffAt?: string | Date | null; matchSponsorMediaId?: string | null } | null | undefined,
): number {
  if (!match?.kickoffAt || !match.matchSponsorMediaId) return 0;
  if (Number.isNaN(new Date(match.kickoffAt).getTime())) return 0;
  return PREMATCH_MATCH_SPONSOR_LEAD_MS / 1000;
}

export function isPrematchMatchSponsorWindow(match: PrematchMatchPick, nowMs: number): boolean {
  if (!match?.kickoffAt || !match.matchSponsorMediaId) return false;
  if (match.status !== "SETUP" && match.status !== "PREMATCH") return false;
  const ko = new Date(match.kickoffAt).getTime();
  if (Number.isNaN(ko)) return false;
  const start = ko - PREMATCH_MATCH_SPONSOR_LEAD_MS;
  return nowMs >= start && nowMs < ko;
}
