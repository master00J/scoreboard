import { createElement, type ComponentType } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import i18next from "i18next";
import { I18nextProvider, initReactI18next } from "react-i18next";
import { describe, expect, it } from "vitest";
import { CardMode } from "../../app/display/_modes/card";
import { FullTimeMode } from "../../app/display/_modes/halftime-fulltime";
import { SubstitutionMode } from "../../app/display/_modes/substitution";
import de from "./locales/de.json";
import en from "./locales/en.json";
import fr from "./locales/fr.json";
import it_ from "./locales/it.json";
import nl from "./locales/nl.json";

const player = { id: "p", number: 9, firstName: "Test", lastName: "Speler" };
const team = { name: "Thuis", shortName: "THU", primaryColor: "#000000" };
const match = { sport: "FOOTBALL", homeTeam: team, awayTeam: team, homeScore: 2, awayScore: 1 };

async function render(lng: string, component: unknown, props: Record<string, unknown>) {
  const i18n = i18next.createInstance();
  await i18n.use(initReactI18next).init({
    lng,
    resources: Object.fromEntries(
      Object.entries({ nl, en, fr, it: it_, de }).map(([k, v]) => [k, { translation: v }]),
    ),
    interpolation: { escapeValue: false },
  });
  const el = createElement(component as ComponentType<Record<string, unknown>>, props);
  return renderToStaticMarkup(createElement(I18nextProvider, { i18n }, el));
}

describe("teksten op het stadionscherm volgen de taal van de club", () => {
  it.each([
    ["nl", "Gele kaart", "Rode kaart", "UIT", "IN", "EINDE"],
    ["en", "Yellow card", "Red card", "OUT", "IN", "FULL-TIME"],
    ["fr", "Carton jaune", "Carton rouge", "SORTIE", "ENTRÉE", fr.scoreboard.fullTime],
    ["it", "Cartellino giallo", "Cartellino rosso", "ESCE", "ENTRA", it_.scoreboard.fullTime],
    ["de", "Gelbe Karte", "Rote Karte", "RAUS", "REIN", de.scoreboard.fullTime],
  ])("%s", async (lng, yellow, red, out, into, end) => {
    expect(await render(lng, CardMode, { player, color: "YELLOW", minute: 12 })).toContain(yellow);
    expect(await render(lng, CardMode, { player, color: "RED", minute: 12 })).toContain(red);
    const sub = await render(lng, SubstitutionMode, { team, playerIn: player, playerOut: player, minute: 67 });
    expect(sub).toContain(`>${out}<`);
    expect(sub).toContain(`>${into}<`);
    expect(await render(lng, FullTimeMode, { match })).toContain(`>${end}<`);
  });
});
