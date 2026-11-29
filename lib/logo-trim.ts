/**
 * Logo's komen vaak als vierkant beeld met een brede doorzichtige rand rond het eigenlijke logo.
 * Op het scherm past de app het hele beeld in het vak, rand inbegrepen, waardoor het logo veel
 * kleiner oogt dan het vak. Hier staat de rekenkunde om alleen het zichtbare deel te tonen
 * (CSS `object-view-box`), zonder het bestand aan te passen.
 */

export type PixelBounds = { x: number; y: number; width: number; height: number };

/** Kleinste rechthoek met pixels die zichtbaar zijn (alfa boven de drempel), of null als alles leeg is. */
export function visibleAlphaBounds(
  rgba: ArrayLike<number>,
  width: number,
  height: number,
  alphaThreshold = 12,
): PixelBounds | null {
  let minX = width;
  let minY = height;
  let maxX = -1;
  let maxY = -1;
  for (let y = 0; y < height; y++) {
    for (let x = 0; x < width; x++) {
      if (rgba[(y * width + x) * 4 + 3]! > alphaThreshold) {
        if (x < minX) minX = x;
        if (x > maxX) maxX = x;
        if (y < minY) minY = y;
        if (y > maxY) maxY = y;
      }
    }
  }
  if (maxX < 0) return null;
  return { x: minX, y: minY, width: maxX - minX + 1, height: maxY - minY + 1 };
}

/**
 * `object-view-box` dat alleen het zichtbare deel toont, met een kleine marge zodat het logo niet
 * tegen de rand van zijn vak plakt. Null als er (bijna) geen rand is: dan blijft het beeld gewoon.
 */
export function trimmedViewBox(
  bounds: PixelBounds | null,
  width: number,
  height: number,
  marginShare = 0.03,
): string | null {
  if (!bounds || width <= 0 || height <= 0) return null;
  const margin = Math.round(Math.max(bounds.width, bounds.height) * marginShare);
  const left = Math.max(0, bounds.x - margin);
  const top = Math.max(0, bounds.y - margin);
  const right = Math.max(0, width - (bounds.x + bounds.width) - margin);
  const bottom = Math.max(0, height - (bounds.y + bounds.height) - margin);
  // Minder dan 4% rand in totaal: niet de moeite, het beeld blijft zoals het is.
  if ((left + right) / width < 0.04 && (top + bottom) / height < 0.04) return null;
  const pct = (v: number, total: number) => `${((v / total) * 100).toFixed(2)}%`;
  return `inset(${pct(top, height)} ${pct(right, width)} ${pct(bottom, height)} ${pct(left, width)})`;
}
