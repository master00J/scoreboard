"use client";

import { useTranslation } from "react-i18next";
import { Images, Trophy } from "lucide-react";
import { CLUB_BRAND } from "@/lib/club-brand";

export type AppMode = "match" | "presentation";

/** Bewaard per venster, zodat herladen niet opnieuw vraagt; een nieuwe start vraagt wel. */
const APP_MODE_KEY = "arenacue:app-mode";

export function readAppMode(): AppMode | null {
  try {
    const value = window.sessionStorage.getItem(APP_MODE_KEY);
    return value === "match" || value === "presentation" ? value : null;
  } catch {
    return null;
  }
}

export function rememberAppMode(mode: AppMode): void {
  try {
    window.sessionStorage.setItem(APP_MODE_KEY, mode);
  } catch {
    /* Zonder opslag vraagt de app na herladen gewoon opnieuw. */
  }
}

/**
 * Keuze bij het opstarten: een wedstrijd (scorebord en alles erbij) of een presentatie (alleen
 * media op het scherm). Tot er gekozen is, verandert er niets aan het stadionscherm.
 */
export function StartupModeChooser({ onChoose }: { onChoose: (mode: AppMode) => void }) {
  const { t } = useTranslation();
  const options: { mode: AppMode; title: string; hint: string; icon: typeof Trophy }[] = [
    { mode: "match", title: t("startup.match"), hint: t("startup.matchHint"), icon: Trophy },
    { mode: "presentation", title: t("startup.presentation"), hint: t("startup.presentationHint"), icon: Images },
  ];
  return (
    <div className="flex min-h-0 flex-1 flex-col items-center justify-center gap-8 p-6" data-startup-chooser>
      {CLUB_BRAND ? (
        <img src={CLUB_BRAND.headerLogoSrc} alt={t("shell.clubName")} className="h-24 w-auto" draggable={false} />
      ) : null}
      <h1 className="text-2xl font-black">{t("startup.title")}</h1>
      <div className="grid w-full max-w-3xl gap-4 sm:grid-cols-2">
        {options.map(({ mode, title, hint, icon: Icon }) => (
          <button
            key={mode}
            type="button"
            data-startup-option={mode}
            onClick={() => onChoose(mode)}
            className="flex flex-col items-center gap-3 rounded-2xl border border-border bg-card p-8 text-center shadow-lg shadow-black/10 transition hover:border-primary hover:bg-primary/10 focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary"
          >
            <Icon className="size-12 text-primary" />
            <span className="text-2xl font-black">{title}</span>
            <span className="text-sm text-muted-foreground">{hint}</span>
          </button>
        ))}
      </div>
    </div>
  );
}
