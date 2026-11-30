"use client";
// Opening sounds, synthesized with the Web Audio API: no external sound files (design doc 08, rule 6).
// Every sound routes through a single master GainNode so the volume slider scales all effects evenly.
// Browsers only allow audio after a click, so the AudioContext is created on the first sound.
import { useSyncExternalStore } from "react";
import { seededRng } from "@/shared/kernel";
import type { HitLevel } from "./machine";

export type Sounds = Readonly<{
  tear(): void;
  flip(): void;
  foil(): void;
  hit(level: Exclude<HitLevel, "none">): void;
  setVolume(volume: number): void;
}>;

type AudioPipeline = Readonly<{
  context: AudioContext;
  masterGain: GainNode;
}>;

/** A buffer of white noise. The kernel's seeded generator is fine for this: it's not a game roll. */
function noiseBuffer(context: AudioContext, seconds: number): AudioBuffer {
  const buffer = context.createBuffer(
    1,
    Math.ceil(context.sampleRate * seconds),
    context.sampleRate,
  );
  const samples = buffer.getChannelData(0);
  const rng = seededRng("noise");
  for (let index = 0; index < samples.length; index++) samples[index] = rng.next() * 2 - 1;
  return buffer;
}

/** Volume envelope that swells to `peak` and fades to silence over `seconds`, routed to `destination`. */
function createEnvelope(
  context: AudioContext,
  destination: AudioNode,
  start: number,
  peak: number,
  seconds: number,
  attackSeconds = 0.01,
): GainNode {
  const gain = context.createGain();
  gain.gain.setValueAtTime(0.0001, start);
  gain.gain.exponentialRampToValueAtTime(Math.max(0.0002, peak), start + attackSeconds);
  gain.gain.exponentialRampToValueAtTime(0.0001, start + seconds);
  gain.connect(destination);
  return gain;
}

function playTone(
  pipeline: AudioPipeline,
  options: {
    type: OscillatorType;
    frequency: number;
    endFrequency?: number;
    start: number;
    seconds: number;
    peak: number;
    attackSeconds?: number;
  },
): void {
  const { context, masterGain } = pipeline;
  const oscillator = context.createOscillator();
  oscillator.type = options.type;
  oscillator.frequency.setValueAtTime(options.frequency, options.start);
  if (options.endFrequency !== undefined) {
    oscillator.frequency.exponentialRampToValueAtTime(
      options.endFrequency,
      options.start + options.seconds,
    );
  }
  const envelope = createEnvelope(
    context,
    masterGain,
    options.start,
    options.peak,
    options.seconds,
    options.attackSeconds,
  );
  oscillator.connect(envelope);
  oscillator.start(options.start);
  oscillator.stop(options.start + options.seconds);
}

function playFilteredNoise(
  pipeline: AudioPipeline,
  options: {
    start: number;
    seconds: number;
    peak: number;
    filter: BiquadFilterType;
    from: number;
    to: number;
    q?: number;
  },
): void {
  const { context, masterGain } = pipeline;
  const source = context.createBufferSource();
  source.buffer = noiseBuffer(context, options.seconds);
  const filter = context.createBiquadFilter();
  filter.type = options.filter;
  if (options.q !== undefined) filter.Q.value = options.q;
  filter.frequency.setValueAtTime(options.from, options.start);
  filter.frequency.exponentialRampToValueAtTime(options.to, options.start + options.seconds);
  const envelope = createEnvelope(
    context,
    masterGain,
    options.start,
    options.peak,
    options.seconds,
  );
  source.connect(filter);
  filter.connect(envelope);
  source.start(options.start);
}

// Note frequencies in hertz.
const E5 = 659.25;
const G5 = 783.99;
const B5 = 987.77;
const C6 = 1046.5;
const E6 = 1318.51;
const G6 = 1567.98;

function clampNormalizedVolume(volume: number): number {
  if (!Number.isFinite(volume)) return 1;
  return Math.min(1, Math.max(0, volume));
}

