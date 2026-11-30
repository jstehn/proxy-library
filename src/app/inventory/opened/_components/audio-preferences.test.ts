import { describe, expect, it } from "vitest";
import {
  clampVolume,
  DEFAULT_VOLUME,
  effectiveVolumeOf,
  nextPreferencesOnToggleMute,
  nextPreferencesOnVolumeChange,
} from "./audio-preferences";

describe("clampVolume", () => {
  it("clamps values to [0, 100] and rounds to integer", () => {
    expect(clampVolume(-10)).toBe(0);
    expect(clampVolume(150)).toBe(100);
    expect(clampVolume(42.6)).toBe(43);
    expect(clampVolume(0)).toBe(0);
    expect(clampVolume(100)).toBe(100);
  });

  it("falls back to DEFAULT_VOLUME for non-finite numbers", () => {
    expect(clampVolume(Number.NaN)).toBe(DEFAULT_VOLUME);
    expect(clampVolume(Number.POSITIVE_INFINITY)).toBe(DEFAULT_VOLUME);
  });
});

describe("effectiveVolumeOf", () => {
  it("returns 0 when muted and the stored volume when unmuted", () => {
    expect(effectiveVolumeOf({ muted: true, volume: 75 })).toBe(0);
    expect(effectiveVolumeOf({ muted: false, volume: 75 })).toBe(75);
  });
});

describe("nextPreferencesOnToggleMute", () => {
  it("preserves the previous volume when muting and restores it when unmuting", () => {
    const muted = nextPreferencesOnToggleMute({ muted: false, volume: 65 });
    expect(muted).toEqual({ muted: true, volume: 65 });

    const unmuted = nextPreferencesOnToggleMute(muted);
    expect(unmuted).toEqual({ muted: false, volume: 65 });
  });

  it("restores DEFAULT_VOLUME when unmuting from volume 0", () => {
    expect(nextPreferencesOnToggleMute({ muted: true, volume: 0 })).toEqual({
      muted: false,
      volume: DEFAULT_VOLUME,
    });
    expect(nextPreferencesOnToggleMute({ muted: false, volume: 0 })).toEqual({
      muted: false,
      volume: DEFAULT_VOLUME,
    });
  });
});

describe("nextPreferencesOnVolumeChange", () => {
  it("unmutes when slider is moved above 0", () => {
    expect(nextPreferencesOnVolumeChange({ muted: true, volume: 60 }, 35)).toEqual({
      muted: false,
      volume: 35,
    });
  });

  it("mutes when slider is moved to 0", () => {
    expect(nextPreferencesOnVolumeChange({ muted: false, volume: 60 }, 0)).toEqual({
      muted: true,
      volume: 0,
    });
  });
});
