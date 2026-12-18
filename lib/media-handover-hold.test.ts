import { describe, expect, it } from "vitest";
import { MEDIA_HANDOVER_HOLD_MS, mediaHandoverHoldSrc, type ShownPicture } from "./media-handover-hold";

const image: ShownPicture = { key: "a", type: "IMAGE", src: "/uploads/cafe.jpg", endedAtMs: null };
const endedVideo: ShownPicture = { key: "b", type: "VIDEO", src: "data:image/jpeg;base64,frame", endedAtMs: 10_000 };

describe("mediaHandoverHoldSrc", () => {
  it("houdt een afbeelding vast tot de volgende clip op het scherm staat", () => {
    expect(mediaHandoverHoldSrc(image, "c", 10_000, true)).toBe("/uploads/cafe.jpg");
    expect(mediaHandoverHoldSrc(image, null, 10_000, true)).toBe("/uploads/cafe.jpg");
  });

  it("houdt het laatste frame van een net geëindigde video vast", () => {
    expect(mediaHandoverHoldSrc(endedVideo, null, 10_300, true)).toBe("data:image/jpeg;base64,frame");
  });

  it("toont geen oud frame van een video die al lang geleden eindigde", () => {
    expect(mediaHandoverHoldSrc(endedVideo, "c", 10_000 + MEDIA_HANDOVER_HOLD_MS + 1, true)).toBeNull();
  });

  it("laat niets staan van een video die niet eindigde, of zonder frame", () => {
    expect(mediaHandoverHoldSrc({ ...endedVideo, endedAtMs: null }, "c", 10_000, true)).toBeNull();
    expect(mediaHandoverHoldSrc({ ...endedVideo, src: null }, "c", 10_100, true)).toBeNull();
  });

  it("toont meteen het scorebord als het rooster geen sponsor meer aanwijst", () => {
    expect(mediaHandoverHoldSrc(image, null, 10_000, false)).toBeNull();
  });

  it("houdt niets vast zonder vorig beeld of bij dezelfde vertoning", () => {
    expect(mediaHandoverHoldSrc(null, "c", 10_000, true)).toBeNull();
    expect(mediaHandoverHoldSrc(image, "a", 10_000, true)).toBeNull();
  });
});
