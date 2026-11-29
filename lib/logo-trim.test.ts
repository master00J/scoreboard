import { describe, expect, it } from "vitest";
import { trimmedViewBox, visibleAlphaBounds } from "./logo-trim";

/** RGBA-beeld van w×h met één ondoorzichtig blok. */
function image(w: number, h: number, block: { x: number; y: number; w: number; h: number } | null) {
  const data = new Uint8ClampedArray(w * h * 4);
  if (block) {
    for (let y = block.y; y < block.y + block.h; y++) {
      for (let x = block.x; x < block.x + block.w; x++) data[(y * w + x) * 4 + 3] = 255;
    }
  }
  return data;
}

describe("lege rand rond logo's", () => {
  it("vindt het zichtbare deel van een logo met een brede doorzichtige rand", () => {
    // Zoals het RAFC-logo: 506x462 met het schild in 196x302.
    const bounds = visibleAlphaBounds(image(506, 462, { x: 154, y: 74, w: 196, h: 302 }), 506, 462);
    expect(bounds).toEqual({ x: 154, y: 74, width: 196, height: 302 });
    const box = trimmedViewBox(bounds, 506, 462);
    expect(box).toMatch(/^inset\(/);
    // Linkerrand ongeveer 154 van 506 px min een kleine marge.
    const left = Number(/inset\([^ ]+ [^ ]+ [^ ]+ ([\d.]+)%\)/.exec(box!)![1]);
    expect(left).toBeGreaterThan(28);
    expect(left).toBeLessThan(30.5);
  });

  it("laat een logo zonder rand en een leeg beeld ongemoeid", () => {
    expect(trimmedViewBox(visibleAlphaBounds(image(100, 100, { x: 0, y: 0, w: 100, h: 100 }), 100, 100), 100, 100)).toBeNull();
    expect(visibleAlphaBounds(image(50, 50, null), 50, 50)).toBeNull();
    expect(trimmedViewBox(null, 50, 50)).toBeNull();
  });
});
