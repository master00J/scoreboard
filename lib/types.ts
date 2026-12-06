export type PlayerList = {
  id: string;
  teamId: string;
  name: string;
};

export type Team = {
  id: string;
  name: string;
  shortName: string;
  logoPath: string | null;
  primaryColor: string;
  secondaryColor: string;
  players?: Player[];
  playerLists?: PlayerList[];
  activePlayerListId?: string | null;
};

export type AppSettings = {
  homeTeamId: string | null;
  /** Standaardmedia op het display als IDLE/PREMATCH-playlist leeg is; ontbreekt = alleen thuislogo/tekst. */
  idleFallbackMediaId?: string | null;
  /** Alleen op GET /api/settings: resolved item voor display/setup (actief). */
  idleFallbackMedia?: MediaItem | null;
  /** Alleen op GET /api/settings: naam + logo van vast thuis team. */
  homeTeamBranding?: {
    name: string;
    logoPath: string | null;
    primaryColor?: string;
    secondaryColor?: string;
  } | null;
  goalIntroVideoPath: string | null;
  /** GOAL +1 gedrag: true = score + visual, false = alleen score. */
  goalVisualHomeEnabled?: boolean;
  goalVisualAwayEnabled?: boolean;
  /** Legacy DB-kolommen; niet meer gebruikt in de display-logica. */
  firstHalfScoreboardSec: number;
  firstHalfSponsorSec: number;
  halftimeScoreboardSec: number;
  halftimeSponsorSec: number;
  secondHalfScoreboardSec: number;
  secondHalfSponsorSec: number;
  /** JSON-string; zie lib/scoreboard-theme.ts */
  scoreboardThemeJson?: string | null;
  /** "Probeer op scherm": tijdelijke indeling die het stadionscherm toont tot `…Until` (ms sinds epoch). */
  scoreboardThemePreviewJson?: string | null;
  scoreboardThemePreviewUntil?: number | null;
  /** JSON-string; zie lib/proof-of-play-brand.ts */
  proofOfPlayBrandJson?: string | null;
  /** Logisch canvas voor stadiondisplay (default 1920×1080). Pas aan voor exotische LED-formaten. */
  displayCanvasWidth?: number;
  displayCanvasHeight?: number;
  /** Scaling-modus: 'cover' (vult, kan croppen), 'contain' (alles zichtbaar, mogelijk rand), 'exact' (1:1, pixel-perfect). */
  displayScalingMode?: "cover" | "contain" | "exact";
  /** Toon safe-zone overlay op stadiondisplay (handig tijdens setup van LED-cabinets). */
  displaySafeZoneVisible?: boolean;
  displaySafeZoneMarginPx?: number;
  /** Interfacetaal: nl | en | fr | it | de. */
  uiLocale?: "nl" | "en" | "fr" | "it" | "de";
  /** JSON: sport → two_blocks | per_period | inplay_plus_breaks. Voetbal wordt genegeerd. */
  sponsorLayoutsJson?: string | null;
  /** JSON met zichtbare tabs en live-blokken per opgeslagen interfaceprofiel. */
  interfaceProfilesJson?: string | null;
  /** JSON: aftelklok naar de start en de mededeling op het stadionscherm (lib/display-extras.ts). */
  displayExtrasJson?: string | null;
  /** Telling van sponsortijd (lib/sponsor-guarantee-settings.ts). */
  sponsorGuaranteeJson?: string | null;
};

export type Player = {
  id: string;
  teamId: string;
  number: number;
  firstName: string;
  lastName: string;
  position: string | null;
  photoPath: string | null;
  isCoach: boolean;
  goalMediaId: string | null;
  goalVideoPath: string | null;
  subImagePath: string | null;
  lineupVideoPath: string | null;
  listId?: string | null;
};

