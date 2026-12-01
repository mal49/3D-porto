import { SIRENS_ON, EXPLOSION_AT, CHASE_CUTS } from './intro.js';

// The intro's sound effects, synthesised with Web Audio and scheduled up front so they land on exact frames:
// impacts on the launch and the title, a tyre screech in the drift, sirens, a whoosh on every chase cut, and the
// explosion. The music itself is a recorded track mixed in by scripts/record-intro.mjs.
const LAUNCH = 8;
const DRIFT = [16, 20];
const SIREN_FADE = 48;
const TITLE = 56;

// Live, call it from a click or tap (browsers only start sound for one). Pass an OfflineAudioContext to render it to a file.
export function playIntroSound(ctx = new AudioContext()) {
  const master = ctx.createGain();
  master.gain.value = 0.8;
  master.connect(ctx.destination);
  const t0 = ctx.currentTime + 0.05;

  const reverb = ctx.createConvolver();
  const impulse = ctx.createBuffer(2, ctx.sampleRate * 3, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const data = impulse.getChannelData(c);
    for (let i = 0; i < data.length; i++) data[i] = (Math.random() * 2 - 1) * (1 - i / data.length) ** 3;
  }
  reverb.buffer = impulse;
  const wet = ctx.createGain();
  wet.gain.value = 0.35;
  reverb.connect(wet).connect(master);

  const noise = ctx.createBuffer(1, ctx.sampleRate * 2, ctx.sampleRate);
  const samples = noise.getChannelData(0);
  for (let i = 0; i < samples.length; i++) samples[i] = Math.random() * 2 - 1;

  // A gain that swells to `peak` and dies away; exponential ramps need a floor above zero. `send` is how much goes to the hall.
  function envelope(at, attack, hold, release, peak, send = 0.3) {
    const gain = ctx.createGain();
    gain.gain.setValueAtTime(0.0001, at);
    gain.gain.exponentialRampToValueAtTime(peak, at + attack);
    gain.gain.setValueAtTime(peak, at + attack + hold);
    gain.gain.exponentialRampToValueAtTime(0.0001, at + attack + hold + release);
    gain.connect(master);
    if (send > 0) {
      const sendGain = ctx.createGain();
      sendGain.gain.value = send;
      gain.connect(sendGain).connect(reverb);
    }
    return gain;
  }
  function tone(type, frequency, at, length, out) {
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(frequency, at);
    osc.connect(out);
    osc.start(at);
    osc.stop(at + length);
    return osc;
  }
  function noiseBurst(at, length, filterType, frequency, out, q = 1) {
    const source = ctx.createBufferSource();
    source.buffer = noise;
    source.loop = true;
    const filter = ctx.createBiquadFilter();
    filter.type = filterType;
    filter.frequency.setValueAtTime(frequency, at);
    filter.Q.value = q;
    source.connect(filter).connect(out);
    source.start(at);
    source.stop(at + length);
    return filter;
  }

  // A cinematic impact: a sub drop under a burst of low noise.
  function impact(at, peak) {
    tone('sine', 70, at, 2.5, envelope(at, 0.005, 0.2, 2, peak, 0)).frequency.exponentialRampToValueAtTime(28, at + 2);
    noiseBurst(at, 2, 'lowpass', 500, envelope(at, 0.003, 0.05, 1.6, peak * 0.5, 0.6));
  }
  // Air rushing past the lens on a cut: band-passed noise sweeping down.
  function whoosh(at, peak) {
    noiseBurst(at - 0.25, 0.6, 'bandpass', 3500, envelope(at - 0.25, 0.22, 0.02, 0.3, peak, 0.2), 2)
      .frequency.exponentialRampToValueAtTime(500, at + 0.3);
  }
  // Tyres sliding: narrow noise wavering around 2.6 kHz.
  function screech(start, end, peak) {
    const filter = noiseBurst(t0 + start, end - start, 'bandpass', 2600, envelope(t0 + start, 0.15, end - start - 0.6, 0.45, peak, 0.25), 9);
    for (let at = start; at < end; at += 0.25) filter.frequency.setValueAtTime(2300 + ((at * 7919) % 1) * 700, t0 + at);
  }
  // A police siren's rising and falling wail, panned; `muffleAt` dulls it as if heard through the blast.
  function siren(start, end, detune, pan, muffleAt) {
    const voice = ctx.createOscillator();
    voice.type = 'sawtooth';
    voice.frequency.value = 1050 + detune;
    const sweep = ctx.createOscillator();
    sweep.type = 'triangle';
    sweep.frequency.value = 0.42 + detune / 4000;
    const depth = ctx.createGain();
    depth.gain.value = 420;
    sweep.connect(depth).connect(voice.frequency);
    const muffle = ctx.createBiquadFilter();
    muffle.type = 'lowpass';
    muffle.frequency.value = 2600;
    if (muffleAt) {
      muffle.frequency.setValueAtTime(2600, t0 + muffleAt);
      muffle.frequency.exponentialRampToValueAtTime(420, t0 + muffleAt + 0.3);
    }
    const panner = ctx.createStereoPanner();
    panner.pan.value = pan;
    const level = ctx.createGain();
    level.gain.setValueAtTime(0.0001, t0 + start);
    level.gain.exponentialRampToValueAtTime(0.04, t0 + start + 0.5);
    level.gain.setValueAtTime(0.04, t0 + end - 1.5);
    level.gain.exponentialRampToValueAtTime(0.0001, t0 + end);
    voice.connect(muffle).connect(panner).connect(level).connect(master);
    for (const osc of [voice, sweep]) {
      osc.start(t0 + start);
      osc.stop(t0 + end);
    }
  }
  // The explosion: a sub drop, a roar of filtered noise, crackle, then a ringing in the ears.
  function explosion(at) {
    tone('sine', 85, at, 3.5, envelope(at, 0.005, 0.4, 3, 1, 0)).frequency.exponentialRampToValueAtTime(24, at + 3);
    noiseBurst(at, 3.5, 'lowpass', 1500, envelope(at, 0.003, 0.25, 3, 0.9, 0.6)).frequency.exponentialRampToValueAtTime(180, at + 3);
    for (let i = 0; i < 40; i++) {
      const crack = at + 0.1 + Math.random() * 2.5;
      noiseBurst(crack, 0.05, 'highpass', 2500, envelope(crack, 0.001, 0.005, 0.04, 0.05 + Math.random() * 0.12, 0.3));
    }
    tone('sine', 3400, at + 0.1, 3.5, envelope(at + 0.1, 0.2, 0.6, 2.6, 0.02, 0));
  }

  impact(t0 + LAUNCH, 0.7);
  screech(...DRIFT, 0.12);
  siren(SIRENS_ON, EXPLOSION_AT, 0, -0.4, null);
  siren(SIRENS_ON + 0.6, SIREN_FADE, 35, 0.4, EXPLOSION_AT);
  for (const cut of CHASE_CUTS) whoosh(t0 + cut, 0.35);
  explosion(t0 + EXPLOSION_AT);
  impact(t0 + TITLE, 0.8);

  return {
    // Fades out and releases the audio device; safe to call more than once.
    stop(fadeSeconds = 0.8) {
      if (ctx.state === 'closed' || !ctx.close) return;
      const now = ctx.currentTime;
      master.gain.cancelScheduledValues(now);
      master.gain.setValueAtTime(Math.max(master.gain.value, 0.0001), now);
      master.gain.exponentialRampToValueAtTime(0.0001, now + fadeSeconds);
      setTimeout(() => ctx.state !== 'closed' && ctx.close(), fadeSeconds * 1000 + 100);
    },
  };
}
