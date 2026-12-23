/** Spiegel van lib/penalty-shootout.ts: de app leest de reeks alleen, de desktop bewaakt de beurten. */
const DEFAULT_ROUNDS = 5;
const MAX_ROUNDS = 10;
const MAX_KICKS = 200;
export const SHOOTOUT_ROUND_CHOICES = [3, 5];
const SHOOTOUT_SPORTS = ["FOOTBALL", "FUTSAL", "HOCKEY"];
const LIVE_STATUSES = ["FIRST_HALF", "SECOND_HALF", "EXTRA_TIME"];
const isSide = (value) => value === "home" || value === "away";

export const sportSupportsShootout = (sport) => SHOOTOUT_SPORTS.includes(sport);
export const isPlayingStatus = (status) => LIVE_STATUSES.includes(status);

/** Leest `match.shootoutJson`; null bij geen reeks of een onleesbare waarde. */
export function parseShootout(raw) {
  let value = raw;
  if (typeof raw === "string") {
    try { value = JSON.parse(raw); } catch { return null; }
  }
  if (!value || typeof value !== "object" || Array.isArray(value) || !isSide(value.firstSide)) return null;
  const rounds = Number(value.rounds);
  const shootout = {
    firstSide: value.firstSide,
    rounds: Number.isFinite(rounds) ? Math.min(MAX_ROUNDS, Math.max(1, Math.floor(rounds))) : DEFAULT_ROUNDS,
    kicks: [],
    onScreen: value.onScreen !== false,
  };
  for (const kick of (Array.isArray(value.kicks) ? value.kicks : []).slice(0, MAX_KICKS)) {
    // Een trap buiten de beurt of na de beslissing: vanaf daar klopt de reeks niet meer.
    if (!kick || !isSide(kick.side) || shootoutNextSide(shootout) !== kick.side) break;
    shootout.kicks.push({ side: kick.side, scored: kick.scored === true });
  }
  return shootout;
}

export function shootoutTally(shootout) {
  const count = (side, scoredOnly) => shootout.kicks.filter((kick) => kick.side === side && (!scoredOnly || kick.scored)).length;
  return { homeScored: count("home", true), awayScored: count("away", true), homeTaken: count("home"), awayTaken: count("away") };
}

export function shootoutWinner(shootout) {
  const { homeScored, awayScored, homeTaken, awayTaken } = shootoutTally(shootout);
  const { rounds } = shootout;
  if (homeTaken <= rounds && awayTaken <= rounds) {
    if (homeScored > awayScored + rounds - awayTaken) return "home";
    if (awayScored > homeScored + rounds - homeTaken) return "away";
    return null;
  }
  return homeTaken === awayTaken && homeScored !== awayScored ? (homeScored > awayScored ? "home" : "away") : null;
}

export function shootoutIsSuddenDeath(shootout) {
  const { homeTaken, awayTaken } = shootoutTally(shootout);
  return Math.min(homeTaken, awayTaken) >= shootout.rounds;
}

/** Wie trapt nu; null als de reeks beslist is. */
export function shootoutNextSide(shootout) {
  if (shootoutWinner(shootout)) return null;
  const { homeTaken, awayTaken } = shootoutTally(shootout);
  if (homeTaken === awayTaken) return shootout.firstSide;
  return homeTaken < awayTaken ? "home" : "away";
}

/** De reeks na een aanvaarde opdracht, zodat de knoppen meteen naar de volgende ploeg gaan. */
export function applyShootoutCommand(shootout, command) {
  if (command.type === "shootout:start") return parseShootout({ firstSide: command.firstSide, rounds: command.rounds });
  if (command.type === "shootout:clear" || !shootout) return null;
  if (command.type === "shootout:kick") return parseShootout({ ...shootout, kicks: [...shootout.kicks, { side: command.side, scored: command.scored }] });
  if (command.type === "shootout:undo") return { ...shootout, kicks: shootout.kicks.slice(0, -1) };
  if (command.type === "shootout:setVisible") return { ...shootout, onScreen: command.visible };
  return shootout;
}

/** Bolletjes per team, aangevuld met nog te nemen trappen; alleen de laatste tien rondes. */
export function shootoutMarks(shootout) {
  const marks = (side) => shootout.kicks.filter((kick) => kick.side === side).map((kick) => (kick.scored ? "scored" : "missed"));
  const home = marks("home"), away = marks("away");
  const slots = Math.max(shootout.rounds, home.length, away.length);
  const fill = (list) => [...list, ...Array(slots - list.length).fill("pending")].slice(-MAX_ROUNDS);
  return { home: fill(home), away: fill(away) };
}

/** Waarom de reeks nu niet op het stadionscherm staat; null als hij er wel staat. */
export function shootoutScreenBlock(shootout, displayMode, status) {
  if (!shootout.onScreen) return "hidden";
  if (isPlayingStatus(status)) return "playing";
  return displayMode === "MATCH" || displayMode === "FULLTIME" ? null : "screenMode";
}

/**
 * De opdrachten om te beginnen, in volgorde en net als op de desktop: een lopende wedstrijd gaat eerst
 * naar Einde, en het scherm gaat naar het scorebord omdat de reeks alleen daaroverheen verschijnt.
 */
export function shootoutStartCommands({ status, displayMode, firstSide, rounds }) {
  return [
    ...(isPlayingStatus(status) ? [{ type: "match:setStatus", status: "FULL_TIME" }] : []),
    { type: "shootout:start", firstSide, rounds },
    ...(displayMode === "MATCH" || displayMode === "FULLTIME" ? [] : [{ type: "display:setMode", mode: "MATCH" }]),
  ];
}
