import { afterAll, beforeAll, beforeEach, describe, expect, it } from "vitest";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import type { PrismaClient } from "@prisma/client";
import type { Command } from "../lib/validation/commands";

/**
 * Handler-tests op een echte, tijdelijke SQLite-database: hetzelfde schema-pad als de app
 * (server/db-init.ts) en dezelfde transactie-aanroep als runtime.runCommand.
 */
let tmpDir: string;
let prisma: PrismaClient;
let handleCommand: (typeof import("./handlers"))["handleCommand"];
let readJournalMode: (typeof import("./db-init"))["readJournalMode"];

async function run(cmd: Command) {
  return prisma.$transaction((tx) => handleCommand(cmd, tx), { maxWait: 10_000, timeout: 20_000 });
}

async function seedMatch(sport: string, extra: Record<string, unknown> = {}) {
  const home = await prisma.team.create({
    data: { name: "Thuis", shortName: "THU", primaryColor: "#111111", secondaryColor: "#ffffff" },
  });
  const away = await prisma.team.create({
    data: { name: "Uit", shortName: "UIT", primaryColor: "#222222", secondaryColor: "#ffffff" },
  });
  for (let n = 1; n <= 12; n += 1) {
    await prisma.player.create({
      data: { teamId: home.id, number: n, firstName: `H${n}`, lastName: "Speler" },
    });
    await prisma.player.create({
      data: { teamId: away.id, number: n, firstName: `A${n}`, lastName: "Speler" },
    });
  }
  const match = await prisma.match.create({
    data: {
      homeTeamId: home.id,
      awayTeamId: away.id,
      sport,
      currentPeriod: 1,
      status: "FIRST_HALF",
      ...extra,
    } as never,
  });
  await run({ type: "match:setActive", matchId: match.id });
  return match;
}

async function state() {
  const s = await prisma.displayState.findUnique({ where: { id: 1 } });
  if (!s) throw new Error("no state");
  return s;
}

async function matchRow(id: string) {
  const m = await prisma.match.findUnique({ where: { id } });
  if (!m) throw new Error("no match");
  return m;
}

beforeAll(async () => {
  tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "arenacue-handlers-"));
  process.env.DATABASE_URL = `file:${path.join(tmpDir, "test.db").replace(/\\/g, "/")}?connection_limit=1`;
  const dbInit = await import("./db-init");
  readJournalMode = dbInit.readJournalMode;
  await dbInit.ensureSqliteSchema();
  prisma = (await import("../lib/prisma")).prisma;
  handleCommand = (await import("./handlers")).handleCommand;
});

afterAll(async () => {
  await prisma?.$disconnect();
  try {
    fs.rmSync(tmpDir, { recursive: true, force: true });
  } catch {
    /* Windows kan het bestand nog even vasthouden */
  }
});

beforeEach(async () => {
  await prisma.matchEvent.deleteMany();
  await prisma.displayState.deleteMany();
  await prisma.match.deleteMany();
  await prisma.player.deleteMany();
  await prisma.team.deleteMany();
});

describe("database-initialisatie", () => {
  it("zet WAL aan zonder te crashen op PRAGMA-resultaten", async () => {
    expect(await readJournalMode()).toBe("wal");
  });

  it("heeft media- en cue-kolommen zodat bestaande venue-DBs niet crashen", async () => {
    const media = await prisma.mediaItem.create({
      data: { type: "IMAGE", path: "x.png", title: "t", durationSec: 5 },
    });
    expect(media.playbackWarning).toBeNull();
    expect(media.quickLaunch).toBe(false);
    const cue = await prisma.scheduledMediaCue.create({
      data: {
        mediaId: media.id,
        matchStatus: "FIRST_HALF",
        triggerSec: 12,
        endSec: 20,
        enabled: true,
        loop: false,
      },
    });
    expect(cue.endSec).toBe(20);
    await prisma.scheduledMediaCue.delete({ where: { id: cue.id } });
    await prisma.mediaItem.delete({ where: { id: media.id } });
  });
});

