import { afterEach, describe, expect, it, vi } from "vitest";
import { makeSounds } from "./sounds";

type FakeGainNode = {
  gain: {
    setValueAtTime: ReturnType<typeof vi.fn>;
    exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
  };
  connect: ReturnType<typeof vi.fn>;
};

function installMockAudioContext() {
  const createdGains: FakeGainNode[] = [];
  const createdOscillators: Array<{
    type: OscillatorType;
    frequency: {
      setValueAtTime: ReturnType<typeof vi.fn>;
      exponentialRampToValueAtTime: ReturnType<typeof vi.fn>;
    };
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
    stop: ReturnType<typeof vi.fn>;
  }> = [];
  const createdBufferSources: Array<{
    buffer: AudioBuffer | null;
    connect: ReturnType<typeof vi.fn>;
    start: ReturnType<typeof vi.fn>;
  }> = [];

  class MockAudioContext {
    currentTime = 1;
    sampleRate = 44100;
    state: AudioContextState = "running";
    destination = {};
    resume = vi.fn(async () => undefined);

    createGain() {
      const node: FakeGainNode = {
        gain: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
      createdGains.push(node);
      return node;
    }

    createOscillator() {
      const node = {
        type: "sine" as OscillatorType,
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
        start: vi.fn(),
        stop: vi.fn(),
      };
      createdOscillators.push(node);
      return node;
    }

    createBuffer(_channels: number, length: number) {
      const channel = new Float32Array(length);
      return { getChannelData: () => channel };
    }

    createBufferSource() {
      const node = {
        buffer: null as AudioBuffer | null,
        connect: vi.fn(),
        start: vi.fn(),
      };
      createdBufferSources.push(node);
      return node;
    }

    createBiquadFilter() {
      return {
        type: "bandpass" as BiquadFilterType,
        Q: { value: 1 },
        frequency: {
          setValueAtTime: vi.fn(),
          exponentialRampToValueAtTime: vi.fn(),
        },
        connect: vi.fn(),
      };
    }
  }

  vi.stubGlobal("AudioContext", MockAudioContext);
  vi.stubGlobal("window", { AudioContext: MockAudioContext });
  return { createdGains, createdOscillators, createdBufferSources };
}

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("makeSounds", () => {
  it("returns null when AudioContext is unavailable", () => {
    vi.stubGlobal("window", {});
    expect(makeSounds()).toBeNull();
  });

  it("routes all synthesized sounds through a master GainNode and updates volume", () => {
    const { createdGains, createdOscillators, createdBufferSources } = installMockAudioContext();
    const sounds = makeSounds(0.5);
    expect(sounds).not.toBeNull();

    sounds?.flip();
    expect(createdGains[0]?.gain.setValueAtTime).toHaveBeenCalledWith(0.5, 1);
    expect(createdBufferSources).toHaveLength(1);
    expect(createdOscillators).toHaveLength(1);

    sounds?.setVolume(0.25);
    expect(createdGains[0]?.gain.setValueAtTime).toHaveBeenCalledWith(0.25, 1);

    sounds?.setVolume(2);
    expect(createdGains[0]?.gain.setValueAtTime).toHaveBeenCalledWith(1, 1);

    sounds?.tear();
    sounds?.foil();
    sounds?.hit("rare");
    sounds?.hit("mythic");
    expect(createdOscillators.length).toBeGreaterThan(5);
  });
});
