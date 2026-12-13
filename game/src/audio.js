// Synthesized sound effects for Tidewatch: every cue is built from oscillators and
// filtered noise at play time, so the game ships no audio files and makes no requests.
// A soft harbour ambience (slow filtered noise swells) runs under the battle.

let context = null;
let master = null;
let muted = false;
let ambienceStarted = false;

/** Create the audio graph on the first user gesture (browsers require one). */
export function unlockAudio() {
  if (context) {
    if (context.state === 'suspended') context.resume();
    return;
  }
  const AudioCtor = window.AudioContext || window.webkitAudioContext;
  if (!AudioCtor) return;
  context = new AudioCtor();
  master = context.createGain();
  master.gain.value = muted ? 0 : 0.5;
  const compressor = context.createDynamicsCompressor();
  compressor.threshold.value = -18;
  compressor.ratio.value = 6;
  master.connect(compressor).connect(context.destination);
  startAmbience();
}

export function toggleMute() {
  muted = !muted;
  if (master) master.gain.value = muted ? 0 : 0.5;
  return muted;
}

export function isMuted() {
  return muted;
}

/** One enveloped oscillator note. */
function tone(freq, dur, { type = 'sine', gain = 0.2, slideTo = null, delay = 0 } = {}) {
  if (!context) return;
  const t0 = context.currentTime + delay;
  const osc = context.createOscillator();
  const env = context.createGain();
  osc.type = type;
  osc.frequency.setValueAtTime(freq, t0);
  if (slideTo) osc.frequency.exponentialRampToValueAtTime(Math.max(20, slideTo), t0 + dur);
  env.gain.setValueAtTime(0, t0);
  env.gain.linearRampToValueAtTime(gain, t0 + 0.012);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  osc.connect(env).connect(master);
  osc.start(t0);
  osc.stop(t0 + dur + 0.05);
}

/** A short burst of filtered noise: splashes, whooshes, clangs. */
function noise(dur, { freq = 900, q = 1, gain = 0.18, delay = 0, type = 'bandpass' } = {}) {
  if (!context) return;
  const t0 = context.currentTime + delay;
  const length = Math.max(1, Math.floor(context.sampleRate * dur));
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  for (let i = 0; i < length; i += 1) data[i] = Math.random() * 2 - 1;
  const source = context.createBufferSource();
  source.buffer = buffer;
  const filter = context.createBiquadFilter();
  filter.type = type;
  filter.frequency.value = freq;
  filter.Q.value = q;
  const env = context.createGain();
  env.gain.setValueAtTime(gain, t0);
  env.gain.exponentialRampToValueAtTime(0.0001, t0 + dur);
  source.connect(filter).connect(env).connect(master);
  source.start(t0);
}

/** Slow waves against the shoal: looped noise through a wandering low-pass filter. */
function startAmbience() {
  if (!context || ambienceStarted) return;
  ambienceStarted = true;
  const length = context.sampleRate * 4;
  const buffer = context.createBuffer(1, length, context.sampleRate);
  const data = buffer.getChannelData(0);
  let last = 0;
  for (let i = 0; i < length; i += 1) {
    // Pinkish noise: a leaky integrator over white noise reads as surf, not static.
    last = last * 0.96 + (Math.random() * 2 - 1) * 0.04;
    data[i] = last * 3.2;
  }
  const source = context.createBufferSource();
  source.buffer = buffer;
  source.loop = true;
  const filter = context.createBiquadFilter();
  filter.type = 'lowpass';
  filter.frequency.value = 420;
  const gain = context.createGain();
  gain.gain.value = 0.05;
  const lfo = context.createOscillator();
  lfo.frequency.value = 0.09;
  const lfoGain = context.createGain();
  lfoGain.gain.value = 0.028;
  lfo.connect(lfoGain).connect(gain.gain);
  source.connect(filter).connect(gain).connect(master);
  source.start();
  lfo.start();
}

const CUES = {
  select() { tone(660, 0.07, { type: 'triangle', gain: 0.1 }); },
  move() { noise(0.16, { freq: 500, gain: 0.07, type: 'lowpass' }); },
  splash() { noise(0.28, { freq: 1400, gain: 0.1 }); },
  sword() { noise(0.12, { freq: 3200, q: 6, gain: 0.14 }); tone(190, 0.14, { type: 'square', gain: 0.05, slideTo: 90 }); },
  harpoon() { noise(0.2, { freq: 2400, q: 3, gain: 0.1 }); tone(880, 0.18, { type: 'sawtooth', gain: 0.04, slideTo: 320 }); },
  bolt() { tone(1180, 0.16, { type: 'triangle', gain: 0.12, slideTo: 520 }); },
  thunder() { noise(0.5, { freq: 180, gain: 0.3, type: 'lowpass' }); tone(72, 0.5, { gain: 0.24, slideTo: 40 }); },
  hit() { tone(150, 0.16, { type: 'square', gain: 0.14, slideTo: 70 }); noise(0.1, { freq: 800, gain: 0.12 }); },
  crit() { tone(990, 0.22, { type: 'square', gain: 0.1, slideTo: 1480 }); noise(0.22, { freq: 2600, q: 4, gain: 0.16 }); },
  miss() { noise(0.18, { freq: 1800, q: 2, gain: 0.08 }); },
  heal() { [523, 659, 784].forEach((f, i) => tone(f, 0.24, { type: 'triangle', gain: 0.1, delay: i * 0.09 })); },
  shield() { tone(392, 0.3, { type: 'triangle', gain: 0.12 }); tone(587, 0.34, { type: 'triangle', gain: 0.09, delay: 0.07 }); },
  poison() { tone(311, 0.3, { type: 'sawtooth', gain: 0.06, slideTo: 196 }); },
  stun() { tone(1046, 0.3, { type: 'sine', gain: 0.1, slideTo: 784 }); },
  death() { tone(220, 0.55, { type: 'triangle', gain: 0.16, slideTo: 55 }); noise(0.4, { freq: 400, gain: 0.1, type: 'lowpass' }); },
  bell() { [196, 294, 392].forEach((f) => tone(f, 1.1, { type: 'sine', gain: 0.14 })); },
  turn() { tone(440, 0.12, { type: 'triangle', gain: 0.1 }); tone(587, 0.16, { type: 'triangle', gain: 0.1, delay: 0.1 }); },
  enemyTurn() { tone(330, 0.14, { type: 'triangle', gain: 0.1 }); tone(247, 0.2, { type: 'triangle', gain: 0.1, delay: 0.11 }); },
  victory() { [523, 659, 784, 1046].forEach((f, i) => tone(f, 0.42, { type: 'triangle', gain: 0.13, delay: i * 0.14 })); },
  defeat() { [392, 330, 262, 196].forEach((f, i) => tone(f, 0.5, { type: 'triangle', gain: 0.13, delay: i * 0.17 })); },
  confirm() { tone(587, 0.1, { type: 'triangle', gain: 0.1 }); tone(880, 0.14, { type: 'triangle', gain: 0.1, delay: 0.07 }); },
  error() { tone(185, 0.14, { type: 'square', gain: 0.07 }); },
};

/** Play a named cue; unknown names and a locked context are silent no-ops. */
export function playCue(name) {
  if (!context || muted) return;
  const cue = CUES[name];
  if (cue) cue();
}
