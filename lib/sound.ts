let audioContext: AudioContext | null = null;

declare global {
  interface Window {
    webkitAudioContext?: typeof AudioContext;
  }
}

const clamp01 = (value: number) => Math.max(0, Math.min(1, value));
const clampSigned = (value: number) => Math.max(-1, Math.min(1, value));

function getAudioContext() {
  if (typeof window === "undefined") return null;
  const Ctor = window.AudioContext || window.webkitAudioContext;
  if (!Ctor) return null;
  audioContext ??= new Ctor();
  if (audioContext.state === "suspended") void audioContext.resume().catch(() => undefined);
  return audioContext;
}

// Seeded brown noise: the material is identical on every load and never
// produces random event timing. It behaves like a stable room tone.
function makeDarkNoise(ctx: AudioContext, seconds = 3) {
  const buffer = ctx.createBuffer(1, Math.floor(ctx.sampleRate * seconds), ctx.sampleRate);
  const data = buffer.getChannelData(0);
  let seed = 0x2f6e2b1;
  let previous = 0;
  for (let i = 0; i < data.length; i++) {
    seed = (seed * 1664525 + 1013904223) >>> 0;
    const white = (seed / 0xffffffff) * 2 - 1;
    previous = previous * 0.982 + white * 0.018;
    data[i] = Math.max(-1, Math.min(1, previous * 3.4));
  }
  return buffer;
}

export interface Soundscape {
  activate: () => void;
  setPointer: (state: { x: number; speed: number; overName: boolean }) => void;
  setMotion: (speed: number) => void;
  setNameActive: (active: boolean) => void;
  impact: (strength?: number) => void;
  stop: () => void;
}

const silentSoundscape: Soundscape = {
  activate: () => {},
  setPointer: () => {},
  setMotion: () => {},
  setNameActive: () => {},
  impact: () => {},
  stop: () => {},
};

/**
 * A single dark acoustic space for the whole piece.
 *
 * Nothing special happens over the name and no random notes are emitted.
 * Movement only changes the pressure and stereo position of the same continuous
 * material. Clicks use one repeatable, low industrial transient.
 */