export type Match = {
  id: string;
  homeTeamId: string;
  awayTeamId: string;
  homeTeam: Team;
  awayTeam: Team;
  kickoffAt: string | null;
  /** Gekoppelde media voor automatische matchsponsor vóór aftrap. */
  matchSponsorMediaId?: string | null;
  matchSponsorMedia?: MediaItem | null;
  halfDurationSec: number;
  halfBreakSec: number;
  /** Sportprofiel voor regels, periodes en klokgedrag. */
  sport: import("./sports").SportType;
  currentPeriod: number;
  periodDurationSec: number;
  homeTimeouts: number;
  awayTimeouts: number;
  /** Time-outs in Q4 bij 2:00 of minder. */
  homeLateTimeouts?: number;
  awayLateTimeouts?: number;
  /** FIBA wisselend balbezit. */
  possessionArrow?: "home" | "away" | null;
  /** Korte pauze tussen quarters, in seconden. */
  shortBreakSec?: number;
  homeFouls: number;
  awayFouls: number;
  homeSets: number;
  awaySets: number;
  /** Volleybal: wie serveert. */
  servingSide?: "home" | "away" | null;
  /** Volleybal: afgesloten sets, bv. [{home:25,away:23}]. */
  setHistory?: { home: number; away: number }[];
  /** Volleybal: gewonnen sets voor matchwinst (3 = best-of-5). */
  setsToWin?: number;
  pointsToWinSet?: number;
  pointsToWinDecider?: number;
  winBy?: number;
  /** Volleybal: technical timeout (niet meer in FIVB; optioneel per competitie). */
  technicalTimeoutsEnabled?: boolean;
  /** JSON number[] — scores waarop een TTO start, bv. [8,16]. */
  technicalTimeoutScoresJson?: string | null;
  technicalTimeoutDurationSec?: number;
  timeoutsPerSet?: number;
  timeoutDurationSec?: number;
  /**
   * Prematch: lengte van het herhalende sponsor-slotrooster (seconden).
   * 0 = automatisch: ongeveer de som van geplande «voor wedstrijd»-seconden per sponsor (min. 60).
   */
  prematchSpreadWindowSec?: number;
  /** Omroepertijd: zoveel seconden vóór de geplande aftrap stopt het sponsorrooster. 0 = tot de aftrap. */
  prematchAnnouncerSec?: number;
  status: string;
  homeScore: number;
  awayScore: number;
  /** Spelers op het veld (thuis); leeg tot API default of handmatige opstelling. */
  homeFieldPlayerIds?: string[];
  awayFieldPlayerIds?: string[];
  /** JSON strafschoppenreeks / shoot-out; lees via `parseShootout` (lib/penalty-shootout.ts). */
  shootoutJson?: string | null;
  events?: MatchEvent[];
  createdAt: string;
  /** ISO-tijdstip wanneer de wedstrijd is afgesloten; null = nog open voor live. */
  closedAt?: string | null;
};

export type MatchEvent = {
  id: string;
  matchId: string;
  type: string;
  minute: number;
  addedTime: number;
  /** Periode (helft/quarter/set) en klokstand op het scorebord bij het event. */
  period?: number | null;
  clockSec?: number | null;
  /** JSON met terugdraai-informatie (zie server/handlers). */
  metaJson?: string | null;
  teamId: string | null;
  playerInId: string | null;
  playerOutId: string | null;
  note: string | null;
  createdAt: string;
};

