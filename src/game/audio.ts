// Synthesised signal-box audio — bells, lever clacks and refusal buzzes.
// No assets: everything is WebAudio partials + filtered noise.

let ctx: AudioContext | null = null;
let master: GainNode | null = null;
let muted = false;

export function ensureAudio() {
  if (ctx) {
    if (ctx.state === 'suspended') void ctx.resume();
    return;
  }
  try {
    ctx = new (window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext)();
    master = ctx.createGain();
    master.gain.value = muted ? 0 : 0.55;
    master.connect(ctx.destination);
  } catch {
    ctx = null;
  }
}

export function setMuted(m: boolean) {
  muted = m;
  if (master && ctx) master.gain.setValueAtTime(m ? 0 : 0.55, ctx.currentTime);
}

function bellStrike(time: number, freq = 1568, gain = 0.5) {
  if (!ctx || !master || muted) return;
  const partials: [number, number][] = [[1, 1], [2.02, 0.55], [2.74, 0.32], [3.76, 0.18], [5.4, 0.07]];
  for (const [mult, g] of partials) {
    const osc = ctx.createOscillator();
    const gn = ctx.createGain();
    osc.frequency.value = freq * mult * (1 + (Math.random() - 0.5) * 0.002);
    gn.gain.setValueAtTime(gain * g, time);
    gn.gain.exponentialRampToValueAtTime(0.0008, time + 1.4);
    osc.connect(gn).connect(master);
    osc.start(time);
    osc.stop(time + 1.5);
  }
}

/** Signal-box bell: `strikes` blows of the bell. */
export function bell(strikes = 2, freq = 1568) {
  if (!ctx || muted) return;
  const t0 = ctx.currentTime + 0.02;
  for (let i = 0; i < strikes; i++) bellStrike(t0 + i * 0.32, freq, 0.42);
}

function thunk(time: number, freq: number, gain: number, dur = 0.12) {
  if (!ctx || !master || muted) return;
  const osc = ctx.createOscillator();
  const gn = ctx.createGain();
  osc.type = 'sine';
  osc.frequency.setValueAtTime(freq, time);
  osc.frequency.exponentialRampToValueAtTime(Math.max(40, freq * 0.55), time + dur);
  gn.gain.setValueAtTime(gain, time);
  gn.gain.exponentialRampToValueAtTime(0.0008, time + dur);
  osc.connect(gn).connect(master);
  osc.start(time);
  osc.stop(time + dur + 0.05);
}

function noiseBurst(time: number, gain: number, dur = 0.05, freq = 2600) {
  if (!ctx || !master || muted) return;
  const len = Math.max(1, Math.floor(ctx.sampleRate * dur));
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const src = ctx.createBufferSource();
  src.buffer = buf;
  const filter = ctx.createBiquadFilter();
  filter.type = 'bandpass';
  filter.frequency.value = freq;
  filter.Q.value = 0.9;
  const gn = ctx.createGain();
  gn.gain.value = gain;
  src.connect(filter).connect(gn).connect(master);
  src.start(time);
}

/** Mechanical lever clack — two-part: latch click + frame thunk. */
export function leverClack(pulled: boolean) {
  if (!ctx || muted) return;
  const t = ctx.currentTime;
  noiseBurst(t, 0.5, 0.045, pulled ? 3100 : 2300);
  thunk(t + 0.015, pulled ? 170 : 140, 0.5, 0.14);
  noiseBurst(t + 0.07, 0.28, 0.05, 1800);
}

/** Interlocking refusal: dull buzz + dead thunk. Lever restrained. */
export function refusalBuzz() {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  const osc = ctx.createOscillator();
  const gn = ctx.createGain();
  osc.type = 'square';
  osc.frequency.value = 98;
  gn.gain.setValueAtTime(0.16, t);
  gn.gain.setValueAtTime(0.16, t + 0.16);
  gn.gain.exponentialRampToValueAtTime(0.0008, t + 0.24);
  osc.connect(gn).connect(master);
  osc.start(t);
  osc.stop(t + 0.26);
  thunk(t, 90, 0.55, 0.18);
}

/** Alarm for a SPAD / fouling event. */
export function alarmBell() {
  bell(3, 1175);
}

/** Deep rumble as a train passes over the junction. */
export function rumble() {
  if (!ctx || !master || muted) return;
  const t = ctx.currentTime;
  noiseBurst(t, 0.9, 0.9, 220);
  noiseBurst(t + 0.15, 0.6, 0.7, 140);
  thunk(t, 52, 0.85, 0.9);
}

/** Looping weather ambience (rain on the box roof). */
let ambSource: AudioBufferSourceNode | null = null;
let ambGain: GainNode | null = null;

export function setAmbience(kind: 'none' | 'rain') {
  if (ambSource) {
    try { ambSource.stop(); } catch { /* already stopped */ }
    ambSource.disconnect();
    ambSource = null;
  }
  ambGain = null;
  if (kind === 'none' || !ctx || !master) return;
  const len = ctx.sampleRate * 2;
  const buf = ctx.createBuffer(1, len, ctx.sampleRate);
  const data = buf.getChannelData(0);
  let last = 0;
  for (let i = 0; i < len; i++) {
    const white = Math.random() * 2 - 1;
    last = last * 0.72 + white * 0.28; // pinkish
    data[i] = last * 1.6;
  }
  const src = ctx.createBufferSource();
  src.buffer = buf;
  src.loop = true;
  const filter = ctx.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 1100;
  ambGain = ctx.createGain();
  ambGain.gain.value = 0.055;
  src.connect(filter).connect(ambGain).connect(master);
  src.start();
  ambSource = src;
}

/** Small pleasant ding when a train clears on time. */
export function clearDing() {
  if (!ctx || muted) return;
  bellStrike(ctx.currentTime + 0.02, 2093, 0.3);
}
