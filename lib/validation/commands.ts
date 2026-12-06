import { z } from "zod";

export const DisplayMode = z.enum([
  "IDLE",
  "TEAM_INTRO",
  "PLAYER_INTRO",
  "MATCH",
  "SPONSOR_ROTATION",
  "GOAL",
  "GOAL_INTRO_VIDEO",
  "GOAL_PLAYER_VIDEO",
  "SUBSTITUTION",
  "CARD",
  "HALFTIME",
  "FULLTIME",
  "SPONSOR",
  "BLACKOUT",
  "CUSTOM",
]);
export type DisplayModeT = z.infer<typeof DisplayMode>;

export const MatchStatus = z.enum([
  "SETUP",
  "PREMATCH",
  "FIRST_HALF",
  "HALF_TIME",
  "SECOND_HALF",
  "EXTRA_TIME",
  "FULL_TIME",
  "POST_MATCH",
]);
export type MatchStatusT = z.infer<typeof MatchStatus>;

export const CommandSchema = z.discriminatedUnion("type", [
  z.object({ type: z.literal("timer:start") }),
  z.object({ type: z.literal("timer:pause") }),
  z.object({ type: z.literal("timer:adjust"), deltaSec: z.number().int().min(-7200).max(7200) }),
  z.object({ type: z.literal("timer:set"), seconds: z.number().int().nonnegative().max(24 * 3600) }),
  z.object({
    type: z.literal("timer:preset"),
    preset: z.enum(["FIRST_HALF", "SECOND_HALF", "ET1", "ET2"]),
  }),
  z.object({
    type: z.literal("timer:setAddedTime"),
    minutes: z.number().int().min(0).max(30),
  }),
  z.object({ type: z.literal("shotclock:start") }),
  z.object({ type: z.literal("shotclock:pause") }),
  z.object({ type: z.literal("shotclock:off") }),
  z.object({ type: z.literal("shotclock:setEnabled"), enabled: z.boolean() }),
  z.object({
    type: z.literal("shotclock:reset"),
    seconds: z.number().int().min(1).max(99).optional(),
  }),
  z.object({
    type: z.literal("shotclock:set"),
    seconds: z.number().int().min(0).max(99),
  }),
  z.object({ type: z.literal("match:setActive"), matchId: z.string().nullable() }),
  z.object({ type: z.literal("match:setStatus"), status: MatchStatus }),
  z.object({
    type: z.literal("sport:setPeriod"),
    period: z.number().int().min(1).max(9),
  }),
  z.object({
    type: z.literal("sport:statAdjust"),
    stat: z.enum(["timeout", "foul", "set"]),
    side: z.enum(["home", "away"]),
    delta: z.number().int().min(-10).max(10),
  }),
  z.object({
    type: z.literal("score:set"),
    homeScore: z.number().int().nonnegative(),
    awayScore: z.number().int().nonnegative(),
  }),
  z.object({
    type: z.literal("score:adjust"),
    side: z.enum(["home", "away"]),
    delta: z.number().int().min(-99).max(99),
  }),
  z.object({
    type: z.literal("goal:prepare"),
    side: z.enum(["home", "away"]),
  }),
  z.object({ type: z.literal("goal:cancel") }),
  z.object({
    type: z.literal("goal:trigger"),
    side: z.enum(["home", "away"]),
    scorerId: z.string().optional(),
    assistId: z.string().optional(),
  }),
  z.object({
    type: z.literal("sub:trigger"),
    teamId: z.string(),
    playerOutId: z.string(),
    playerInId: z.string(),
  }),
  z.object({
    type: z.literal("sub:triggerBatch"),
    substitutions: z
      .array(
        z.object({
          teamId: z.string(),
          playerOutId: z.string(),
          playerInId: z.string(),
        }),
      )
      .min(1),
  }),
  z.object({ type: z.literal("sub:queueAdvance") }),
  z.object({
    type: z.literal("sport:setServing"),
    side: z.enum(["home", "away"]),
  }),
  z.object({
    type: z.literal("sport:setPossession"),
    side: z.enum(["home", "away"]),
  }),
  z.object({ type: z.literal("sport:resumePlay") }),
  z.object({
    type: z.literal("timeout:start"),
    side: z.enum(["home", "away", "technical"]),
    /** Afwijkende duur (s); standaard uit het sportprofiel. */
    seconds: z.number().int().min(5).max(600).optional(),
    /** Ook de teamteller verhogen (standaard true voor home/away). */
    countAgainstTeam: z.boolean().optional(),
  }),
  z.object({ type: z.literal("timeout:clear") }),
  z.object({
    type: z.literal("penalty:start"),
    side: z.enum(["home", "away"]),
    seconds: z.number().int().min(1).max(600),
  }),
  z.object({
    type: z.literal("penalty:pause"),
    side: z.enum(["home", "away"]),
  }),
  z.object({
    type: z.literal("penalty:clear"),
    side: z.enum(["home", "away"]),
  }),
  z.object({
    type: z.literal("shootout:start"),
    firstSide: z.enum(["home", "away"]),
    rounds: z.number().int().min(1).max(10).optional(),
  }),
  z.object({
    type: z.literal("shootout:kick"),
    side: z.enum(["home", "away"]),
    scored: z.boolean(),
  }),
  z.object({ type: z.literal("shootout:undo") }),
  z.object({ type: z.literal("shootout:setVisible"), visible: z.boolean() }),
  z.object({ type: z.literal("shootout:clear") }),
  z.object({
    type: z.literal("card:trigger"),
    teamId: z.string(),
    playerId: z.string(),
    color: z.enum(["YELLOW", "RED", "GREEN"]),
    /** Tweede gele kaart: toon geel en rood samen, ook als de eerste gele niet in de app staat. */
    secondYellow: z.boolean().optional(),
  }),
  z.object({
    type: z.literal("display:setMode"),
    mode: DisplayMode,
    meta: z
      .object({
        activePlayerId: z.string().nullable().optional(),
        activeMediaId: z.string().nullable().optional(),
        persistSponsorPreference: z.boolean().optional(),
        /** Losse clip: null = één keer, 0 = herhalen tot Stop media, anders zoveel seconden. */
        mediaHoldSec: z.number().int().min(0).max(86400).nullable().optional(),
      })
      .optional(),
  }),
  z.object({ type: z.literal("display:blackout") }),
  z.object({
    type: z.literal("display:setExternalCapture"),
    sourceId: z.string().nullable(),
  }),
  z.object({
    type: z.literal("display:setExternalCaptureToDisplay"),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("display:setExternalCaptureAudio"),
    enabled: z.boolean(),
  }),
  z.object({ type: z.literal("display:requestSnapshot") }),
  /** Presentatie aan of uit: aan toont het stadionscherm alleen de presentatie, geen scorebord. */
  z.object({ type: z.literal("presentation:setActive"), active: z.boolean() }),
  /** Dit item uit een presentatielijst op het scherm (die lijst speelt dan); null = zwart. */
  z.object({ type: z.literal("presentation:show"), itemId: z.string().nullable() }),
  /** Deze presentatielijst vanaf het eerste item op het scherm. */
  z.object({ type: z.literal("presentation:startList"), playlistId: z.string().min(1) }),
  z.object({ type: z.literal("presentation:createList"), name: z.string().max(200) }),
  z.object({ type: z.literal("presentation:renameList"), playlistId: z.string().min(1), name: z.string().max(200) }),
  /** Extra lijst weg (de items erin ook, de media blijven in de bibliotheek). De eerste lijst blijft. */
  z.object({ type: z.literal("presentation:deleteList"), playlistId: z.string().min(1) }),
  z.object({
    type: z.literal("presentation:step"),
    direction: z.enum(["next", "prev"]),
    /** Vanzelf verder na een item: alleen als die vertoning nog op het scherm staat. */
    expectPlayKey: z.number().int().optional(),
  }),
  z.object({
    type: z.literal("presentation:setOptions"),
    auto: z.boolean().optional(),
    loop: z.boolean().optional(),
    audio: z.boolean().optional(),
    transition: z.enum(["none", "fade", "black", "slide", "zoom"]).optional(),
    transitionMs: z.number().int().min(0).max(60_000).optional(),
  }),
  z.object({
    type: z.literal("display:setSafeMode"),
    enabled: z.boolean(),
  }),
  z.object({
    type: z.literal("event:undo"),
    eventId: z.string(),
  }),
]);
export type Command = z.infer<typeof CommandSchema>;
