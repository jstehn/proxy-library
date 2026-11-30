"use client";
// Persistent audio preferences (mute + master volume 0-100) backed by localStorage and
// useSyncExternalStore so changes stay in sync across components and browser tabs.
import { useCallback, useSyncExternalStore } from "react";

export const DEFAULT_VOLUME = 80;
export const MUTED_STORAGE_KEY = "tcg.opening.muted";
export const VOLUME_STORAGE_KEY = "tcg.opening.volume";

export type AudioPreferences = Readonly<{
  muted: boolean;
  volume: number;
}>;

export type AudioPreferencesControls = Readonly<{
  muted: boolean;
  volume: number;
  effectiveVolume: number;
  toggleMuted: () => void;
  setVolume: (volume: number) => void;
}>;

/** Clamps a volume value to an integer between 0 and 100. */
export function clampVolume(value: number): number {
  if (!Number.isFinite(value)) return DEFAULT_VOLUME;
  return Math.min(100, Math.max(0, Math.round(value)));
}

/** Returns the audible volume (0 when muted, otherwise the stored volume). */
export function effectiveVolumeOf(preferences: AudioPreferences): number {
  return preferences.muted ? 0 : preferences.volume;
}

/** Computes the next preferences when toggling mute, remembering the previous non-zero volume. */
export function nextPreferencesOnToggleMute(current: AudioPreferences): AudioPreferences {
  if (current.muted || current.volume === 0) {
    return {
      muted: false,
      volume: current.volume > 0 ? current.volume : DEFAULT_VOLUME,
    };
  }
  return {
    muted: true,
    volume: current.volume,
  };
}

/** Computes the next preferences when changing the volume slider. */
export function nextPreferencesOnVolumeChange(
  _current: AudioPreferences,
  rawVolume: number,
): AudioPreferences {
  const volume = clampVolume(rawVolume);
  return {
    muted: volume === 0,
    volume,
  };
}

const SERVER_SNAPSHOT: AudioPreferences = { muted: false, volume: DEFAULT_VOLUME };
const listeners = new Set<() => void>();
let inMemoryPreferences: AudioPreferences = SERVER_SNAPSHOT;
let cachedSnapshot: AudioPreferences = SERVER_SNAPSHOT;

function parseStoredVolume(raw: string | null): number {
  if (raw === null) return inMemoryPreferences.volume;
  const parsed = Number(raw);
  if (!Number.isFinite(parsed)) return inMemoryPreferences.volume;
  return clampVolume(parsed);
}

function readPreferences(): AudioPreferences {
  if (typeof window === "undefined") return SERVER_SNAPSHOT;
  try {
    const storedMuted = window.localStorage.getItem(MUTED_STORAGE_KEY);
    const storedVolume = window.localStorage.getItem(VOLUME_STORAGE_KEY);
    const muted = storedMuted === null ? inMemoryPreferences.muted : storedMuted === "true";
    const volume = parseStoredVolume(storedVolume);
    if (cachedSnapshot.muted === muted && cachedSnapshot.volume === volume) {
      return cachedSnapshot;
    }
    cachedSnapshot = { muted, volume };
    return cachedSnapshot;
  } catch {
    return inMemoryPreferences;
  }
}

function writePreferences(next: AudioPreferences): void {
  inMemoryPreferences = next;
  cachedSnapshot = next;
  try {
    window.localStorage.setItem(MUTED_STORAGE_KEY, String(next.muted));
    window.localStorage.setItem(VOLUME_STORAGE_KEY, String(next.volume));
  } catch {
    // Storage blocked: the in-memory value still works until the page is closed.
  }
  listeners.forEach((listener) => listener());
}

function subscribeToPreferences(listener: () => void): () => void {
  listeners.add(listener);
  window.addEventListener("storage", listener);
  return () => {
    listeners.delete(listener);
    window.removeEventListener("storage", listener);
  };
}

/** Returns persisted mute/volume preferences and controls to update them. */
export function useAudioPreferences(): AudioPreferencesControls {
  const preferences = useSyncExternalStore(
    subscribeToPreferences,
    readPreferences,
    () => SERVER_SNAPSHOT,
  );

  const toggleMuted = useCallback(() => {
    writePreferences(nextPreferencesOnToggleMute(readPreferences()));
  }, []);

  const setVolume = useCallback((rawVolume: number) => {
    writePreferences(nextPreferencesOnVolumeChange(readPreferences(), rawVolume));
  }, []);

  return {
    muted: preferences.muted,
    volume: preferences.volume,
    effectiveVolume: effectiveVolumeOf(preferences),
    toggleMuted,
    setVolume,
  };
}