describe("voetbal", () => {
  it("zet de 2e helft op de ingestelde periodeduur en werkt de periode bij", async () => {
    const m = await seedMatch("FOOTBALL", { periodDurationSec: 2400, halfDurationSec: 2400 });
    await run({ type: "timer:preset", preset: "SECOND_HALF" });
    const s = await state();
    expect(s.timerBaseSec).toBe(2400);
    expect(s.timerRunning).toBe(false);
    const row = await matchRow(m.id);
    expect(row.currentPeriod).toBe(2);
    expect(row.status).toBe("SECOND_HALF");

    await run({ type: "timer:preset", preset: "ET1" });
    expect((await state()).timerBaseSec).toBe(4800);
    expect((await matchRow(m.id)).currentPeriod).toBe(3);
    expect((await matchRow(m.id)).status).toBe("EXTRA_TIME");
  });

  it("leidt de periode af als alleen een status binnenkomt (fasenknoppen, mobiel)", async () => {
    const m = await seedMatch("FOOTBALL");
    await run({ type: "match:setStatus", status: "SECOND_HALF" });
    expect((await matchRow(m.id)).currentPeriod).toBe(2);
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    expect((await state()).timerRunning).toBe(false);
  });

  it("registreert een doelpunt zonder een blackout of de klaargezette clip op te heffen", async () => {
    const m = await seedMatch("FOOTBALL");
    const file = await prisma.mediaItem.create({ data: { title: "Spot", path: "spot.png", type: "IMAGE", durationSec: 4 } });
    await run({ type: "display:setMode", mode: "SPONSOR", meta: { activeMediaId: file.id } });
    await run({ type: "display:blackout" });
    await run({ type: "goal:prepare", side: "home" });
    await run({ type: "goal:trigger", side: "home" });
    expect(await state()).toMatchObject({ mode: "BLACKOUT", activeMediaId: file.id });
    expect((await matchRow(m.id)).homeScore).toBe(1);
    await run({ type: "display:blackout" });
    expect(await state()).toMatchObject({ mode: "SPONSOR", activeMediaId: file.id });
  });

  it("laat een snelle knop herhalen tot stop of een tijd lang, en wist dat bij de volgende modus", async () => {
    await seedMatch("FOOTBALL");
    const file = await prisma.mediaItem.create({ data: { title: "Clublied", path: "lied.mp4", type: "VIDEO", durationSec: 30 } });
    await run({ type: "display:setMode", mode: "SPONSOR", meta: { activeMediaId: file.id, mediaHoldSec: 0 } });
    expect(await state()).toMatchObject({ mode: "SPONSOR", activeMediaLoop: true, activeMediaUntilMs: null });
    const before = Date.now();
    await run({ type: "display:setMode", mode: "SPONSOR", meta: { activeMediaId: file.id, mediaHoldSec: 120 } });
    const timed = await state();
    expect(timed.activeMediaLoop).toBe(true);
    expect(timed.activeMediaUntilMs).toBeGreaterThanOrEqual(before + 120_000);
    await run({ type: "display:setMode", mode: "MATCH", meta: { activeMediaId: null } });
    expect(await state()).toMatchObject({ mode: "MATCH", activeMediaLoop: false, activeMediaUntilMs: null });
    // Zonder keuze (Stream Deck, mediabibliotheek): één keer, zoals altijd.
    await run({ type: "display:setMode", mode: "SPONSOR", meta: { activeMediaId: file.id } });
    expect((await state()).activeMediaLoop).toBe(false);
  });

  it("behoudt toegevoegde tijd en een later doelpunt bij herhaalde of oudere opdrachten", async () => {
    const m = await seedMatch("FOOTBALL");
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    await run({ type: "timer:setAddedTime", minutes: 4 });
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    expect((await state()).addedTimeMinutes).toBe(4);
    await run({ type: "score:set", homeScore: 2, awayScore: 0 });
    const edit = await prisma.matchEvent.findFirstOrThrow({ where: { matchId: m.id, type: "SCORE_SET" } });
    await run({ type: "goal:trigger", side: "home" });
    await expect(run({ type: "event:undo", eventId: edit.id })).rejects.toMatchObject({ code: "undoLaterEventFirst" });
    expect((await matchRow(m.id)).homeScore).toBe(3);
  });

  it("logt een doelpunt met periode en klokstand en draait het terug via undo", async () => {
    const m = await seedMatch("FOOTBALL");
    await run({ type: "timer:set", seconds: 1500 });
    await run({ type: "goal:trigger", side: "home" });
    expect((await matchRow(m.id)).homeScore).toBe(1);
    const ev = await prisma.matchEvent.findFirst({ where: { matchId: m.id, type: "GOAL" } });
    expect(ev?.period).toBe(1);
    expect(ev?.clockSec).toBe(1500);
    await run({ type: "event:undo", eventId: ev!.id });
    expect((await matchRow(m.id)).homeScore).toBe(0);
  });

  it("onthoudt alleen-scorebord bij reset naar 1e helft", async () => {
    await seedMatch("FOOTBALL");
    await run({
      type: "display:setMode",
      mode: "MATCH",
      meta: { persistSponsorPreference: true },
    });
    await run({ type: "timer:preset", preset: "FIRST_HALF" });
    const s = await state();
    expect(s.mode).toBe("MATCH");
    expect(s.preferSponsorRotation).toBe(false);
    expect(s.timerBaseSec).toBe(0);
    expect(s.timerRunning).toBe(false);
  });

  it("herstel scorebord + sponsors na rust vanuit de opgeslagen voorkeur", async () => {
    await seedMatch("FOOTBALL");
    await run({
      type: "display:setMode",
      mode: "SPONSOR_ROTATION",
      meta: { persistSponsorPreference: true },
    });
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    // De rust laat de sponsorronde doorlopen; de faseknop schakelt niet naar alleen scorebord.
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
    expect((await state()).preferSponsorRotation).toBe(true);
    await run({ type: "timer:preset", preset: "SECOND_HALF" });
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
    expect((await state()).preferSponsorRotation).toBe(true);
  });
});