export function startSoundscape(): Soundscape {
  const ctx = getAudioContext();
  if (!ctx) return silentSoundscape;
  const now = ctx.currentTime;

  const limiter = ctx.createDynamicsCompressor();
  limiter.threshold.value = -20;
  limiter.knee.value = 18;
  limiter.ratio.value = 4;
  limiter.attack.value = 0.006;
  limiter.release.value = 0.22;
  limiter.connect(ctx.destination);

  const master = ctx.createGain();
  master.gain.setValueAtTime(0.0001, now);
  master.connect(limiter);

  const subFilter = ctx.createBiquadFilter();
  const subGain = ctx.createGain();
  subFilter.type = "lowpass";
  subFilter.frequency.value = 122;
  subFilter.Q.value = 0.85;
  subGain.gain.value = 0.22;
  subFilter.connect(subGain).connect(master);

  const subA = ctx.createOscillator();
  const subAGain = ctx.createGain();
  subA.type = "sine";
  subA.frequency.value = 43.65;
  subAGain.gain.value = 0.26;
  subA.connect(subAGain).connect(subFilter);
  subA.start();

  const subB = ctx.createOscillator();
  const subBGain = ctx.createGain();
  subB.type = "triangle";
  subB.frequency.value = 65.47;
  subB.detune.value = -7;
  subBGain.gain.value = 0.075;
  subB.connect(subBGain).connect(subFilter);
  subB.start();

  const noiseBuffer = makeDarkNoise(ctx);
  const room = ctx.createBufferSource();
  const roomHighpass = ctx.createBiquadFilter();
  const roomLowpass = ctx.createBiquadFilter();
  const roomGain = ctx.createGain();
  const roomPan = ctx.createStereoPanner();
  room.buffer = noiseBuffer;
  room.loop = true;
  roomHighpass.type = "highpass";
  roomHighpass.frequency.value = 28;
  roomLowpass.type = "lowpass";
  roomLowpass.frequency.value = 252;
  roomLowpass.Q.value = 0.75;
  roomGain.gain.value = 0.11;
  room
    .connect(roomHighpass)
    .connect(roomLowpass)
    .connect(roomGain)
    .connect(roomPan)
    .connect(master);
  room.start();

  const machine = ctx.createOscillator();
  const machineFilter = ctx.createBiquadFilter();
  const machineGain = ctx.createGain();
  machine.type = "sawtooth";
  machine.frequency.value = 95.2;
  machine.detune.value = 4;
  machineFilter.type = "lowpass";
  machineFilter.frequency.value = 155;
  machineFilter.Q.value = 1.8;
  machineGain.gain.value = 0.008;
  machine.connect(machineFilter).connect(machineGain).connect(master);
  machine.start();

  // Two very slow deterministic breaths keep the room alive without creating
  // events or melody.
  const gainLfo = ctx.createOscillator();
  const gainLfoDepth = ctx.createGain();
  gainLfo.type = "sine";
  gainLfo.frequency.value = 0.052;
  gainLfoDepth.gain.value = 0.018;
  gainLfo.connect(gainLfoDepth).connect(roomGain.gain);
  gainLfo.start();

  const filterLfo = ctx.createOscillator();
  const filterLfoDepth = ctx.createGain();
  filterLfo.type = "sine";
  filterLfo.frequency.value = 0.081;
  filterLfoDepth.gain.value = 28;
  filterLfo.connect(filterLfoDepth).connect(roomLowpass.frequency);
  filterLfo.start();

  let stopped = false;
  let lastX = 0;
  let settleTimer: number | null = null;

  const pulseTone = (
    start: number,
    frequency: number,
    endFrequency: number,
    duration: number,
    level: number,
    pan: number,
    type: OscillatorType,
  ) => {
    const oscillator = ctx.createOscillator();
    const gain = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    oscillator.type = type;
    oscillator.frequency.setValueAtTime(Math.max(20, frequency), start);
    oscillator.frequency.exponentialRampToValueAtTime(Math.max(20, endFrequency), start + duration);
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, level), start + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + duration);
    stereo.pan.value = clampSigned(pan);
    oscillator.connect(gain).connect(stereo).connect(master);
    oscillator.start(start);
    oscillator.stop(start + duration + 0.02);
  };

  const darkAttack = (start: number, level: number, pan: number) => {
    const source = ctx.createBufferSource();
    const filter = ctx.createBiquadFilter();
    const gain = ctx.createGain();
    const stereo = ctx.createStereoPanner();
    source.buffer = noiseBuffer;
    filter.type = "bandpass";
    filter.frequency.value = 520;
    filter.Q.value = 1.35;
    gain.gain.setValueAtTime(0.0001, start);
    gain.gain.exponentialRampToValueAtTime(level, start + 0.004);
    gain.gain.exponentialRampToValueAtTime(0.0001, start + 0.085);
    stereo.pan.value = clampSigned(pan);
    source.connect(filter).connect(gain).connect(stereo).connect(master);
    source.start(start, 0.42, 0.1);
  };

  const shape = (speed: number, x = lastX) => {
    const t = ctx.currentTime;
    const movement = Math.pow(clamp01(speed), 0.64);
    lastX = clampSigned(x);

    roomPan.pan.setTargetAtTime(lastX * 0.5, t, 0.1);
    roomGain.gain.setTargetAtTime(0.105 + movement * 0.035, t, 0.16);
    roomLowpass.frequency.setTargetAtTime(248 + movement * 78, t, 0.2);
    subFilter.frequency.setTargetAtTime(118 + movement * 32, t, 0.22);
    subGain.gain.setTargetAtTime(0.21 + movement * 0.025, t, 0.25);
    machineGain.gain.setTargetAtTime(0.007 + movement * 0.011, t, 0.18);
  };

  const scheduleSettle = () => {
    if (settleTimer !== null) window.clearTimeout(settleTimer);
    settleTimer = window.setTimeout(() => {
      if (!stopped) shape(0, lastX);
    }, 130);
  };

  return {
    activate: () => {
      if (stopped) return;
      const t = ctx.currentTime;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), t);
      master.gain.exponentialRampToValueAtTime(0.34, t + 0.72);
      pulseTone(t + 0.03, 58, 41, 0.78, 0.095, 0, "sine");
      pulseTone(t + 0.11, 116, 58, 0.46, 0.028, 0, "triangle");
    },
    setPointer: ({ x, speed }) => {
      if (stopped) return;
      shape(speed, x);
      scheduleSettle();
    },
    setMotion: (speed) => {
      if (stopped) return;
      shape(speed, lastX);
      scheduleSettle();
    },
    // The name has no separate hover sound. It stays in the same acoustic room.
    setNameActive: () => {},
    impact: (strength = 1) => {
      if (stopped) return;
      const amount = Math.max(0.25, strength);
      const t = ctx.currentTime;
      darkAttack(t, 0.13 * amount, lastX * 0.55);
      pulseTone(t, 72, 31, 0.42, 0.34 * amount, lastX * 0.28, "sine");
      pulseTone(t + 0.012, 138, 49, 0.23, 0.12 * amount, lastX * 0.42, "triangle");
      pulseTone(t + 0.024, 390, 108, 0.105, 0.038 * amount, -lastX * 0.25, "triangle");
    },
    stop: () => {
      if (stopped) return;
      stopped = true;
      if (settleTimer !== null) window.clearTimeout(settleTimer);
      const t = ctx.currentTime;
      const end = t + 0.28;
      master.gain.cancelScheduledValues(t);
      master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), t);
      master.gain.exponentialRampToValueAtTime(0.0001, end);
      [subA, subB, room, machine, gainLfo, filterLfo].forEach((source) => source.stop(end + 0.04));
    },
  };
}
