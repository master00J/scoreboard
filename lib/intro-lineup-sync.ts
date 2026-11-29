/**
 * De spelerintro-volgorde en de opstelling op het veld (die de wissels gebruiken) zijn
 * dezelfde basisspelers. Wat de operator bij "Intro-volgorde klaarzetten" links zet, wordt ook
 * de opstelling op het veld, zodat de eerste wissel de juiste speler van het veld haalt.
 */

export type FieldLineupPatch = {
  homeFieldPlayerIds?: string[];
  awayFieldPlayerIds?: string[];
};

export type IntroLineupSyncResult = {
  patch: FieldLineupPatch;
  /** Teams waarvan de volgorde niet als opstelling kan dienen (geen of te veel spelers). */
  skipped: { teamId: string; count: number }[];
};

function sameIds(a: readonly string[], b: readonly string[]): boolean {
  return a.length === b.length && a.every((id, i) => id === b[i]);
}

/**
 * Opstelling op het veld voor de teams die de operator in de intro-volgorde aanpaste.
 * Alleen een volgorde met 1 tot `maxFieldPlayers` spelers telt; een ongewijzigde opstelling
 * wordt niet opnieuw opgeslagen. Teams die niet aangepast zijn blijven zoals ze zijn, zodat een
 * oude volgorde nooit gespeelde wissels terugdraait.
 */
export function fieldLineupFromIntroOrders(opts: {
  homeTeamId: string;
  awayTeamId: string;
  homeFieldPlayerIds: readonly string[] | null | undefined;
  awayFieldPlayerIds: readonly string[] | null | undefined;
  orders: Readonly<Record<string, readonly string[] | undefined>>;
  editedTeamIds: Iterable<string>;
  maxFieldPlayers: number;
}): IntroLineupSyncResult {
  const patch: FieldLineupPatch = {};
  const skipped: { teamId: string; count: number }[] = [];
  const edited = new Set(opts.editedTeamIds);
  const sides = [
    { teamId: opts.homeTeamId, current: opts.homeFieldPlayerIds, key: "homeFieldPlayerIds" as const },
    { teamId: opts.awayTeamId, current: opts.awayFieldPlayerIds, key: "awayFieldPlayerIds" as const },
  ];
  for (const side of sides) {
    if (!edited.has(side.teamId)) continue;
    const order = [...new Set(opts.orders[side.teamId] ?? [])];
    if (order.length < 1 || order.length > Math.max(1, opts.maxFieldPlayers)) {
      skipped.push({ teamId: side.teamId, count: order.length });
      continue;
    }
    if (side.current && sameIds(side.current, order)) continue;
    patch[side.key] = order;
  }
  return { patch, skipped };
}