describe("wissels", () => {
  async function homePlayer(matchId: string, number: number) {
    const m = await matchRow(matchId);
    const p = await prisma.player.findFirst({ where: { teamId: m.homeTeamId, number } });
    if (!p) throw new Error(`no player ${number}`);
    return p;
  }

  async function homeField(matchId: string): Promise<string[]> {
    return JSON.parse((await matchRow(matchId)).homeFieldPlayerIdsJson ?? "[]") as string[];
  }

  async function subEvents(matchId: string) {
    return prisma.matchEvent.findMany({
      where: { matchId, type: "SUB" },
      orderBy: { createdAt: "asc" },
    });
  }

  it("draait de tweede wissel terug in de opstelling, het log en de animatiewachtrij", async () => {
    const m = await seedMatch("FOOTBALL");
    const [p1, p2, p12] = await Promise.all([1, 2, 12].map(n => homePlayer(m.id, n)));
    await run({ type: "sub:triggerBatch", substitutions: [
      { teamId: m.homeTeamId, playerOutId: p1.id, playerInId: p12.id },
      { teamId: m.homeTeamId, playerOutId: p2.id, playerInId: p1.id },
    ] });
    const [first, second] = await subEvents(m.id);
    await expect(run({ type: "event:undo", eventId: first.id })).rejects.toMatchObject({ code: "undoLaterEventFirst" });
    await run({ type: "event:undo", eventId: second.id });
    expect(await homeField(m.id)).toContain(p2.id);
    expect(await homeField(m.id)).not.toContain(p1.id);
    expect(await subEvents(m.id)).toHaveLength(1);
    await run({ type: "sub:queueAdvance" });
    expect((await state()).activeSubInId).toBeNull();
  });

  it("registreert een dubbele wissel meteen, ook als daarna een clip handmatig start", async () => {
    const m = await seedMatch("FOOTBALL");
    const [p1, p2, p12] = await Promise.all([
      homePlayer(m.id, 1),
      homePlayer(m.id, 2),
      homePlayer(m.id, 12),
    ]);
    const media = await prisma.mediaItem.create({
      data: { type: "VIDEO", path: "clip.mp4", title: "Clip", durationSec: 10 },
    });

    // 12 in voor 1, daarna 1 terug in voor 2: de tweede kan pas na de eerste.
    await run({
      type: "sub:triggerBatch",
      substitutions: [
        { teamId: m.homeTeamId, playerOutId: p1.id, playerInId: p12.id },
        { teamId: m.homeTeamId, playerOutId: p2.id, playerInId: p1.id },
      ],
    });
    let s = await state();
    expect(s.mode).toBe("SUBSTITUTION");
    expect(s.activeSubInId).toBe(p12.id);
    expect((await subEvents(m.id)).map((e) => [e.playerOutId, e.playerInId])).toEqual([
      [p1.id, p12.id],
      [p2.id, p1.id],
    ]);

    // De operator start een clip voor de tweede animatie: de wachtrij vervalt, de wissel niet.
    await run({
      type: "display:setMode",
      mode: "SPONSOR",
      meta: { activeMediaId: media.id },
    });
    s = await state();
    expect(s.mode).toBe("SPONSOR");
    expect(s.substitutionQueueJson).toBe("[]");

    const field = await homeField(m.id);
    expect(field).toContain(p12.id);
    expect(field).toContain(p1.id);
    expect(field).not.toContain(p2.id);
    expect(await subEvents(m.id)).toHaveLength(2);
    await prisma.mediaItem.delete({ where: { id: media.id } });
  });

  it("toont de volgende animatie zonder de wissel opnieuw te registreren", async () => {
    const m = await seedMatch("FOOTBALL");
    const [p1, p2, p3, p12] = await Promise.all([
      homePlayer(m.id, 1),
      homePlayer(m.id, 2),
      homePlayer(m.id, 3),
      homePlayer(m.id, 12),
    ]);
    await run({
      type: "sub:triggerBatch",
      substitutions: [
        { teamId: m.homeTeamId, playerOutId: p1.id, playerInId: p12.id },
        { teamId: m.homeTeamId, playerOutId: p2.id, playerInId: p1.id },
      ],
    });
    // Nog een wissel terwijl de eerste animatie loopt: ook die staat meteen in de opstelling.
    await run({ type: "sub:trigger", teamId: m.homeTeamId, playerOutId: p3.id, playerInId: p2.id });
    expect(await subEvents(m.id)).toHaveLength(3);
    expect(await homeField(m.id)).not.toContain(p3.id);

    await run({ type: "sub:queueAdvance" });
    let s = await state();
    expect(s.mode).toBe("SUBSTITUTION");
    expect(s.activeSubInId).toBe(p1.id);
    expect(s.activeSubOutId).toBe(p2.id);

    await run({ type: "sub:queueAdvance" });
    s = await state();
    expect(s.activeSubInId).toBe(p2.id);
    expect(s.activeSubOutId).toBe(p3.id);

    await run({ type: "sub:queueAdvance" });
    s = await state();
    expect(s.mode).not.toBe("SUBSTITUTION");
    expect(await subEvents(m.id)).toHaveLength(3);
  });

  it("registreert een wachtrij uit een oudere versie nog bij het tonen", async () => {
    const m = await seedMatch("FOOTBALL");
    const [p1, p12] = await Promise.all([homePlayer(m.id, 1), homePlayer(m.id, 12)]);
    await run({ type: "sub:trigger", teamId: m.homeTeamId, playerOutId: p1.id, playerInId: p12.id });
    const p2 = await homePlayer(m.id, 2);
    // Zoals 0.2.2 hem achterliet: nog niet in de opstelling of het log.
    await prisma.displayState.update({
      where: { id: 1 },
      data: {
        substitutionQueueJson: JSON.stringify([
          { teamId: m.homeTeamId, playerOutId: p2.id, playerInId: p1.id },
        ]),
      },
    });
    await run({ type: "sub:queueAdvance" });
    expect((await state()).activeSubInId).toBe(p1.id);
    expect(await subEvents(m.id)).toHaveLength(2);
    expect(await homeField(m.id)).not.toContain(p2.id);
  });
});

