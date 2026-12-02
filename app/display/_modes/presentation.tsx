"use client";

import { useEffect, useRef } from "react";
import { DisplayVideo } from "@/components/display-video";
import { mediaUrl } from "@/lib/media-url";
import { presentationImageSeconds } from "@/lib/presentation";
import type { PlaylistItemFull } from "@/lib/types";

/**
 * Presentatie op het stadionscherm: alleen het gekozen item, volledig zichtbaar op zwart. Geen
 * scorebord, sponsors of meldingen. Zonder item is het scherm zwart.
 *
 * `onFinished` komt één keer per vertoning: na de duur van een foto of het einde van een video,
 * en alleen als de presentatie vanzelf verder moet. Zonder `onFinished` blijft een foto staan en
 * blijft een video op het laatste beeld staan.
 */
export function PresentationScreen({
  item,
  playKey,
  audio,
  onFinished,
}: {
  item: PlaylistItemFull | null;
  playKey: number;
  audio: boolean;
  onFinished?: () => void;
}) {
  const onFinishedRef = useRef(onFinished);
  onFinishedRef.current = onFinished;
  const finishedKeyRef = useRef<number | null>(null);
  const videoRef = useRef<HTMLVideoElement>(null);
  const finish = () => {
    if (finishedKeyRef.current === playKey) return;
    finishedKeyRef.current = playKey;
    onFinishedRef.current?.();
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
  }, [autoAdvance, imageMs, playKey, item?.id]);

  // React zet `muted` alleen bij de start; Geluid aan of uit geldt meteen ook voor de lopende video.
  useEffect(() => {
    if (videoRef.current) videoRef.current.muted = !audio;
  }, [audio, playKey]);

  return (
    <div className="absolute inset-0 overflow-hidden bg-black" data-presentation-screen>
      {media?.type === "IMAGE" ? (
        <img
          key={`${playKey}-${media.id}`}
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
          muted={!audio}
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
