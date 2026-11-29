import { describe, expect, it } from "vitest";
import { fieldLineupFromIntroOrders } from "./intro-lineup-sync";

const base = {
  homeTeamId: "rafc",
  awayTeamId: "fcb",
  homeFieldPlayerIds: ["h1", "h2", "h3"],
  awayFieldPlayerIds: ["a1", "a2"],
  maxFieldPlayers: 3,
};

describe("intro-volgorde wordt de opstelling op het veld", () => {
  it("zet de aangepaste basis van een team als opstelling", () => {
    const result = fieldLineupFromIntroOrders({
      ...base,
      orders: { rafc: ["h4", "h2", "h1"], fcb: ["a9"] },
      editedTeamIds: ["rafc"],
    });
    expect(result.patch).toEqual({ homeFieldPlayerIds: ["h4", "h2", "h1"] });
    expect(result.skipped).toEqual([]);
  });

  it("laat een niet aangepast team staan, zodat gespeelde wissels blijven", () => {
    const result = fieldLineupFromIntroOrders({
      ...base,
      orders: { rafc: ["h1", "h2", "h3"], fcb: ["a1", "a2"] },
      editedTeamIds: [],
    });
    expect(result.patch).toEqual({});
  });

  it("slaat een ongewijzigde opstelling niet opnieuw op", () => {
    const result = fieldLineupFromIntroOrders({
      ...base,
      orders: { rafc: ["h1", "h2", "h3"] },
      editedTeamIds: ["rafc"],
    });
    expect(result.patch).toEqual({});
  });

  it("gebruikt geen lege of te lange volgorde als opstelling", () => {
    const result = fieldLineupFromIntroOrders({
      ...base,
      orders: { rafc: [], fcb: ["a1", "a2", "a3", "a4"] },
      editedTeamIds: ["rafc", "fcb"],
    });
    expect(result.patch).toEqual({});
    expect(result.skipped).toEqual([
      { teamId: "rafc", count: 0 },
      { teamId: "fcb", count: 4 },
    ]);
  });
});
