"use client";

import { useEffect, useMemo, useState } from "react";
import { useTranslation } from "react-i18next";
import {
  ArrowDown,
  ArrowUp,
  Film,
  ImageIcon,
  ListPlus,
  Play,
  Plus,
  RotateCcw,
  SkipBack,
  SkipForward,
  Square,
  Trash2,
  X,
} from "lucide-react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { toast } from "@/components/ui/toast";
import { useApi } from "@/lib/use-api";
import { useDisplayStore } from "@/lib/store";
import { sendCommand } from "@/lib/use-socket";
import { isElectron, selectFilesViaDialog } from "@/lib/electron";
import { mediaUrl } from "@/lib/media-url";
import { clampMediaDurationSec, readVideoDuration } from "@/lib/media-duration";
import {
  MAX_PRESENTATION_TRANSITION_MS,
  MIN_PRESENTATION_TRANSITION_MS,
  PRESENTATION_SLOT,
  PRESENTATION_TRANSITIONS,
  normalizePresentationTransition,
  presentationImageSeconds,
  presentationTransitionMs,
  sortPresentationLists,
  type PresentationTransition,
} from "@/lib/presentation";
import type { MediaItem, Playlist, PlaylistItemFull } from "@/lib/types";
import { LivePreviewPanel } from "./match-tab-grid";

const DEFAULT_IMAGE_SEC = 10;

/**
 * Presentatie: media klaarzetten en afspelen op het stadionscherm, zonder scorebord. De club kan
 * meerdere lijsten maken (bv. "Voor de match", "Rust") en er met één klik tussen wisselen. Wat op
 * het scherm staat, welke lijst speelt en hoe het verder gaat, staat in de schermtoestand.
 */