export type MediaItem = {
  id: string;
  type: "VIDEO" | "IMAGE";
  path: string;
  title: string;
  /** Korte, door de operator gekozen naam voor de live snelknop. */
  quickButtonLabel?: string | null;
  durationSec: number;
  sponsorName: string | null;
  sponsorId: string | null;
  active: boolean;
  /** Alleen voor VIDEO: geluid op het stadionscherm (display). */
  playAudio?: boolean;
  /** JSON array met sponsor-fases waarvoor dit media-item mag draaien. Null/leeg = alle fases. */
  sponsorPhaseTagsJson?: string | null;
  /** Technisch item (bv. auto voor speler goalVideoPath); verborgen in Media-bibliotheek. */
  hideFromLibrary?: boolean;
  /** VIDEO: high_fps / unsupported_codec / pixel_format / unsafe_encoder / playback_fault — risico op het stadionscherm; probe_failed = kop niet leesbaar. */
  playbackWarning?: string | null;
  /** JSON `MediaCheckRecord` (lib/media-health.ts): volledige decode per bestandsversie. */
  mediaCheckJson?: string | null;
  /** Knop op Display voor manuele fullscreen (waarschuwingen e.d.). */
  quickLaunch?: boolean;
  /**
   * Clubmedia: totale zendtijd per fase in seconden (JSON).
   * Null/leeg = niet in de sponsorrotatie. Alleen gebruikt zonder sponsorId.
   */
  clubPhaseBudgetJson?: string | null;
  /** Vrije notitie uit het seizoensplan voor clubmedia; de operator ziet ze live. */
  notes?: string | null;
  /** Clubmedia met meerdere bestanden: zelfde naam = één ingang in de rotatie. Null = los bestand. */
  clubGroup?: string | null;
  createdAt: string;
};

export type ScheduledMediaCue = {
  id: string;
  mediaId: string;
  media: MediaItem;
  /** Wedstrijdfase waarin deze cue mag afgaan, bv. FIRST_HALF of SECOND_HALF. */
  matchStatus: string;
  /** Matchklok in seconden vanaf start van die fase. */
  triggerSec: number;
  /** Optioneel: tot dit matchtijdstip zichtbaar (foto’s). Null = duur van het mediabestand. */
  endSec?: number | null;
  enabled: boolean;
  /** Hele rundown van deze fase herhaalt na de laatste clip. */
  loop?: boolean;
  /** Soort boeking: window | fullPlay | none (lib/sponsor-guarantee.ts `cueGuarantee`). */
  guarantee?: string | null;
  createdAt: string;
};

export type Sponsor = {
  id: string;
  name: string;
  active: boolean;
  prematchSeconds: number;
  /** Som 1e+2e helft (legacy); voor verdeling worden 1e/2e apart gebruikt. */
  matchSeconds: number;
  matchFirstHalfSeconds: number;
  matchSecondHalfSeconds: number;
  halftimeSeconds: number;
  /** Schermtijd na de wedstrijd (full time / post match). */
  postmatchSeconds: number;
  imageDefaultSec: number;
  /** JSON-array van media-id's: volgorde tijdens sponsorrotatie op display; null = uploadvolgorde. */
  sponsorPlaybackOrderJson?: string | null;
  /** JSON-object mediaId → aantal volledige weergaven per doorloop van de clip-lijst. */
  sponsorPlaybackRepeatsJson?: string | null;
  /** Minuten per sport/venster. Voetbal gebruikt de kolommen hierboven, nooit deze JSON. */
  sportBudgetsJson?: string | null;
  /** Vrije notitie uit het seizoensplan; de operator ziet ze tijdens de match. */
  notes?: string | null;
  /** Garantie van de boeking (lib/sponsor-guarantee.ts). Null = seconden, niet inhalen. */
  guaranteeJson?: string | null;
  createdAt: string;
  media?: MediaItem[];
  /**
   * Alleen in de rotatie-API: clubmedia die meedraait zonder sponsorrij, of een reeks
   * (`lib/media-sequences.ts`): bestanden die elke beurt helemaal na elkaar spelen.
   */
  rotationKind?: "sponsor" | "club" | "sequence";
};

export type SponsorSection = "prematch" | "match" | "halftime" | "postmatch";

export type PlaylistSlot =
  | "IDLE"
  | "PREMATCH"
  | "HALFTIME"
  | "POSTMATCH"
  | "GOAL"
  /** Presentatie: media zonder scorebord. */
  | "PRESENTATION";

export type Playlist = {
  id: string;
  name: string;
  slot: PlaylistSlot;
  items: PlaylistItemFull[];
};

export type PlaylistItemFull = {
  id: string;
  playlistId: string;
  mediaId: string;
  media: MediaItem;
  order: number;
  durationOverrideSec: number | null;
};
