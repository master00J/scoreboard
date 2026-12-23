/** Mededeling op het stadionscherm; bewaard naast de aftelklok in `displayExtrasJson` (lib/display-extras.ts). */
export const ANNOUNCEMENT_TEXT_MAX = 200;
export const ANNOUNCEMENT_PRESET_LIMIT = 8;
/** Seconden; 0 = tot de operator stopt. */
export const ANNOUNCEMENT_DURATIONS = [0, 30, 60, 120, 300];
const record = (value) => (value && typeof value === "object" && !Array.isArray(value) ? value : {});

export function cleanAnnouncementText(raw) {
  return typeof raw === "string" ? raw.replace(/\s+/g, " ").trim().slice(0, ANNOUNCEMENT_TEXT_MAX) : "";
}
function parseExtras(json) {
  try { return record(JSON.parse(json || "{}")); } catch { return {}; }
}
export function readAnnouncement(json) {
  const value = record(parseExtras(json).announcement);
  const text = cleanAnnouncementText(value.text);
  const until = Number(value.until);
  const presets = (Array.isArray(value.presets) ? value.presets : []).map(cleanAnnouncementText).filter(Boolean);
  return {
    active: value.active === true && !!text,
    text,
    position: value.position === "top" ? "top" : "bottom",
    tone: value.tone === "alert" ? "alert" : "neutral",
    until: value.until != null && Number.isFinite(until) && until > 0 ? until : null,
    presets: [...new Set(presets)].slice(0, ANNOUNCEMENT_PRESET_LIMIT),
  };
}
/** Past alleen de mededeling aan; de aftelklok en al het andere in de instelling blijven staan. */
export function changeAnnouncement(json, patch) {
  const current = readAnnouncement(json);
  return JSON.stringify({ ...parseExtras(json), announcement: { ...current, ...(typeof patch === "function" ? patch(current) : patch) } });
}
export function announcementVisible(announcement, now) {
  return announcement.active && (announcement.until == null || announcement.until > now);
}
/**
 * De tijd op de wedstrijd-pc. Het stadionscherm haalt een mededeling weg volgens de klok van de pc,
 * en de klok van een telefoon kan daar minuten van afwijken.
 */
export function desktopNow(snapshot, now = Date.now()) {
  const sample = snapshot?.timerElapsedAtMs, received = snapshot?._receivedAtMs;
  return Number.isFinite(sample) && Number.isFinite(received) ? sample + (now - received) : now;
}