export function PresentationPanel() {
  const { t } = useTranslation();
  const state = useDisplayStore((s) => s.state);
  const { data: playlists, reload: reloadPlaylists } = useApi<Playlist[]>("/api/playlists");
  const { data: mediaRaw, reload: reloadMedia } = useApi<MediaItem[]>("/api/media");
  const [search, setSearch] = useState("");
  const [adding, setAdding] = useState(false);

  // Elke wijziging (ook vanop een ander paneel) verplaatst de stempel; dan de lijst opnieuw lezen.
  useEffect(() => {
    reloadPlaylists();
  }, [state?.updatedAt, reloadPlaylists]);

  const lists = useMemo(() => sortPresentationLists(playlists ?? []), [playlists]);
  const liveList =
    lists.find((list) => list.id === state?.presentationPlaylistId) ??
    lists.find((list) => list.slot === PRESENTATION_SLOT) ??
    null;
  const liveItems: PlaylistItemFull[] = liveList?.items ?? [];
  // De lijst die je bewerkt; standaard de lijst die speelt.
  const [viewId, setViewId] = useState<string | null>(null);
  const viewList = lists.find((list) => list.id === viewId) ?? liveList;
  const items: PlaylistItemFull[] = viewList?.items ?? [];
  const currentId = state?.presentationItemId ?? null;
  const current = lists.flatMap((list) => list.items).find((item) => item.id === currentId) ?? null;
  const listName = (list: Playlist) =>
    list.slot === PRESENTATION_SLOT && list.name === "Presentation" ? t("presentation.firstListName") : list.name;

  const transition = normalizePresentationTransition(state?.presentationTransition);
  const transitionSec = presentationTransitionMs("fade", state?.presentationTransitionMs) / 1000;

  const library = useMemo(() => {
    const q = search.trim().toLowerCase();
    return (mediaRaw ?? []).filter(
      (m) => !m.hideFromLibrary && (!q || m.title.toLowerCase().includes(q) || (m.sponsorName ?? "").toLowerCase().includes(q)),
    );
  }, [mediaRaw, search]);

  async function run(cmd: Parameters<typeof sendCommand>[0]) {
    const res = (await sendCommand(cmd)) as { ok?: boolean; result?: unknown } | undefined;
    if (res && res.ok === false) toast({ title: t("shell.commandFailed"), variant: "error" });
    return res;
  }

  async function createList() {
    const name = t("presentation.newListName", { n: lists.length + 1 });
    const res = await run({ type: "presentation:createList", name });
    const created = (res?.result ?? null) as { playlistId?: string } | null;
    if (created?.playlistId) setViewId(created.playlistId);
    reloadPlaylists();
  }

  async function renameList(list: Playlist, raw: string) {
    const name = raw.trim();
    if (!name || name === listName(list)) return;
    await run({ type: "presentation:renameList", playlistId: list.id, name });
    reloadPlaylists();
  }

  async function deleteList(list: Playlist) {
    if (!window.confirm(t("presentation.deleteListConfirm", { name: listName(list) }))) return;
    await run({ type: "presentation:deleteList", playlistId: list.id });
    setViewId(null);
    reloadPlaylists();
  }

  function setTransitionSec(raw: string) {
    const sec = Number(raw.replace(",", "."));
    if (!Number.isFinite(sec)) return;
    const ms = presentationTransitionMs("fade", sec * 1000);
    if (ms === presentationTransitionMs("fade", state?.presentationTransitionMs)) return;
    void run({ type: "presentation:setOptions", transitionMs: ms });
  }

  async function addToPresentation(mediaId: string) {
    if (!viewList) throw new Error("no list");
    const res = await fetch(`/api/playlists/${viewList.slot}`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ mediaId }),
    });
    if (!res.ok) throw new Error(await res.text());
  }

  async function addFiles() {
    const paths = await selectFilesViaDialog({
      title: t("presentation.addFiles"),
      filters: [
        { name: t("media.filterMedia"), extensions: ["mp4", "webm", "mov", "avi", "jpg", "jpeg", "png", "gif", "webp"] },
      ],
      multiSelections: true,
    });
    if (paths.length === 0) return;
    setAdding(true);
    for (const filePath of paths) {
      const name = filePath.replace(/.*[/\\]/, "");
      try {
        const isVideo = /\.(mp4|webm|mov|avi)$/i.test(name);
        const durationSec = isVideo
          ? Math.round(await readVideoDuration(mediaUrl(filePath)))
          : clampMediaDurationSec(DEFAULT_IMAGE_SEC);
        const res = await fetch("/api/media", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ type: isVideo ? "VIDEO" : "IMAGE", path: filePath, title: name, durationSec }),
        });
        if (!res.ok) throw new Error(await res.text());
        const created = (await res.json()) as { id: string };
        await addToPresentation(created.id);
      } catch {
        toast({ title: t("presentation.addFailed", { name }), variant: "error" });
      }
    }
    setAdding(false);
    reloadMedia();
    reloadPlaylists();
  }

  async function addFromLibrary(media: MediaItem) {
    try {
      await addToPresentation(media.id);
      reloadPlaylists();
    } catch {
      toast({ title: t("presentation.addFailed", { name: media.title }), variant: "error" });
    }
  }

  async function move(index: number, delta: number) {
    const target = index + delta;
    if (target < 0 || target >= items.length) return;
    const order = items.map((item) => item.id);
    [order[index], order[target]] = [order[target], order[index]];
    if (!viewList) return;
    await fetch(`/api/playlists/${viewList.slot}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ order }),
    });
    reloadPlaylists();
  }

  async function remove(item: PlaylistItemFull) {
    if (item.id === currentId) await run({ type: "presentation:show", itemId: null });
    await fetch(`/api/playlists/items/${item.id}`, { method: "DELETE" });
    reloadPlaylists();
  }

  async function setDuration(item: PlaylistItemFull, raw: string) {
    const value = Math.round(Number(raw));
    if (!Number.isFinite(value) || value < 1) return;
    if (value === presentationImageSeconds(item)) return;
    await fetch(`/api/playlists/items/${item.id}`, {
      method: "PATCH",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ durationOverrideSec: value }),
    });
    reloadPlaylists();
  }

  const option = (key: "auto" | "loop" | "audio", checked: boolean, label: string, help?: string) => (
    <label className="flex cursor-pointer items-start gap-2 text-sm">
      <input
        type="checkbox"
        className="mt-1"
        checked={checked}
        data-presentation-option={key}
        onChange={(e) => void run({ type: "presentation:setOptions", [key]: e.target.checked })}
      />
      <span>
        {label}
        {help ? <span className="block text-xs text-muted-foreground">{help}</span> : null}
      </span>
    </label>
  );

  return (
    <div className="grid min-h-0 flex-1 gap-4 overflow-y-auto pb-4 xl:grid-cols-[minmax(0,1fr)_minmax(0,1.1fr)]" data-presentation-panel>
      <div className="flex min-w-0 flex-col gap-4">
        <section className="rounded-xl border border-border bg-card p-4">
          <h2 className="text-lg font-semibold">{t("presentation.title")}</h2>
          <p className="mt-1 text-sm text-muted-foreground">{t("presentation.intro")}</p>
        </section>

        <div className="aspect-video w-full">
          <LivePreviewPanel embedInControl active />
        </div>

        <section className="flex flex-col gap-3 rounded-xl border border-border bg-card p-4">
          <div className="text-xs uppercase tracking-widest text-muted-foreground">{t("presentation.onScreen")}</div>
          <div className="truncate text-base font-semibold" data-presentation-now>
            {current ? current.media.title : t("presentation.nothing")}
          </div>
          {liveList ? (
            <div className="-mt-2 truncate text-xs text-muted-foreground" data-presentation-live-list>
              {t("presentation.playingList", { name: listName(liveList) })}
            </div>
          ) : null}
          <div className="flex flex-wrap gap-2">
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              disabled={liveItems.length === 0}
              onClick={() => void run({ type: "presentation:step", direction: "prev" })}
            >
              <SkipBack className="size-4" />
              {t("presentation.prev")}
            </Button>
            <Button
              type="button"
              className="gap-2"
              disabled={liveItems.length === 0}
              data-presentation-next
              onClick={() => void run({ type: "presentation:step", direction: "next" })}
            >
              {current ? <SkipForward className="size-4" /> : <Play className="size-4" />}
              {current ? t("presentation.next") : t("presentation.start")}
            </Button>
            <Button
              type="button"
              variant="outline"
              className="gap-2"
              disabled={!current}
              onClick={() => void run({ type: "presentation:show", itemId: null })}
            >
              <Square className="size-4" />
              {t("presentation.black")}
            </Button>
          </div>
          {lists.length > 1 ? (
            <div className="flex flex-col gap-2 border-t border-border pt-3">
              <div className="text-xs uppercase tracking-widest text-muted-foreground">{t("presentation.switchList")}</div>
              <div className="flex flex-wrap gap-2">
                {lists.map((list) => {
                  const playing = list.id === liveList?.id;
                  return (
                    <Button
                      key={list.id}
                      type="button"
                      size="sm"
                      variant={playing ? "default" : "outline"}
                      className="max-w-full gap-1.5"
                      title={t("presentation.startListHelp")}
                      data-presentation-start-list={list.id}
                      disabled={list.items.length === 0}
                      onClick={() => void run({ type: "presentation:startList", playlistId: list.id })}
                    >
                      <Play className="size-3.5 shrink-0" />
                      <span className="truncate">{listName(list)}</span>
                      <span className="shrink-0 tabular-nums opacity-70">{list.items.length}</span>
                    </Button>
                  );
                })}
              </div>
            </div>
          ) : null}
          <div className="grid gap-2 border-t border-border pt-3 sm:grid-cols-[minmax(0,1fr)_auto]">
            <label className="flex flex-col gap-1 text-sm">
              <span>{t("presentation.transition")}</span>
              <select
                value={transition}
                data-presentation-transition
                onChange={(e) =>
                  void run({ type: "presentation:setOptions", transition: e.target.value as PresentationTransition })
                }
                className="h-9 w-full rounded-md border border-input bg-background px-3 text-sm"
              >
                {PRESENTATION_TRANSITIONS.map((value) => (
                  <option key={value} value={value}>
                    {t(`presentation.transition_${value}`)}
                  </option>
                ))}
              </select>
            </label>
            <label className="flex flex-col gap-1 text-sm">
              <span>{t("presentation.transitionDuration")}</span>
              <Input
                key={`${transitionSec}`}
                type="number"
                min={MIN_PRESENTATION_TRANSITION_MS / 1000}
                max={MAX_PRESENTATION_TRANSITION_MS / 1000}
                step={0.1}
                disabled={transition === "none"}
                defaultValue={transitionSec}
                data-presentation-transition-sec
                onBlur={(e) => setTransitionSec(e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") setTransitionSec(e.currentTarget.value);
                }}
                className="h-9 w-24 tabular-nums"
              />
            </label>
          </div>
          <div className="flex flex-col gap-2 border-t border-border pt-3">
            {option("auto", state?.presentationAuto ?? true, t("presentation.auto"), t("presentation.autoHelp"))}
            {option("loop", state?.presentationLoop ?? true, t("presentation.loop"))}
            {option("audio", state?.presentationAudio ?? true, t("presentation.audio"))}
          </div>
        </section>
      </div>

      <div className="flex min-w-0 flex-col gap-4">
        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center gap-2" role="tablist" aria-label={t("presentation.listsTitle")}>
            {lists.map((list) => {
              const selected = list.id === viewList?.id;
              const playing = list.id === liveList?.id;
              return (
                <button
                  key={list.id}
                  type="button"
                  role="tab"
                  aria-selected={selected}
                  data-presentation-list-tab={list.id}
                  onClick={() => setViewId(list.id)}
                  className={`flex max-w-[14rem] items-center gap-1.5 rounded-full border px-3 py-1 text-sm transition ${
                    selected ? "border-primary bg-primary/15 font-semibold" : "border-border bg-background/60 hover:border-primary/60"
                  }`}
                >
                  {playing ? <span className="size-2 shrink-0 rounded-full bg-primary" aria-hidden /> : null}
                  <span className="truncate">{listName(list)}</span>
                </button>
              );
            })}
            <Button type="button" size="sm" variant="ghost" className="gap-1" data-presentation-new-list onClick={() => void createList()}>
              <ListPlus className="size-4" />
              {t("presentation.newList")}
            </Button>
          </div>
          {viewList ? (
            <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-border pt-3">
              <Input
                key={`${viewList.id}-${viewList.name}`}
                defaultValue={listName(viewList)}
                aria-label={t("presentation.listName")}
                data-presentation-list-name
                onBlur={(e) => void renameList(viewList, e.target.value)}
                onKeyDown={(e) => {
                  if (e.key === "Enter") e.currentTarget.blur();
                }}
                className="h-8 min-w-0 flex-1 text-sm font-semibold"
              />
              <Button
                type="button"
                size="sm"
                variant="outline"
                className="gap-1"
                disabled={items.length === 0}
                data-presentation-play-list={viewList.id}
                onClick={() => void run({ type: "presentation:startList", playlistId: viewList.id })}
              >
                {viewList.id === liveList?.id ? <RotateCcw className="size-3.5" /> : <Play className="size-3.5" />}
                {viewList.id === liveList?.id ? t("presentation.restartList") : t("presentation.playList")}
              </Button>
              {viewList.slot !== PRESENTATION_SLOT ? (
                <Button
                  type="button"
                  size="sm"
                  variant="ghost"
                  aria-label={t("presentation.deleteList")}
                  title={t("presentation.deleteList")}
                  data-presentation-delete-list={viewList.id}
                  onClick={() => void deleteList(viewList)}
                >
                  <Trash2 className="size-4" />
                </Button>
              ) : null}
            </div>
          ) : null}
          <div className="mt-3 flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{t("presentation.listTitle")}</h3>
            {isElectron ? (
              <Button type="button" size="sm" className="gap-2" disabled={adding} onClick={() => void addFiles()}>
                <Plus className="size-4" />
                {adding ? t("presentation.adding") : t("presentation.addFiles")}
              </Button>
            ) : null}
          </div>
          {items.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("presentation.listEmpty")}</p>
          ) : (
            <ol className="mt-3 flex flex-col gap-2">
              {items.map((item, index) => {
                const live = item.id === currentId;
                return (
                  <li
                    key={item.id}
                    data-presentation-item={item.id}
                    className={`flex items-center gap-3 rounded-lg border p-2 ${
                      live ? "border-primary bg-primary/10" : "border-border bg-background/60"
                    }`}
                  >
                    <span className="w-6 shrink-0 text-center font-mono text-xs text-muted-foreground">{index + 1}</span>
                    <MediaThumb media={item.media} />
                    <div className="min-w-0 flex-1">
                      <div className="truncate text-sm font-medium">{item.media.title}</div>
                      <div className="flex items-center gap-2 text-xs text-muted-foreground">
                        {item.media.type === "VIDEO" ? (
                          <span>
                            {t("presentation.video")} · {Math.round(item.media.durationSec)} {t("presentation.seconds")}
                          </span>
                        ) : (
                          <label className="flex items-center gap-1">
                            {t("presentation.image")} ·
                            <Input
                              key={`${item.id}-${presentationImageSeconds(item)}`}
                              type="number"
                              min={1}
                              aria-label={t("presentation.durationLabel")}
                              defaultValue={presentationImageSeconds(item)}
                              onBlur={(e) => void setDuration(item, e.target.value)}
                              className="h-7 w-16 px-2 text-xs tabular-nums"
                            />
                            {t("presentation.seconds")}
                          </label>
                        )}
                        {live ? <span className="font-semibold text-primary">{t("presentation.onScreen")}</span> : null}
                      </div>
                    </div>
                    <div className="flex shrink-0 items-center gap-1">
                      <Button
                        type="button"
                        size="sm"
                        variant={live ? "secondary" : "outline"}
                        className="gap-1"
                        data-presentation-show={item.id}
                        onClick={() => void run({ type: "presentation:show", itemId: item.id })}
                      >
                        <Play className="size-3.5" />
                        {t("presentation.show")}
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t("presentation.moveUp")}
                        disabled={index === 0}
                        onClick={() => void move(index, -1)}
                      >
                        <ArrowUp className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t("presentation.moveDown")}
                        disabled={index === items.length - 1}
                        onClick={() => void move(index, 1)}
                      >
                        <ArrowDown className="size-4" />
                      </Button>
                      <Button
                        type="button"
                        size="sm"
                        variant="ghost"
                        aria-label={t("presentation.remove")}
                        onClick={() => void remove(item)}
                      >
                        <X className="size-4" />
                      </Button>
                    </div>
                  </li>
                );
              })}
            </ol>
          )}
        </section>

        <section className="rounded-xl border border-border bg-card p-4">
          <div className="flex flex-wrap items-center justify-between gap-2">
            <h3 className="text-base font-semibold">{t("presentation.libraryTitle")}</h3>
            <Input
              value={search}
              onChange={(e) => setSearch(e.target.value)}
              placeholder={t("presentation.search")}
              className="h-8 w-48 text-sm"
            />
          </div>
          {library.length === 0 ? (
            <p className="mt-3 text-sm text-muted-foreground">{t("presentation.libraryEmpty")}</p>
          ) : (
            <ul className="mt-3 grid max-h-[28rem] gap-2 overflow-y-auto sm:grid-cols-2">
              {library.map((media) => (
                <li key={media.id} className="flex items-center gap-2 rounded-lg border border-border bg-background/60 p-2">
                  <MediaThumb media={media} />
                  <div className="min-w-0 flex-1 truncate text-sm">{media.title}</div>
                  <Button
                    type="button"
                    size="sm"
                    variant="outline"
                    className="shrink-0 gap-1"
                    data-presentation-add={media.id}
                    onClick={() => void addFromLibrary(media)}
                  >
                    <Plus className="size-3.5" />
                    {t("presentation.add")}
                  </Button>
                </li>
              ))}
            </ul>
          )}
        </section>
      </div>
    </div>
  );
}

function MediaThumb({ media }: { media: MediaItem }) {
  return (
    <div className="grid h-10 w-16 shrink-0 place-items-center overflow-hidden rounded bg-black">
      {media.type === "IMAGE" ? (
        <img src={mediaUrl(media.path)} alt="" className="h-full w-full object-contain" loading="lazy" draggable={false} />
      ) : media.type === "VIDEO" ? (
        <Film className="size-5 text-muted-foreground" />
      ) : (
        <ImageIcon className="size-5 text-muted-foreground" />
      )}
    </div>
  );
}
