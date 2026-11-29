"use client";

import { useEffect, useState } from "react";
import { trimmedViewBox, visibleAlphaBounds } from "@/lib/logo-trim";

/** Per beeld één keer meten: het resultaat (of null = niets bij te snijden) blijft bewaard. */
const cache = new Map<string, string | null>();
const pending = new Map<string, Promise<string | null>>();

/** Grootste zijde waarop we meten; genoeg voor de rand, en snel ook bij grote bestanden. */
const MEASURE_PX = 320;

function measure(src: string): Promise<string | null> {
  const running = pending.get(src);
  if (running) return running;
  const job = new Promise<string | null>((resolve) => {
    const img = new Image();
    img.decoding = "async";
    img.onload = () => {
      try {
        const scale = Math.min(1, MEASURE_PX / Math.max(img.naturalWidth, img.naturalHeight));
        const w = Math.max(1, Math.round(img.naturalWidth * scale));
        const h = Math.max(1, Math.round(img.naturalHeight * scale));
        const canvas = document.createElement("canvas");
        canvas.width = w;
        canvas.height = h;
        const ctx = canvas.getContext("2d", { willReadFrequently: true });
        if (!ctx) return resolve(null);
        ctx.drawImage(img, 0, 0, w, h);
        const data = ctx.getImageData(0, 0, w, h).data;
        resolve(trimmedViewBox(visibleAlphaBounds(data, w, h), w, h));
      } catch {
        // Beeld van een andere bron (geen toegang tot de pixels): gewoon het hele beeld tonen.
        resolve(null);
      }
    };
    img.onerror = () => resolve(null);
    img.src = src;
  }).then((result) => {
    cache.set(src, result);
    pending.delete(src);
    return result;
  });
  pending.set(src, job);
  return job;
}

/**
 * `object-view-box` dat de doorzichtige rand rond een logo wegsnijdt, zodat het logo zijn vak
 * vult. Null zolang er nog gemeten wordt, als het uit staat, of als het beeld geen rand heeft.
 */
export function useTrimmedLogo(src: string, enabled: boolean): string | null {
  const [box, setBox] = useState<string | null>(() => (enabled && src ? (cache.get(src) ?? null) : null));
  useEffect(() => {
    if (!enabled || !src) {
      setBox(null);
      return;
    }
    if (cache.has(src)) {
      setBox(cache.get(src) ?? null);
      return;
    }
    let alive = true;
    void measure(src).then((result) => {
      if (alive) setBox(result);
    });
    return () => {
      alive = false;
    };
  }, [src, enabled]);
  return box;
}
