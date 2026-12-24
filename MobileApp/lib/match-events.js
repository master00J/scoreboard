/** Wedstrijdacties die de desktop echt kan terugdraaien; een periodewissel of klokcorrectie zou alleen uit het logboek verdwijnen. */
const UNDOABLE = ["GOAL", "POINT", "SCORE_SET", "SET_WON", "SUB", "CARD_GREEN", "CARD_YELLOW", "CARD_RED", "TIMEOUT", "TECHNICAL_TIMEOUT", "FOUL", "SET"];
export const UNDO_LIST_LIMIT = 20;

/** Bij sets draait de desktop alleen de laatste van deze acties terug; de vorige komt daarna aan de beurt. */
const LAST_ONLY_WITH_SETS = ["POINT", "SET_WON", "TECHNICAL_TIMEOUT"];

/** Nieuwste eerst, zoals de desktop ze stuurt. */
export function undoableEvents(match, hasSets = false) {
  let seen = false;
  return (Array.isArray(match?.events) ? match.events : []).filter((event) => {
    if (!event?.id || !UNDOABLE.includes(event.type)) return false;
    if (!hasSets || !LAST_ONLY_WITH_SETS.includes(event.type)) return true;
    const first = !seen; seen = true;
    return first;
  }).slice(0, UNDO_LIST_LIMIT);
}
export function eventMeta(event) {
  if (event?.metaJson && typeof event.metaJson === "object") return event.metaJson;
  try { return JSON.parse(event?.metaJson || "{}") || {}; } catch { return {}; }
}
/** Voor welke ploeg; null als dat niet bekend is. */
export function eventSide(match, event) {
  const { side } = eventMeta(event);
  if (side === "home" || side === "away") return side;
  if (!event?.teamId) return null;
  return event.teamId === (match?.homeTeamId ?? match?.homeTeam?.id) ? "home" : event.teamId === (match?.awayTeamId ?? match?.awayTeam?.id) ? "away" : null;
}
export function eventPlayer(match, id) {
  if (!id) return null;
  return [...(match?.homeTeam?.players ?? []), ...(match?.awayTeam?.players ?? [])].find((player) => player.id === id) ?? null;
}