/** The opening sounds, or null where the browser has no Web Audio. */
export function makeSounds(initialVolume = 1): Sounds | null {
  if (typeof window === "undefined" || !("AudioContext" in window)) return null;
  let pipeline: AudioPipeline | null = null;
  let currentVolume = clampNormalizedVolume(initialVolume);

  function ensurePipeline(): AudioPipeline {
    if (pipeline === null) {
      const context = new AudioContext();
      const masterGain = context.createGain();
      masterGain.gain.setValueAtTime(currentVolume, context.currentTime);
      masterGain.connect(context.destination);
      pipeline = { context, masterGain };
    }
    if (pipeline.context.state === "suspended") {
      void pipeline.context.resume?.();
    }
    return pipeline;
  }

  return {
    setVolume(volume: number) {
      currentVolume = clampNormalizedVolume(volume);
      if (pipeline !== null) {
        pipeline.masterGain.gain.setValueAtTime(currentVolume, pipeline.context.currentTime);
      }
    },
    tear() {
      const active = ensurePipeline();
      const now = active.context.currentTime;
      // Layered foil-wrapper rip: initial seal pop, sweeping tear, and crisp metallic crinkle.
      playTone(active, {
        type: "triangle",
        frequency: 140,
        endFrequency: 55,
        start: now,
        seconds: 0.08,
        peak: 0.24,
        attackSeconds: 0.005,
      });
      playFilteredNoise(active, {
        start: now,
        seconds: 0.42,
        peak: 0.45,
        filter: "bandpass",
        from: 3800,
        to: 650,
        q: 1.4,
      });
      playFilteredNoise(active, {
        start: now + 0.04,
        seconds: 0.2,
        peak: 0.22,
        filter: "highpass",
        from: 3200,
        to: 4800,
      });
    },
    flip() {
      const active = ensurePipeline();
      const now = active.context.currentTime;
      // Crisp cardstock snap: short filtered air burst plus a subtle paper body tap.
      playFilteredNoise(active, {
        start: now,
        seconds: 0.065,
        peak: 0.34,
        filter: "bandpass",
        from: 2200,
        to: 1200,
        q: 1.2,
      });
      playTone(active, {
        type: "sine",
        frequency: 240,
        endFrequency: 110,
        start: now,
        seconds: 0.04,
        peak: 0.14,
        attackSeconds: 0.003,
      });
    },
    foil() {
      const active = ensurePipeline();
      const now = active.context.currentTime;
      // Subtle crystalline shimmer layered on foil/etched reveals.
      playTone(active, {
        type: "sine",
        frequency: C6,
        start: now,
        seconds: 0.32,
        peak: 0.08,
        attackSeconds: 0.015,
      });
      playTone(active, {
        type: "sine",
        frequency: G6,
        start: now + 0.04,
        seconds: 0.35,
        peak: 0.07,
        attackSeconds: 0.015,
      });
      playFilteredNoise(active, {
        start: now,
        seconds: 0.18,
        peak: 0.06,
        filter: "highpass",
        from: 5000,
        to: 6500,
      });
    },
    hit(level) {
      const active = ensurePipeline();
      const now = active.context.currentTime;
      const notes = level === "mythic" ? [E5, G5, C6, E6] : [E5, B5];
      notes.forEach((frequency, index) => {
        const noteStart = now + index * 0.11;
        const duration = level === "mythic" ? 0.78 : 0.62;
        playTone(active, {
          type: "triangle",
          frequency,
          start: noteStart,
          seconds: duration,
          peak: 0.18,
          attackSeconds: 0.015,
        });
        playTone(active, {
          type: "sine",
          frequency: frequency * 2,
          start: noteStart,
          seconds: duration * 0.85,
          peak: 0.05,
          attackSeconds: 0.02,
        });
      });
    },
  };
}

function subscribeToMotion(listener: () => void): () => void {
  const query = window.matchMedia("(prefers-reduced-motion: reduce)");
  query.addEventListener("change", listener);
  return () => query.removeEventListener("change", listener);
}

/** Whether the viewer asked their system for less motion (design doc 08, rule 5). */
export function useReducedMotion(): boolean {
  return useSyncExternalStore(
    subscribeToMotion,
    () => window.matchMedia("(prefers-reduced-motion: reduce)").matches,
    () => false,
  );
}