describe("basketbal", () => {
  it("onthoudt standaard uit bij reset, periodewissel en nieuwe wedstrijden", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "shotclock:start" });
    await run({ type: "shotclock:setEnabled", enabled: false });
    const disabled = {
      shotClockDisabled: true,
      shotClockOff: true,
      shotClockRunning: false,
      shotClockStartedAt: null,
      shotClockBaseSec: 0,
    };
    expect(await state()).toMatchObject(disabled);
    await run({ type: "shotclock:reset", seconds: 24 });
    await run({ type: "shotclock:start" });
    await run({ type: "shotclock:set", seconds: 10 });
    expect(await state()).toMatchObject(disabled);
    await run({ type: "sport:setPeriod", period: 2 });
    expect(await state()).toMatchObject(disabled);
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    expect(await state()).toMatchObject(disabled);
    await run({ type: "shotclock:setEnabled", enabled: true });
    expect(await state()).toMatchObject({
      shotClockDisabled: false, shotClockOff: false, shotClockRunning: false, shotClockBaseSec: 24,
    });
    await run({ type: "shotclock:start" });
    expect((await state()).shotClockRunning).toBe(true);
  });

  it("schakelt een lopende shotclock handmatig uit en kan opnieuw starten of resetten", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:start" });
    await run({ type: "shotclock:start" });
    expect((await state()).shotClockRunning).toBe(true);

    await run({ type: "shotclock:off" });
    expect(await state()).toMatchObject({
      shotClockOff: true,
      shotClockRunning: false,
      shotClockStartedAt: null,
      shotClockBaseSec: 0,
      timerRunning: true,
    });
    await run({ type: "shotclock:off" });
    expect((await state()).shotClockOff).toBe(true);

    await run({ type: "shotclock:start" });
    expect(await state()).toMatchObject({ shotClockOff: false, shotClockRunning: true });

    await run({ type: "shotclock:off" });
    await run({ type: "shotclock:reset", seconds: 14 });
    expect(await state()).toMatchObject({
      shotClockOff: false,
      shotClockRunning: false,
      shotClockBaseSec: 14,
    });
  });

  it("logt punten met terugdraai-info en maakt ze ongedaan", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "score:adjust", side: "away", delta: 3 });
    await run({ type: "score:adjust", side: "away", delta: 2 });
    expect((await matchRow(m.id)).awayScore).toBe(5);
    const events = await prisma.matchEvent.findMany({ where: { matchId: m.id, type: "POINT" }, orderBy: { createdAt: "asc" } });
    expect(events).toHaveLength(2);
    expect(JSON.parse(events[0]!.metaJson ?? "{}")).toMatchObject({ side: "away", delta: 3, from: 0, to: 3 });
    await run({ type: "event:undo", eventId: events[0]!.id });
    expect((await matchRow(m.id)).awayScore).toBe(2);
  });

  it("kent verlenging: 5 minuten, 1 time-out, fouten lopen door uit Q4", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "sport:setPeriod", period: 4 });
    await run({ type: "sport:statAdjust", stat: "foul", side: "home", delta: 1 });
    await run({ type: "sport:statAdjust", stat: "foul", side: "home", delta: 1 });
    await run({ type: "sport:setPeriod", period: 5 });
    const row = await matchRow(m.id);
    expect(row.currentPeriod).toBe(5);
    expect(row.status).toBe("EXTRA_TIME");
    expect(row.homeFouls).toBe(2);
    expect(row.homeTimeouts).toBe(0);
    await expect(run({ type: "sport:setPeriod", period: 10 })).rejects.toThrow();
    // Q-wissel binnen de reguliere tijd reset de teamfouten wél.
    await run({ type: "sport:setPeriod", period: 3 });
    expect((await matchRow(m.id)).homeFouls).toBe(0);
  });

  it("stopt de aftellende klok aan het einde van de periode en start dan niet meer", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:set", seconds: 5000 });
    expect((await state()).timerBaseSec).toBe(600);
    await expect(run({ type: "timer:start" })).rejects.toThrow(/periodOver/);
    await run({ type: "timer:set", seconds: 590 });
    await run({ type: "timer:start" });
    expect((await state()).timerRunning).toBe(true);
  });

  it("start een time-outklok, telt hem aan en pauzeert de wedstrijdklok", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:start" });
    await run({ type: "timeout:start", side: "home" });
    const s = await state();
    expect(s.timeoutRunning).toBe(true);
    expect(s.timeoutSide).toBe("home");
    expect(s.timeoutBaseSec).toBe(60);
    expect(s.timerRunning).toBe(false);
    expect((await matchRow(m.id)).homeTimeouts).toBe(1);
    await expect(run({ type: "timeout:start", side: "away" })).rejects.toThrow(/timeoutAlreadyRunning/);
    await run({ type: "timeout:clear" });
    expect((await state()).timeoutRunning).toBe(false);
    // Limiet in de eerste helft: 2.
    await run({ type: "timeout:start", side: "home" });
    await run({ type: "timeout:clear" });
    await expect(run({ type: "timeout:start", side: "home" })).rejects.toThrow(/timeoutLimit/);
  });

  it("zet de shotclock uit bij nieuw balbezit onder 14 seconden en hervat dezelfde bezit wel", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:set", seconds: 592 });
    await run({ type: "shotclock:reset", seconds: 24 });
    let s = await state();
    expect(s.shotClockOff).toBe(true);
    expect(s.shotClockRunning).toBe(false);

    await run({ type: "timer:set", seconds: 580 });
    await run({ type: "shotclock:reset", seconds: 24 });
    s = await state();
    expect(s.shotClockOff).toBe(false);
    expect(s.shotClockBaseSec).toBe(24);
    await run({ type: "shotclock:start" });
    await run({ type: "shotclock:pause" });
    await run({ type: "timer:set", seconds: 592 });
    await run({ type: "shotclock:start" });
    s = await state();
    expect(s.shotClockOff).toBe(false);
    expect(s.shotClockRunning).toBe(true);
  });

  it("weigert een derde time-out in de laatste 2 minuten van Q4 en staat hem erboven wel toe", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "sport:setPeriod", period: 4 });
    await run({ type: "timer:set", seconds: 510 });
    await run({ type: "timeout:start", side: "home" });
    await run({ type: "timeout:clear" });
    await run({ type: "timeout:start", side: "home" });
    await run({ type: "timeout:clear" });
    let row = await matchRow(m.id);
    expect(row.homeTimeouts).toBe(2);
    expect(row.homeLateTimeouts).toBe(2);
    await expect(run({ type: "timeout:start", side: "home" })).rejects.toThrow(/timeoutLateLimit/);
    await run({ type: "timer:set", seconds: 420 });
    await run({ type: "timeout:start", side: "home" });
    row = await matchRow(m.id);
    expect(row.homeTimeouts).toBe(3);
    expect(row.homeLateTimeouts).toBe(2);
  });

  it("zet de pijl voor wisselend balbezit en start de juiste pauzeduur", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600, halfBreakSec: 900, shortBreakSec: 120 });
    await run({ type: "sport:setPossession", side: "away" });
    expect((await matchRow(m.id)).possessionArrow).toBe("away");
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    let s = await state();
    expect(s.breakRunning).toBe(true);
    expect(s.breakBaseSec).toBe(120);
    expect(s.breakWarnArmed).toBe(true);
    await run({ type: "sport:setPeriod", period: 2 });
    expect((await state()).breakRunning).toBe(true);
    await run({ type: "timer:start" });
    expect((await state()).breakRunning).toBe(false);
    await run({ type: "timer:pause" });
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    s = await state();
    expect(s.breakBaseSec).toBe(900);
    expect(s.breakWarnArmed).toBe(false);
  });

  it("laat de klok staan als de lopende periode opnieuw wordt gekozen", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "sport:setPeriod", period: 2 });
    await run({ type: "timer:set", seconds: 250 });
    await run({ type: "shotclock:set", seconds: 9 });
    await run({ type: "sport:statAdjust", stat: "foul", side: "home", delta: 1 });
    const before = await state();
    expect(before.timerBaseSec).toBe(250);

    // Tweede klik op Q2 (of een dubbelklik): geen nieuwe periode, dus niets terugzetten.
    const ack = await run({ type: "sport:setPeriod", period: 2 });
    expect(ack).toMatchObject({ ok: true, result: { unchanged: true } });
    const after = await state();
    expect(after.timerBaseSec).toBe(250);
    expect(after.timerRunning).toBe(before.timerRunning);
    expect(after.shotClockBaseSec).toBe(9);
    const row = await matchRow(m.id);
    expect(row.currentPeriod).toBe(2);
    expect(row.homeFouls).toBe(1);
    expect(await prisma.matchEvent.count({ where: { matchId: m.id, type: "PERIOD" } })).toBe(1);

    // Een andere periode begint wel opnieuw.
    await run({ type: "sport:setPeriod", period: 3 });
    expect((await state()).timerBaseSec).toBe(0);
    expect((await matchRow(m.id)).currentPeriod).toBe(3);
  });

  it("begint een periode opnieuw als de wedstrijd in de pauze staat", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "sport:setPeriod", period: 2 });
    await run({ type: "timer:set", seconds: 250 });
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    await run({ type: "sport:setPeriod", period: 2 });
    expect((await state()).timerBaseSec).toBe(0);
    expect((await matchRow(m.id)).status).not.toBe("HALF_TIME");
  });
});

