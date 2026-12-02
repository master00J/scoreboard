"use client";

import { useEffect, useLayoutEffect, useRef, useState, type CSSProperties } from "react";
import { DisplayVideo } from "@/components/display-video";
import { mediaUrl } from "@/lib/media-url";
import { presentationImageSeconds, type PresentationTransition } from "@/lib/presentation";
import type { PlaylistItemFull } from "@/lib/types";

/**
 * Presentatie op het stadionscherm: alleen het gekozen item, volledig zichtbaar op zwart. Geen
 * scorebord, sponsors of meldingen. Zonder item is het scherm zwart.
 *
 * Bij een nieuw item blijft het vorige even liggen (gedempt) terwijl het nieuwe erover komt met
 * de gekozen overgang. Een lege vertoning (zwart) is ook een laag, zodat ook naar zwart vervaagt.
 *
 * `onFinished` komt één keer per vertoning: na de duur van een foto of het einde van een video,
 * en alleen als de presentatie vanzelf verder moet. Zonder `onFinished` blijft een foto staan en
 * blijft een video op het laatste beeld staan.
 */
export function PresentationScreen({
  item,
  playKey,
  audio,
  transition = "none",
  transitionMs = 0,
  onFinished,
}: {
  item: PlaylistItemFull | null;
  playKey: number;
  audio: boolean;
  transition?: PresentationTransition;
  transitionMs?: number;
  onFinished?: () => void;
}) {
  const ms = transition === "none" ? 0 : Math.max(0, transitionMs);
  const [outgoing, setOutgoing] = useState<{ key: number; item: PlaylistItemFull | null }[]>([]);
  const shownRef = useRef({ key: playKey, item });
  const timersRef = useRef(new Set<number>());

  useEffect(() => {
    const timers = timersRef.current;
    return () => {
      for (const id of timers) window.clearTimeout(id);
      timers.clear();
    };
  }, []);

  // Voor het tekenen: het vorige item onder het nieuwe leggen, en na de overgang weghalen.
  // Elke weggaande laag heeft een eigen timer, ook als er snel na elkaar geklikt wordt.
  useLayoutEffect(() => {
    const previous = shownRef.current;
    if (previous.key === playKey) return;
    shownRef.current = { key: playKey, item };
    if (ms <= 0) {
      setOutgoing([]);
      return;
    }
    setOutgoing((layers) => [...layers.filter((layer) => layer.key !== previous.key), previous].slice(-2));
    const id = window.setTimeout(() => {
      timersRef.current.delete(id);
      setOutgoing((layers) => layers.filter((layer) => layer.key !== previous.key));
    }, ms + 50);
    timersRef.current.add(id);
    // Alleen bij een nieuwe vertoning; `item` en `ms` van dat moment tellen.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [playKey]);

  // Hetzelfde item kan later binnenkomen (lijst nog niet geladen); bewaar altijd de laatste versie.
  useEffect(() => {
    if (shownRef.current.key === playKey) shownRef.current = { key: playKey, item };
  }, [item, playKey]);

  const layers = [...outgoing.filter((layer) => layer.key !== playKey), { key: playKey, item }];

  return (
    <div className="absolute inset-0 overflow-hidden bg-black" data-presentation-screen data-transition={transition}>
      <style>{PRESENTATION_KEYFRAMES}</style>
      {layers.map((layer) => {
        const live = layer.key === playKey;
        return (
          <PresentationLayer
            key={layer.key}
            item={layer.item}
            playKey={layer.key}
            live={live}
            audio={audio}
            animation={layerAnimation(transition, ms, live)}
            onFinished={live ? onFinished : undefined}
          />
        );
      })}
    </div>
  );
}

function PresentationLayer({
  item,
  playKey,
  live,
  audio,
  animation,
  onFinished,
}: {
  item: PlaylistItemFull | null;
  playKey: number;
  live: boolean;
  audio: boolean;
  animation: CSSProperties;
  onFinished?: () => void;
}) {
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const finishedRef = useRef(false);
  const videoRef = useRef<HTMLVideoElement>(null);
  const finish = () => {
    if (finishedRef.current || !onFinishedRef.current) return;
    finishedRef.current = true;
    onFinishedRef.current();
  };

  const media = item?.media ?? null;
  const imageMs = item && media?.type === "IMAGE" ? presentationImageSeconds(item) * 1000 : 0;
  const autoAdvance = !!onFinished;

  useEffect(() => {
    if (!autoAdvance || !imageMs) return;
    const id = window.setTimeout(finish, imageMs);
    return () => window.clearTimeout(id);
    // Eén timer per vertoning; `finish` leest de callback via een ref.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoAdvance, imageMs, item?.id]);

  // React zet `muted` alleen bij de start. Geluid aan of uit geldt meteen ook voor de lopende
  // video, en een video die weggaat, speelt stil uit.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = !(audio && live);
  }, [audio, live]);

  return (
    <div
      className="absolute inset-0 overflow-hidden bg-black"
      data-presentation-layer={live ? "live" : "out"}
      style={animation}
    >
      {media?.type === "IMAGE" ? (
        <img
          key={media.id}
          src={mediaUrl(media.path)}
          alt=""
          className="absolute inset-0 h-full w-full object-contain"
          draggable={false}
        />
      ) : media?.type === "VIDEO" ? (
        <DisplayVideo
          key={`${playKey}-${media.id}`}
          ref={videoRef}
          src={mediaUrl(media.path)}
          autoPlay
          muted={!(audio && live)}
          playsInline
          preload="auto"
          style={{ position: "absolute", inset: 0, width: "100%", height: "100%", objectFit: "contain" }}
          onEnded={() => {
            if (autoAdvance) finish();
          }}
          onError={() => {
            // Een kapot bestand mag de presentatie niet laten hangen.
            if (autoAdvance) finish();
          }}
        />
      ) : null}
    </div>
  );
}

/** CSS-animatie van een laag: het nieuwe item komt binnen, het vorige gaat (bij sommige overgangen) weg. */
function layerAnimation(transition: PresentationTransition, ms: number, live: boolean): CSSProperties {
  if (ms <= 0) return {};
  const half = Math.round(ms / 2);
  switch (transition) {
    case "fade":
      return live ? { animation: `arenacue-pres-fade-in ${ms}ms ease-in-out both` } : {};
    case "black":
      // Eerst het vorige naar zwart, dan het nieuwe uit zwart.
      return live
        ? { animation: `arenacue-pres-fade-in ${half}ms ease-out ${half}ms both` }
        : { animation: `arenacue-pres-fade-out ${half}ms ease-in both` };
    case "slide":
      return live
        ? { animation: `arenacue-pres-slide-in ${ms}ms cubic-bezier(0.65, 0, 0.35, 1) both` }
        : { animation: `arenacue-pres-slide-out ${ms}ms cubic-bezier(0.65, 0, 0.35, 1) both` };
    case "zoom":
      return live ? { animation: `arenacue-pres-zoom-in ${ms}ms ease-out both` } : {};
    default:
      return {};
  }
}

const PRESENTATION_KEYFRAMES = `
@keyframes arenacue-pres-fade-in { from { opacity: 0; } to { opacity: 1; } }
@keyframes arenacue-pres-fade-out { from { opacity: 1; } to { opacity: 0; } }
@keyframes arenacue-pres-slide-in { from { transform: translateX(100%); } to { transform: translateX(0); } }
@keyframes arenacue-pres-slide-out { from { transform: translateX(0); } to { transform: translateX(-100%); } }
@keyframes arenacue-pres-zoom-in { from { opacity: 0; transform: scale(1.08); } to { opacity: 1; transform: scale(1); } }
`;
