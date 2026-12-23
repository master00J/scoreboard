import test from "node:test";
import assert from "node:assert/strict";
import { announcementVisible, changeAnnouncement, cleanAnnouncementText, desktopNow, readAnnouncement } from "../lib/announcement.js";
import { eventPlayer, eventSide, undoableEvents } from "../lib/match-events.js";
import { applyCommandToMatch } from "../lib/match-state.js";
import { parseShootout, shootoutIsSuddenDeath, shootoutMarks, shootoutNextSide, shootoutScreenBlock, shootoutStartCommands, shootoutTally, shootoutWinner, sportSupportsShootout } from "../lib/shootout.js";
import { toolMessages } from "../lib/toolMessages.js";

const reeks = (pattern, rounds = 5) => parseShootout({ firstSide: "home", rounds, kicks: [...pattern].map((mark, index) => ({ side: index % 2 ? "away" : "home", scored: mark === "x" })) });

test("a shootout alternates and stops once the other team cannot catch up", () => {
  assert.equal(shootoutNextSide(reeks("")), "home");
  assert.equal(shootoutNextSide(reeks("x")), "away");
  const decided = reeks("x-x-x-");
  assert.equal(shootoutWinner(decided), "home");
  assert.equal(shootoutNextSide(decided), null);
  assert.deepEqual(shootoutTally(decided), { homeScored: 3, awayScored: 0, homeTaken: 3, awayTaken: 3 });
});

test("sudden death is decided only after both teams kicked", () => {
  const level = reeks("xxxxxx", 3);
  assert.equal(shootoutIsSuddenDeath(level), true);
  assert.equal(shootoutWinner(reeks("xxxxxxx", 3)), null);
  assert.equal(shootoutWinner(reeks("xxxxxxx-", 3)), "home");
  assert.deepEqual(shootoutMarks(reeks("x-x", 3)), { home: ["scored", "scored", "pending"], away: ["missed", "pending", "pending"] });
});

test("an unreadable shootout never breaks the match screen", () => {
  for (const raw of [null, "", "{", "[]", "{}", 5]) assert.equal(parseShootout(raw), null);
  assert.equal(parseShootout('{"firstSide":"away","kicks":[{"side":"home","scored":true}]}').kicks.length, 0);
});

test("starting a shootout ends a running match first and brings up the scoreboard", () => {
  assert.deepEqual(shootoutStartCommands({ status: "EXTRA_TIME", displayMode: "SPONSOR_ROTATION", firstSide: "away", rounds: 5 }).map((command) => command.type), ["match:setStatus", "shootout:start", "display:setMode"]);
  assert.deepEqual(shootoutStartCommands({ status: "FULL_TIME", displayMode: "MATCH", firstSide: "away", rounds: 3 }), [{ type: "shootout:start", firstSide: "away", rounds: 3 }]);
  assert.equal(sportSupportsShootout("BASKETBALL"), false);
});

test("the app says why a shootout is not on the stadium screen", () => {
  const shootout = reeks("x");
  assert.equal(shootoutScreenBlock(shootout, "MATCH", "FULL_TIME"), null);
  assert.equal(shootoutScreenBlock(shootout, "SPONSOR_ROTATION", "FULL_TIME"), "screenMode");
  assert.equal(shootoutScreenBlock(shootout, "MATCH", "SECOND_HALF"), "playing");
  assert.equal(shootoutScreenBlock({ ...shootout, onScreen: false }, "MATCH", "FULL_TIME"), "hidden");
});

test("a kick moves the turn at once, and undo brings it back", () => {
  const started = applyCommandToMatch({ id: "m", shootoutJson: null }, { type: "shootout:start", firstSide: "away", rounds: 5 });
  assert.equal(shootoutNextSide(parseShootout(started.shootoutJson)), "away");
  const kicked = applyCommandToMatch(started, { type: "shootout:kick", side: "away", scored: true });
  assert.equal(shootoutNextSide(parseShootout(kicked.shootoutJson)), "home");
  assert.equal(parseShootout(applyCommandToMatch(kicked, { type: "shootout:undo" }).shootoutJson).kicks.length, 0);
  assert.equal(applyCommandToMatch(kicked, { type: "shootout:clear" }).shootoutJson, null);
});

test("an announcement keeps the countdown and the saved sentences", () => {
  const json = JSON.stringify({ kickoffCountdown: { enabled: true, leadMinutes: 30 }, announcement: { text: "Oud", presets: ["A", " A ", "B"] } });
  const next = changeAnnouncement(json, { active: true, text: "Nieuw", until: 5000 });
  assert.deepEqual(JSON.parse(next).kickoffCountdown, { enabled: true, leadMinutes: 30 });
  assert.deepEqual(readAnnouncement(next).presets, ["A", "B"]);
  assert.equal(announcementVisible(readAnnouncement(next), 4999), true);
  assert.equal(announcementVisible(readAnnouncement(next), 5000), false);
  assert.equal(readAnnouncement("kapot").active, false);
  assert.equal(cleanAnnouncementText("  a \n b "), "a b");
});

test("an announcement ends by the clock of the match PC, not of the phone", () => {
  assert.equal(desktopNow({ timerElapsedAtMs: 1_000_000, _receivedAtMs: 400_000 }, 402_000), 1_002_000);
  assert.equal(desktopNow(null, 5), 5);
});

test("the undo list holds only what the desktop can really reverse", () => {
  const event = (id, type) => ({ id, type });
  const match = { events: [event("1", "PERIOD"), event("2", "GOAL"), event("3", "TIMER_ADJUST"), event("4", "SUB")] };
  assert.deepEqual(undoableEvents(match).map(({ id }) => id), ["2", "4"]);
  const volleyball = { events: [event("1", "POINT"), event("2", "TIMEOUT"), event("3", "POINT"), event("4", "SET_WON")] };
  assert.deepEqual(undoableEvents(volleyball, true).map(({ id }) => id), ["1", "2"]);
  assert.deepEqual(undoableEvents(null), []);
});

test("an event shows the right team and player", () => {
  const match = { homeTeam: { id: "h", players: [{ id: "p1" }] }, awayTeam: { id: "a", players: [{ id: "p2" }] } };
  assert.equal(eventSide(match, { teamId: "a" }), "away");
  assert.equal(eventSide(match, { metaJson: '{"side":"home"}' }), "home");
  assert.equal(eventSide(match, { metaJson: "kapot" }), null);
  assert.equal(eventPlayer(match, "p2").id, "p2");
});

test("every tool text exists in all five languages with the same placeholders", () => {
  const placeholders = (text) => (text.match(/\{\w+\}/g) ?? []).sort().join();
  for (const [key, text] of Object.entries(toolMessages.nl)) for (const locale of ["en", "fr", "it", "de"]) {
    assert.ok(toolMessages[locale][key]?.trim(), `${locale} ${key}`);
    assert.equal(placeholders(toolMessages[locale][key]), placeholders(text), `${locale} ${key}`);
  }
});