describe("actieve wedstrijd wisselen", () => {
  it("geeft een andere wedstrijd een stilstaande klok op de beginstand", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:set", seconds: 321 });
    await run({ type: "timer:start" });
    expect((await state()).timerRunning).toBe(true);

    const next = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    const s = await state();
    expect(s.matchId).toBe(next.id);
    expect(s.timerRunning).toBe(false);
    expect(s.timerStartedAt).toBeNull();
    expect(s.timerBaseSec).toBe(0);
  });

  it("zet een oplopende klok op het begin van de periode van de nieuwe wedstrijd", async () => {
    await seedMatch("FOOTBALL");
    await run({ type: "timer:set", seconds: 1234 });
    await run({ type: "timer:start" });

    const next = await seedMatch("FOOTBALL", { currentPeriod: 2, status: "SECOND_HALF", periodDurationSec: 2700 });
    const s = await state();
    expect(s.matchId).toBe(next.id);
    expect(s.timerRunning).toBe(false);
    expect(s.timerBaseSec).toBe(2700);
  });

  it("laat de klok lopen als dezelfde wedstrijd opnieuw actief wordt gezet", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:set", seconds: 321 });
    await run({ type: "timer:start" });
    const before = await state();

    await run({ type: "match:setActive", matchId: m.id });
    const after = await state();
    expect(after.timerRunning).toBe(true);
    expect(after.timerBaseSec).toBe(before.timerBaseSec);
    expect(after.timerStartedAt?.getTime()).toBe(before.timerStartedAt?.getTime());
  });

  it("zet de klok stil als er geen wedstrijd meer actief is", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await run({ type: "timer:set", seconds: 321 });
    await run({ type: "timer:start" });

    await run({ type: "match:setActive", matchId: null });
    const s = await state();
    expect(s.matchId).toBeNull();
    expect(s.timerRunning).toBe(false);
    expect(s.timerBaseSec).toBe(0);
  });
});

describe("volleybal", () => {
  it("wint een set automatisch, wisselt de eerste server en weigert punten na de matchwinst", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
      setsToWin: 2,
      pointsToWinSet: 25,
      pointsToWinDecider: 15,
    });
    await run({ type: "score:set", homeScore: 24, awayScore: 20 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    let row = await matchRow(m.id);
    expect(row.homeSets).toBe(1);
    expect(row.currentPeriod).toBe(2);
    expect(row.homeScore).toBe(0);
    expect(row.setFirstServer).toBe("away");
    expect(row.servingSide).toBe("away");
    expect(JSON.parse(row.setHistoryJson ?? "[]")).toEqual([{ home: 25, away: 20, firstServer: "home" }]);

    await run({ type: "score:set", homeScore: 24, awayScore: 23 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    row = await matchRow(m.id);
    expect(row.homeSets).toBe(2);
    expect(row.status).toBe("FULL_TIME");
    expect((await state()).mode).toBe("FULLTIME");
    await expect(run({ type: "score:adjust", side: "away", delta: 1 })).rejects.toThrow(/matchOverSets/);
  });

  it("start bij een technische time-out de time-outklok in plaats van de rust", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
      technicalTimeoutsEnabled: true,
    });
    await run({ type: "score:set", homeScore: 7, awayScore: 3 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    const s = await state();
    expect(s.timeoutRunning).toBe(true);
    expect(s.timeoutSide).toBe("technical");
    expect((await matchRow(m.id)).status).toBe("FIRST_HALF");
    await run({ type: "sport:resumePlay" });
    expect((await state()).timeoutRunning).toBe(false);
  });

  it("start een TTO op een custom score en respecteert 1 team-time-out per set", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
      technicalTimeoutsEnabled: true,
      technicalTimeoutScoresJson: "[10]",
      technicalTimeoutDurationSec: 45,
      timeoutsPerSet: 1,
      timeoutDurationSec: 30,
    });
    await run({ type: "score:set", homeScore: 9, awayScore: 3 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    const s = await state();
    expect(s.timeoutRunning).toBe(true);
    expect(s.timeoutSide).toBe("technical");
    expect(s.timeoutBaseSec).toBe(45);
    await run({ type: "timeout:clear" });
    await run({ type: "timeout:start", side: "home" });
    expect((await matchRow(m.id)).homeTimeouts).toBe(1);
    await run({ type: "timeout:clear" });
    await expect(run({ type: "timeout:start", side: "home" })).rejects.toThrow(/timeoutLimit/);
  });

  it("gaat vanuit een lopende set terug naar pre-partita zonder de stand te wissen", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
    });
    await run({ type: "score:set", homeScore: 4, awayScore: 2 });
    await run({ type: "display:setMode", mode: "SPONSOR_ROTATION" });
    await run({ type: "match:setStatus", status: "PREMATCH" });
    const row = await matchRow(m.id);
    expect(row.status).toBe("PREMATCH");
    expect(row.homeScore).toBe(4);
    expect(row.awayScore).toBe(2);
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
    await run({
      type: "display:setMode",
      mode: "PLAYER_INTRO",
      meta: { activePlayerId: (await prisma.player.findFirst({ where: { teamId: m.homeTeamId } }))!.id },
    });
    expect((await state()).mode).toBe("PLAYER_INTRO");
  });

  it("zet bij 0–0 de eerste server mee met de servicekeuze", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
    });
    await run({ type: "sport:setServing", side: "away" });
    const row = await matchRow(m.id);
    expect(row.servingSide).toBe("away");
    expect(row.setFirstServer).toBe("away");
  });

  it("houdt de volleybal-cueklok vast in de setbreak en reset bij sets 4–5", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
    });
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    const live = await state();
    expect(live.liveWallCueBlock).toBe("FIRST_HALF");
    expect(live.liveWallCueOrigin).toBeTruthy();
    const origin = live.liveWallCueOrigin!.getTime();
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    const brk = await state();
    expect(brk.liveWallCueBlock).toBe("FIRST_HALF");
    expect(brk.liveWallCueOrigin).toBeNull();
    expect(brk.liveWallCueFrozenSec).toBeGreaterThanOrEqual(0);
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    const resume = await state();
    expect(resume.liveWallCueBlock).toBe("FIRST_HALF");
    expect(resume.liveWallCueOrigin).toBeTruthy();
    expect(resume.liveWallCueOrigin!.getTime()).toBeGreaterThanOrEqual(origin);
    await run({ type: "match:setStatus", status: "SECOND_HALF" });
    const late = await state();
    expect(late.liveWallCueBlock).toBe("SECOND_HALF");
    expect(late.liveWallCueFrozenSec).toBe(0);
  });

  it("bevriest de cueklok bij setwinst via de score en hervat via Verder spelen", async () => {
    const m = await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
    });
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    const live = await state();
    expect(live.liveWallCueOrigin).toBeTruthy();
    await run({ type: "score:set", homeScore: 24, awayScore: 20 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    const brk = await state();
    expect((await matchRow(m.id)).status).toBe("HALF_TIME");
    expect(brk.mode).toBe("HALFTIME");
    expect(brk.liveWallCueBlock).toBe("FIRST_HALF");
    expect(brk.liveWallCueOrigin).toBeNull();
    expect(brk.liveWallCueFrozenSec).toBeGreaterThanOrEqual(0);
    await run({ type: "sport:resumePlay" });
    const resume = await state();
    expect((await matchRow(m.id)).status).toBe("FIRST_HALF");
    expect(resume.liveWallCueBlock).toBe("FIRST_HALF");
    expect(resume.liveWallCueOrigin).toBeTruthy();
  });

  it("hervat scorebord + sponsors bij het eerste punt na een setbreak", async () => {
    await seedMatch("VOLLEYBALL", {
      periodDurationSec: 0,
      servingSide: "home",
      setFirstServer: "home",
      setHistoryJson: "[]",
    });
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    await run({
      type: "display:setMode",
      mode: "SPONSOR_ROTATION",
      meta: { persistSponsorPreference: true },
    });
    await run({ type: "score:set", homeScore: 24, awayScore: 20 });
    await run({ type: "score:adjust", side: "home", delta: 1 });
    expect((await state()).mode).toBe("HALFTIME");
    await run({ type: "score:adjust", side: "home", delta: 1 });
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
  });

  it("wisselt bij een faseknop niet zelf tussen scorebord en scorebord + sponsors", async () => {
    await seedMatch("FOOTBALL", { status: "PREMATCH" });
    await run({ type: "display:setMode", mode: "MATCH", meta: { persistSponsorPreference: true } });
    await run({ type: "display:setMode", mode: "SPONSOR_ROTATION" });
    await run({ type: "match:setStatus", status: "FIRST_HALF" });
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
    await run({ type: "match:setStatus", status: "HALF_TIME" });
    expect((await state()).mode).toBe("SPONSOR_ROTATION");
    await run({ type: "display:setMode", mode: "MATCH" });
    await run({ type: "match:setStatus", status: "SECOND_HALF" });
    expect((await state()).mode).toBe("MATCH");
  });

  it("zet het post-match-anker bij Full time zodat time-cues na 0:00 lopen", async () => {
    await seedMatch("FOOTBALL", { periodDurationSec: 2700 });
    await run({ type: "match:setStatus", status: "FULL_TIME" });
    const s = await state();
    expect(s.postMatchStartedAt).toBeTruthy();
    expect(s.preMatchStartedAt).toBeNull();
    await run({ type: "match:setStatus", status: "PREMATCH" });
    const pre = await state();
    expect(pre.preMatchStartedAt).toBeTruthy();
    expect(pre.postMatchStartedAt).toBeNull();
  });
});

describe("hockey", () => {
  it("laat de straftijd pas lopen met de wedstrijdklok", async () => {
    const m = await seedMatch("HOCKEY", { periodDurationSec: 900 });
    const player = await prisma.player.findFirst({ where: { teamId: m.homeTeamId } });
    await run({ type: "card:trigger", teamId: m.homeTeamId, playerId: player!.id, color: "GREEN" });
    let s = await state();
    expect(s.homePenaltyBaseSec).toBe(120);
    expect(s.homePenaltyRunning).toBe(false);
    expect(s.activeCardColor).toBe("GREEN");
    await run({ type: "timer:start" });
    s = await state();
    expect(s.homePenaltyRunning).toBe(true);
    await run({ type: "timer:pause" });
    s = await state();
    expect(s.homePenaltyRunning).toBe(false);
    expect(s.homePenaltyBaseSec).toBeGreaterThan(115);
    expect(s.homePenaltyBaseSec).toBeLessThanOrEqual(120);
    await expect(
      run({ type: "card:trigger", teamId: m.homeTeamId, playerId: player!.id, color: "GREEN" }),
    ).resolves.toMatchObject({ ok: true });
  });

  it("weigert kaarten die de sport niet kent", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    const player = await prisma.player.findFirst({ where: { teamId: m.homeTeamId } });
    await expect(
      run({ type: "card:trigger", teamId: m.homeTeamId, playerId: player!.id, color: "YELLOW" }),
    ).rejects.toThrow();
  });
});

describe("gelijktijdige commando's", () => {
  it("verliest geen punt als twee bedieningen tegelijk +1 sturen", async () => {
    const m = await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await Promise.all([
      run({ type: "score:adjust", side: "home", delta: 1 }),
      run({ type: "score:adjust", side: "home", delta: 1 }),
      run({ type: "score:adjust", side: "home", delta: 1 }),
    ]);
    expect((await matchRow(m.id)).homeScore).toBe(3);
  });
});

describe("strafschoppenreeks", () => {
  it("houdt de reeks apart van de wedstrijdscore en stopt als hij beslist is", async () => {
    const m = await seedMatch("FOOTBALL", { status: "FULL_TIME", homeScore: 2, awayScore: 2 });
    await run({ type: "shootout:start", firstSide: "away", rounds: 1 });
    await expect(run({ type: "shootout:kick", side: "home", scored: true })).rejects.toThrow(/shootoutWrongSide/);
    await run({ type: "shootout:kick", side: "away", scored: false });
    await run({ type: "shootout:kick", side: "home", scored: true });
    await expect(run({ type: "shootout:kick", side: "away", scored: true })).rejects.toThrow(/shootoutDecided/);
    const row = await matchRow(m.id);
    expect(row.homeScore).toBe(2);
    expect(row.awayScore).toBe(2);
    expect(JSON.parse(row.shootoutJson ?? "null")).toMatchObject({
      firstSide: "away",
      rounds: 1,
      onScreen: true,
      kicks: [
        { side: "away", scored: false },
        { side: "home", scored: true },
      ],
    });
    // Eerste team wisselen kan niet meer na de eerste trap.
    await expect(run({ type: "shootout:start", firstSide: "home" })).rejects.toThrow(/shootoutAlreadyStarted/);
  });

  it("draait de laatste trap terug, verbergt de overlay en wist de reeks", async () => {
    const m = await seedMatch("HOCKEY", { status: "FULL_TIME" });
    await run({ type: "shootout:start", firstSide: "home" });
    await run({ type: "shootout:kick", side: "home", scored: true });
    await run({ type: "shootout:undo" });
    await run({ type: "shootout:setVisible", visible: false });
    expect(JSON.parse((await matchRow(m.id)).shootoutJson ?? "null")).toMatchObject({ kicks: [], onScreen: false });
    await run({ type: "shootout:clear" });
    expect((await matchRow(m.id)).shootoutJson).toBeNull();
    await expect(run({ type: "shootout:kick", side: "home", scored: true })).rejects.toThrow(/shootoutNotStarted/);
  });

  it("weigert een reeks bij basketbal", async () => {
    await seedMatch("BASKETBALL", { periodDurationSec: 600 });
    await expect(run({ type: "shootout:start", firstSide: "home" })).rejects.toThrow(/shootoutNotActive/);
  });
});

describe("presentatie", () => {
  async function seedPresentation(count: number) {
    await prisma.playlistItem.deleteMany();
    const playlist = await prisma.playlist.upsert({
      where: { slot: "PRESENTATION" },
      create: { slot: "PRESENTATION", name: "Presentation" },
      update: {},
    });
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const media = await prisma.mediaItem.create({
        data: { type: "IMAGE", path: `slide-${i}.png`, title: `Slide ${i}`, durationSec: 5 },
      });
      const item = await prisma.playlistItem.create({
        data: { playlistId: playlist.id, mediaId: media.id, order: count - 1 - i },
      });
      ids.unshift(item.id);
    }
    return ids;
  }

  it("staat los van de wedstrijd: aan en uit laat modus en klok staan", async () => {
    const m = await seedMatch("FOOTBALL");
    await run({ type: "display:setMode", mode: "SPONSOR_ROTATION" });
    await run({ type: "presentation:setActive", active: true });
    expect(await state()).toMatchObject({ presentationActive: true, presentationItemId: null, mode: "SPONSOR_ROTATION", matchId: m.id });
    // Een goal tijdens de presentatie verandert de modus, maar de presentatie blijft aan.
    await run({ type: "display:setMode", mode: "GOAL" });
    expect(await state()).toMatchObject({ presentationActive: true, mode: "GOAL" });
    await run({ type: "presentation:setActive", active: false });
    expect(await state()).toMatchObject({ presentationActive: false, mode: "GOAL", matchId: m.id });
  });

  it("speelt de lijst in volgorde en wordt zwart na het einde zonder herhalen", async () => {
    const ids = await seedPresentation(2);
    await run({ type: "presentation:setActive", active: true });
    await run({ type: "presentation:setOptions", loop: false });
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(ids[0]);
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(ids[1]);
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBeNull();
    await run({ type: "presentation:setOptions", loop: true });
    await run({ type: "presentation:show", itemId: ids[1] });
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(ids[0]);
  });

  it("negeert een einde-signaal van een vertoning die al vervangen is", async () => {
    const ids = await seedPresentation(3);
    await run({ type: "presentation:show", itemId: ids[0] });
    const key = (await state()).presentationPlayKey;
    await run({ type: "presentation:show", itemId: ids[2] });
    await run({ type: "presentation:step", direction: "next", expectPlayKey: key });
    expect((await state()).presentationItemId).toBe(ids[2]);
    const fresh = (await state()).presentationPlayKey;
    await run({ type: "presentation:step", direction: "prev", expectPlayKey: fresh });
    expect((await state()).presentationItemId).toBe(ids[1]);
  });

  it("weigert een item dat niet in de presentatie staat", async () => {
    await seedPresentation(1);
    await expect(run({ type: "presentation:show", itemId: "bestaat-niet" })).rejects.toThrow(/presentationItemNotFound/);
  });

  async function seedExtraList(name: string, count: number) {
    const created = (await run({ type: "presentation:createList", name })) as { result: { playlistId: string; slot: string } };
    const ids: string[] = [];
    for (let i = 0; i < count; i += 1) {
      const media = await prisma.mediaItem.create({
        data: { type: "IMAGE", path: `${name}-${i}.png`, title: `${name} ${i}`, durationSec: 5 },
      });
      const item = await prisma.playlistItem.create({
        data: { playlistId: created.result.playlistId, mediaId: media.id, order: i },
      });
      ids.push(item.id);
    }
    return { ...created.result, ids };
  }

  it("wisselt van lijst: Start begint bij het eerste item en Volgende blijft in die lijst", async () => {
    await prisma.playlist.deleteMany({ where: { slot: { startsWith: "PRESENTATION-" } } });
    const first = await seedPresentation(2);
    const rust = await seedExtraList("  Rust  ", 2);
    expect(rust.slot).toMatch(/^PRESENTATION-[A-Za-z0-9]+$/);
    expect((await prisma.playlist.findUniqueOrThrow({ where: { id: rust.playlistId } })).name).toBe("Rust");
    await run({ type: "presentation:setOptions", loop: true });
    await run({ type: "presentation:show", itemId: first[0] });
    await run({ type: "presentation:startList", playlistId: rust.playlistId });
    expect(await state()).toMatchObject({ presentationPlaylistId: rust.playlistId, presentationItemId: rust.ids[0] });
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(rust.ids[1]);
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(rust.ids[0]);
    // Toon op een item uit de eerste lijst laat de eerste lijst weer spelen.
    await run({ type: "presentation:show", itemId: first[1] });
    const firstList = await prisma.playlist.findUniqueOrThrow({ where: { slot: "PRESENTATION" } });
    expect(await state()).toMatchObject({ presentationPlaylistId: firstList.id, presentationItemId: first[1] });
    await run({ type: "presentation:step", direction: "next" });
    expect((await state()).presentationItemId).toBe(first[0]);
  });

  it("hernoemt en verwijdert een extra lijst; speelde die, dan wordt het scherm zwart", async () => {
    await seedPresentation(1);
    const extra = await seedExtraList("Na de match", 1);
    await run({ type: "presentation:renameList", playlistId: extra.playlistId, name: "Na afloop" });
    expect((await prisma.playlist.findUniqueOrThrow({ where: { id: extra.playlistId } })).name).toBe("Na afloop");
    await expect(run({ type: "presentation:renameList", playlistId: extra.playlistId, name: "  " })).rejects.toThrow(/presentationListName/);
    await run({ type: "presentation:startList", playlistId: extra.playlistId });
    await run({ type: "presentation:deleteList", playlistId: extra.playlistId });
    expect(await state()).toMatchObject({ presentationPlaylistId: null, presentationItemId: null });
    expect(await prisma.playlist.findUnique({ where: { id: extra.playlistId } })).toBeNull();
    expect(await prisma.playlistItem.count({ where: { id: extra.ids[0] } })).toBe(0);
    expect(await prisma.mediaItem.count({ where: { title: "Na de match 0" } })).toBe(1);
  });

  it("houdt de eerste lijst en weigert andere afspeellijsten", async () => {
    await seedPresentation(1);
    const firstList = await prisma.playlist.findUniqueOrThrow({ where: { slot: "PRESENTATION" } });
    await expect(run({ type: "presentation:deleteList", playlistId: firstList.id })).rejects.toThrow(/presentationFirstListStays/);
    const goal = await prisma.playlist.upsert({
      where: { slot: "GOAL" },
      create: { slot: "GOAL", name: "Goal celebrations" },
      update: {},
    });
    await expect(run({ type: "presentation:startList", playlistId: goal.id })).rejects.toThrow(/presentationListNotFound/);
    await expect(run({ type: "presentation:deleteList", playlistId: goal.id })).rejects.toThrow(/presentationListNotFound/);
  });

  it("bewaart de overgang en houdt de duur binnen de grenzen", async () => {
    await run({ type: "presentation:setOptions", transition: "slide", transitionMs: 99_000 });
    expect(await state()).toMatchObject({ presentationTransition: "slide", presentationTransitionMs: 5000 });
    await run({ type: "presentation:setOptions", transition: "none", transitionMs: 0 });
    expect(await state()).toMatchObject({ presentationTransition: "none", presentationTransitionMs: 100 });
  });
});
