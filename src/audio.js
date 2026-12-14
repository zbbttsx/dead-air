import { clamp, lerp } from "./utils.js";

const clamp01 = (v) => clamp(v, 0, 1);

/**
 * Fully procedural soundscape: wind, relay hum, tape static, drones,
 * hydraulic machinery, footsteps and the voice of the thing on the band.
 */
export class AudioEngine {
  constructor() {
    this.ctx = null;
    this.master = null;
    this.ready = false;
    this.muted = false;
    this.time = 0;
    this.tension = 0;
    this.entityProximity = 0;
    this.chase = false;
    this.heartTimer = 0;
    this.heartRate = 0;
    this.tuningActive = false;
    this.tuningProgress = 0;
    this.footCounter = 0;
    this.volume = 0.82;
  }

  /* ------------------------------------------------------------------ */
  /* Graph construction                                                  */
  /* ------------------------------------------------------------------ */

  async init() {
    if (this.ready) {
      if (this.ctx.state === "suspended") await this.ctx.resume();
      return;
    }
    const Ctx = window.AudioContext || window.webkitAudioContext;
    if (!Ctx) return;
    this.ctx = new Ctx({ latencyHint: "interactive" });

    this.master = this.ctx.createGain();
    this.master.gain.value = 0;
    this.compressor = this.ctx.createDynamicsCompressor();
    this.compressor.threshold.value = -18;
    this.compressor.knee.value = 22;
    this.compressor.ratio.value = 3.4;
    this.compressor.attack.value = 0.01;
    this.compressor.release.value = 0.28;
    this.master.connect(this.compressor);
    this.compressor.connect(this.ctx.destination);

    this.white = this.makeNoise(3.0, false);
    this.brown = this.makeNoise(4.0, true);

    this.buildWind();
    this.buildRoomTone();
    this.buildDrone();
    this.buildHum();
    this.buildEntityLayer();
    this.buildTuningLayer();
    this.buildChaseLayer();

    this.ready = true;
    await this.ctx.resume();
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.ctx.currentTime, 0.8);
  }

  makeNoise(duration, brown = false) {
    const sr = this.ctx.sampleRate;
    const length = Math.floor(sr * duration);
    const buffer = this.ctx.createBuffer(2, length, sr);
    for (let channel = 0; channel < 2; channel++) {
      const data = buffer.getChannelData(channel);
      let last = 0;
      for (let i = 0; i < length; i++) {
        const white = Math.random() * 2 - 1;
        if (brown) {
          last = (last + 0.02 * white) / 1.02;
          data[i] = last * 3.2;
        } else {
          data[i] = white;
        }
      }
    }
    return buffer;
  }

  loopNoise(buffer) {
    const src = this.ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;
    src.start(0, Math.random() * buffer.duration);
    return src;
  }

  buildWind() {
    const ctx = this.ctx;
    this.windHighSrc = this.loopNoise(this.white);
    const highFilter = ctx.createBiquadFilter();
    highFilter.type = "bandpass";
    highFilter.frequency.value = 620;
    highFilter.Q.value = 0.62;
    this.windFilter = highFilter;
    this.windHighGain = ctx.createGain();
    this.windHighGain.gain.value = 0;
    this.windHighSrc.connect(highFilter).connect(this.windHighGain).connect(this.master);

    // Slow gust modulation.
    const gust = ctx.createOscillator();
    gust.type = "sine";
    gust.frequency.value = 0.071;
    const gustDepth = ctx.createGain();
    gustDepth.gain.value = 0.05;
    gust.connect(gustDepth).connect(this.windHighGain.gain);
    gust.start();
    const gust2 = ctx.createOscillator();
    gust2.type = "sine";
    gust2.frequency.value = 0.023;
    const gust2Depth = ctx.createGain();
    gust2Depth.gain.value = 0.035;
    gust2.connect(gust2Depth).connect(highFilter.frequency);
    gust2.start();

    this.windLowSrc = this.loopNoise(this.brown);
    const lowFilter = ctx.createBiquadFilter();
    lowFilter.type = "lowpass";
    lowFilter.frequency.value = 165;
    lowFilter.Q.value = 0.8;
    this.windLowFilter = lowFilter;
    this.windLowGain = ctx.createGain();
    this.windLowGain.gain.value = 0;
    this.windLowSrc.connect(lowFilter).connect(this.windLowGain).connect(this.master);
  }

  buildRoomTone() {
    const ctx = this.ctx;
    const src = this.loopNoise(this.brown);
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 240;
    this.roomFilter = filter;
    this.roomGain = ctx.createGain();
    this.roomGain.gain.value = 0;
    src.connect(filter).connect(this.roomGain).connect(this.master);
  }

  buildDrone() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0.0;
    this.droneBus = bus;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 340;
    filter.Q.value = 0.6;
    this.droneFilter = filter;
    filter.connect(bus).connect(this.master);

    const specs = [
      { freq: 41.2, type: "sine", gain: 0.16, detune: 0 },
      { freq: 55.0, type: "triangle", gain: 0.075, detune: 4 },
      { freq: 82.4, type: "sawtooth", gain: 0.03, detune: -7 },
      { freq: 110.0, type: "sine", gain: 0.022, detune: 3 },
    ];
    this.drones = [];
    for (const spec of specs) {
      const osc = ctx.createOscillator();
      osc.type = spec.type;
      osc.frequency.value = spec.freq;
      osc.detune.value = spec.detune;
      const g = ctx.createGain();
      g.gain.value = spec.gain;
      osc.connect(g).connect(filter);
      osc.start();
      this.drones.push({ osc, gain: g, base: spec.gain });
    }

    // An unstable high sine that rises with tension.
    const high = ctx.createOscillator();
    high.type = "sine";
    high.frequency.value = 466.2;
    this.tensionOsc = high;
    this.tensionGain = ctx.createGain();
    this.tensionGain.gain.value = 0;
    high.connect(this.tensionGain).connect(this.master);
    high.start();

    const shimmer = ctx.createOscillator();
    shimmer.type = "sine";
    shimmer.frequency.value = 932.3;
    shimmer.detune.value = 8;
    this.shimmerGain = ctx.createGain();
    this.shimmerGain.gain.value = 0;
    shimmer.connect(this.shimmerGain).connect(this.master);
    shimmer.start();
  }

  buildHum() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    this.humBus = bus;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 420;
    filter.Q.value = 0.9;
    filter.connect(bus).connect(this.master);

    this.humOscs = [];
    for (const [freq, gain] of [[60, 0.06], [120, 0.028], [180, 0.014], [240, 0.006]]) {
      const osc = ctx.createOscillator();
      osc.type = "sine";
      osc.frequency.value = freq;
      const g = ctx.createGain();
      g.gain.value = gain;
      osc.connect(g).connect(filter);
      osc.start();
      this.humOscs.push(osc);
    }
    // Relay chatter: a fast, very quiet pulse.
    const pulse = ctx.createOscillator();
    pulse.type = "square";
    pulse.frequency.value = 7.3;
    this.humPulse = ctx.createGain();
    this.humPulse.gain.value = 0;
    pulse.connect(this.humPulse).connect(bus.gain);
    pulse.start();
  }

  buildEntityLayer() {
    const ctx = this.ctx;
    const panner = ctx.createStereoPanner();
    panner.pan.value = 0;
    this.entityPanner = panner;
    this.entityGain = ctx.createGain();
    this.entityGain.gain.value = 0;
    this.entityGain.connect(panner).connect(this.master);

    const staticSrc = this.loopNoise(this.white);
    const staticFilter = ctx.createBiquadFilter();
    staticFilter.type = "bandpass";
    staticFilter.frequency.value = 1650;
    staticFilter.Q.value = 0.75;
    staticSrc.connect(staticFilter).connect(this.entityGain);

    const sub = ctx.createOscillator();
    sub.type = "sine";
    sub.frequency.value = 31.7;
    this.entitySub = ctx.createGain();
    this.entitySub.gain.value = 0;
    sub.connect(this.entitySub).connect(panner);
    sub.start();

    // Carrier whine of the microphone head.
    const whine = ctx.createOscillator();
    whine.type = "sawtooth";
    whine.frequency.value = 388;
    const whineFilter = ctx.createBiquadFilter();
    whineFilter.type = "bandpass";
    whineFilter.frequency.value = 1100;
    whineFilter.Q.value = 2.2;
    this.entityWhine = ctx.createGain();
    this.entityWhine.gain.value = 0;
    whine.connect(whineFilter).connect(this.entityWhine).connect(panner);
    whine.start();

    // A second unstable tone for the entity's "voice" when close.
    const formant = ctx.createOscillator();
    formant.type = "square";
    formant.frequency.value = 117;
    const formantFilter = ctx.createBiquadFilter();
    formantFilter.type = "bandpass";
    formantFilter.frequency.value = 720;
    formantFilter.Q.value = 4.0;
    this.entityFormant = ctx.createGain();
    this.entityFormant.gain.value = 0;
    formant.connect(formantFilter).connect(this.entityFormant).connect(panner);
    formant.start();
    this.entityFormantOsc = formant;
  }

  buildTuningLayer() {
    const ctx = this.ctx;
    const src = this.loopNoise(this.white);
    const filter = ctx.createBiquadFilter();
    filter.type = "bandpass";
    filter.frequency.value = 1400;
    filter.Q.value = 1.1;
    this.tuningGain = ctx.createGain();
    this.tuningGain.gain.value = 0;
    src.connect(filter).connect(this.tuningGain).connect(this.master);
    this.tuningFilter = filter;

    const tone = ctx.createOscillator();
    tone.type = "sine";
    tone.frequency.value = 440;
    this.tuningToneGain = ctx.createGain();
    this.tuningToneGain.gain.value = 0;
    tone.connect(this.tuningToneGain).connect(this.master);
    tone.start();
    this.tuningTone = tone;
  }

  buildChaseLayer() {
    const ctx = this.ctx;
    const bus = ctx.createGain();
    bus.gain.value = 0;
    this.chaseBus = bus;
    bus.connect(this.master);
    const low = ctx.createOscillator();
    low.type = "sawtooth";
    low.frequency.value = 43.6;
    const filter = ctx.createBiquadFilter();
    filter.type = "lowpass";
    filter.frequency.value = 180;
    low.connect(filter).connect(bus);
    low.start();

    const pulse = ctx.createOscillator();
    pulse.type = "square";
    pulse.frequency.value = 3.4;
    const pulseGain = ctx.createGain();
    pulseGain.gain.value = 0.05;
    pulse.connect(pulseGain).connect(bus.gain);
    pulse.start();

    const tick = ctx.createOscillator();
    tick.type = "triangle";
    tick.frequency.value = 1244;
    const tickGain = ctx.createGain();
    tickGain.gain.value = 0.028;
    tick.connect(tickGain).connect(bus);
    tick.start();
  }

  /* ------------------------------------------------------------------ */
  /* Stingers and one-shots                                              */
  /* ------------------------------------------------------------------ */

  now() {
    return this.ctx ? this.ctx.currentTime : 0;
  }

  noiseBurst({ duration = 0.2, gain = 0.2, type = "lowpass", frequency = 900, q = 0.8, start = 0, pan = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = this.now() + start;
    const src = ctx.createBufferSource();
    src.buffer = this.white;
    src.playbackRate.value = 0.85 + Math.random() * 0.3;
    const filter = ctx.createBiquadFilter();
    filter.type = type;
    filter.frequency.value = frequency;
    filter.Q.value = q;
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    let node = src.connect(filter).connect(g);
    if (pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      node = node.connect(panner).connect(this.master);
    } else {
      node.connect(this.master);
    }
    src.start(t, Math.random() * 1.2);
    src.stop(t + duration + 0.05);
  }

  tone({ freq = 220, endFreq = null, duration = 0.4, type = "sine", gain = 0.1, start = 0, filter = null, pan = 0 }) {
    if (!this.ready) return;
    const ctx = this.ctx;
    const t = this.now() + start;
    const osc = ctx.createOscillator();
    osc.type = type;
    osc.frequency.setValueAtTime(freq, t);
    if (endFreq !== null) osc.frequency.exponentialRampToValueAtTime(Math.max(8, endFreq), t + duration);
    const g = ctx.createGain();
    g.gain.setValueAtTime(0.0001, t);
    g.gain.exponentialRampToValueAtTime(Math.max(0.0002, gain), t + 0.012);
    g.gain.exponentialRampToValueAtTime(0.0001, t + duration);
    let chain = osc;
    if (filter) {
      const biquad = ctx.createBiquadFilter();
      biquad.type = filter.type ?? "lowpass";
      biquad.frequency.value = filter.frequency ?? 500;
      biquad.Q.value = filter.q ?? 0.7;
      chain = chain.connect(biquad);
    }
    let output = chain.connect(g);
    if (pan !== 0) {
      const panner = ctx.createStereoPanner();
      panner.pan.value = pan;
      output = output.connect(panner);
    }
    output.connect(this.master);
    osc.start(t);
    osc.stop(t + duration + 0.06);
  }

  footstep(running = false, surface = "wood") {
    if (!this.ready) return;
    this.footCounter++;
    const gain = running ? 0.1 : 0.062;
    const jitter = 0.94 + Math.random() * 0.12;
    if (surface === "snow") {
      this.noiseBurst({ duration: 0.16, gain: gain * 0.9, type: "lowpass", frequency: 720 * jitter });
      this.noiseBurst({ duration: 0.09, gain: gain * 0.28, type: "highpass", frequency: 2500, start: 0.01 });
    } else if (surface === "basement") {
      this.noiseBurst({ duration: 0.12, gain: gain, type: "lowpass", frequency: 480 * jitter });
      this.tone({ freq: 110 * jitter, endFreq: 62, duration: 0.16, type: "triangle", gain: gain * 0.35 });
      if (this.footCounter % 3 === 0) {
        this.noiseBurst({ duration: 0.2, gain: gain * 0.14, type: "bandpass", frequency: 2350, q: 5 });
      }
    } else {
      this.noiseBurst({ duration: 0.1, gain: gain, type: "lowpass", frequency: 620 * jitter });
      this.tone({ freq: 128 * jitter, endFreq: 74, duration: 0.12, type: "sine", gain: gain * 0.3 });
    }
  }

  door() {
    if (!this.ready) return;
    this.noiseBurst({ duration: 1.1, gain: 0.15, type: "highpass", frequency: 1400 });
    this.tone({ freq: 86, endFreq: 48, duration: 1.5, type: "sawtooth", gain: 0.09, filter: { type: "lowpass", frequency: 300 } });
    this.noiseBurst({ duration: 0.5, gain: 0.12, type: "bandpass", frequency: 300, q: 1.5, start: 0.1 });
    this.tone({ freq: 44, endFreq: 28, duration: 0.7, type: "sine", gain: 0.22, start: 1.25 });
    this.noiseBurst({ duration: 0.3, gain: 0.1, type: "lowpass", frequency: 500, start: 1.3 });
  }

  breaker() {
    if (!this.ready) return;
    this.tone({ freq: 62, endFreq: 34, duration: 0.5, type: "sine", gain: 0.28 });
    this.noiseBurst({ duration: 0.18, gain: 0.22, type: "bandpass", frequency: 900, q: 1.2 });
    this.tone({ freq: 118, endFreq: 236, duration: 1.2, type: "sawtooth", gain: 0.05, start: 0.1, filter: { type: "lowpass", frequency: 800 } });
    this.tone({ freq: 237, endFreq: 118, duration: 1.6, type: "sine", gain: 0.02, start: 0.1 });
    this.noiseBurst({ duration: 1.4, gain: 0.06, type: "highpass", frequency: 2400, start: 0.15 });
  }

  switchClick() {
    if (!this.ready) return;
    this.noiseBurst({ duration: 0.045, gain: 0.09, type: "highpass", frequency: 2200 });
    this.tone({ freq: 2000, endFreq: 900, duration: 0.03, type: "square", gain: 0.015 });
  }

  ladder() {
    if (!this.ready) return;
    this.noiseBurst({ duration: 0.12, gain: 0.08, type: "bandpass", frequency: 620, q: 1.6 });
    this.tone({ freq: 68, endFreq: 45, duration: 0.42, type: "sine", gain: 0.09, start: 0.06 });
    this.noiseBurst({ duration: 0.2, gain: 0.05, type: "highpass", frequency: 2100, start: 0.28 });
    this.tone({ freq: 74, endFreq: 49, duration: 0.5, type: "sine", gain: 0.07, start: 0.65 });
    this.noiseBurst({ duration: 0.16, gain: 0.06, type: "bandpass", frequency: 1400, q: 2.2, start: 1.0 });
  }

  tuneLock() {
    if (!this.ready) return;
    this.tone({ freq: 660, duration: 0.16, type: "sine", gain: 0.09 });
    this.tone({ freq: 990, duration: 0.4, type: "sine", gain: 0.06, start: 0.17 });
    this.noiseBurst({ duration: 0.5, gain: 0.08, type: "bandpass", frequency: 2800, q: 1.4, start: 0.05 });
  }

  masterFeedCut() {
    if (!this.ready) return;
    // A huge electrical snap, then the room falls into a deeper silence.
    this.noiseBurst({ duration: 0.35, gain: 0.34, type: "highpass", frequency: 1200 });
    this.tone({ freq: 130, endFreq: 24, duration: 2.6, type: "sawtooth", gain: 0.22, filter: { type: "lowpass", frequency: 1200 } });
    this.tone({ freq: 3400, endFreq: 60, duration: 1.5, type: "square", gain: 0.045 });
    this.noiseBurst({ duration: 1.8, gain: 0.16, type: "bandpass", frequency: 420, q: 0.6, start: 0.2 });
    this.tone({ freq: 49, endFreq: 32, duration: 3.2, type: "sine", gain: 0.2, start: 0.4 });
  }

  scare(intensity = 1) {
    if (!this.ready) return;
    const g = clamp(intensity, 0.3, 1.6);
    this.noiseBurst({ duration: 0.7, gain: 0.22 * g, type: "bandpass", frequency: 1800, q: 0.5 });
    this.noiseBurst({ duration: 1.1, gain: 0.12 * g, type: "lowpass", frequency: 350, start: 0.03 });
    this.tone({ freq: 880, endFreq: 82, duration: 1.2, type: "sawtooth", gain: 0.08 * g, filter: { type: "lowpass", frequency: 2200 } });
    this.tone({ freq: 932, endFreq: 90, duration: 1.1, type: "square", gain: 0.03 * g });
    this.tone({ freq: 36, endFreq: 26, duration: 2.4, type: "sine", gain: 0.26 * g });
  }

  announcerVoice(kind = "whisper") {
    if (!this.ready) return;
    if (kind === "whisper") {
      this.noiseBurst({ duration: 1.6, gain: 0.055, type: "bandpass", frequency: 1250, q: 2.4 });
      this.tone({ freq: 118, endFreq: 96, duration: 1.8, type: "triangle", gain: 0.035, filter: { type: "bandpass", frequency: 640, q: 4 } });
      return;
    }
    if (kind === "page") {
      this.tone({ freq: 740, duration: 0.26, type: "sine", gain: 0.05 });
      this.tone({ freq: 740, duration: 0.26, type: "sine", gain: 0.05, start: 0.42 });
      this.tone({ freq: 990, duration: 0.5, type: "sine", gain: 0.04, start: 0.84 });
      return;
    }
    // Full, distorted carrier scream.
    this.scare(1.25);
    this.tone({ freq: 210, endFreq: 41, duration: 2.0, type: "sawtooth", gain: 0.16, filter: { type: "bandpass", frequency: 500, q: 3 } });
    this.tone({ freq: 307, endFreq: 57, duration: 1.8, type: "square", gain: 0.07, filter: { type: "lowpass", frequency: 900 } });
    this.noiseBurst({ duration: 1.4, gain: 0.11, type: "bandpass", frequency: 900, q: 0.6 });
  }

  glitch() {
    if (!this.ready) return;
    for (let i = 0; i < 4; i++) {
      this.noiseBurst({ duration: 0.055, gain: 0.08, type: "highpass", frequency: 1800, start: i * 0.08 });
      this.tone({ freq: 1200 - i * 180, duration: 0.04, type: "square", gain: 0.02, start: i * 0.08 });
    }
  }

  powerDown() {
    if (!this.ready) return;
    this.tone({ freq: 240, endFreq: 28, duration: 1.6, type: "sawtooth", gain: 0.12, filter: { type: "lowpass", frequency: 700 } });
    this.noiseBurst({ duration: 0.25, gain: 0.1, type: "lowpass", frequency: 400 });
    this.tone({ freq: 60, endFreq: 38, duration: 0.8, type: "sine", gain: 0.14, start: 0.1 });
  }

  powerOnSwell() {
    if (!this.ready) return;
    this.tone({ freq: 60, endFreq: 120, duration: 2.2, type: "sawtooth", gain: 0.08, filter: { type: "lowpass", frequency: 260 } });
    this.noiseBurst({ duration: 1.6, gain: 0.06, type: "highpass", frequency: 2600 });
  }

  heartbeat(intensity = 1) {
    if (!this.ready) return;
    const t = this.now();
    const g = 0.12 * clamp(intensity, 0.4, 1.6);
    this.tone({ freq: 58, endFreq: 32, duration: 0.18, type: "sine", gain: g });
    this.tone({ freq: 47, endFreq: 29, duration: 0.22, type: "sine", gain: g * 0.65, start: 0.17 });
  }

  breath() {
    if (!this.ready) return;
    this.noiseBurst({ duration: 0.6, gain: 0.028, type: "bandpass", frequency: 950, q: 0.8 });
  }

  setChase(on) {
    this.chase = on;
    if (!this.ready) return;
    this.chaseBus.gain.setTargetAtTime(on ? 0.1 : 0, this.now(), 0.8);
  }

  /* ------------------------------------------------------------------ */
  /* Continuous state                                                    */
  /* ------------------------------------------------------------------ */

  start() {
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(this.muted ? 0 : this.volume, this.now(), 1.2);
    this.windHighGain.gain.setTargetAtTime(0.16, this.now(), 3.0);
    this.windLowGain.gain.setTargetAtTime(0.17, this.now(), 3.0);
    this.roomGain.gain.setTargetAtTime(0.045, this.now(), 3.0);
    this.droneBus.gain.setTargetAtTime(0.34, this.now(), 4.0);
  }

  setMuted(muted) {
    this.muted = muted;
    if (!this.ready) return;
    this.master.gain.setTargetAtTime(muted ? 0 : this.volume, this.now(), 0.3);
  }

  setScene(scene) {
    if (!this.ready) return;
    const now = this.now();
    if (scene === "exterior") {
      this.windHighGain.gain.setTargetAtTime(0.2, now, 1.6);
      this.windLowGain.gain.setTargetAtTime(0.2, now, 1.6);
      this.windFilter.frequency.setTargetAtTime(720, now, 1.6);
      this.roomGain.gain.setTargetAtTime(0.012, now, 1.6);
      this.roomFilter.frequency.setTargetAtTime(180, now, 1.6);
    } else if (scene === "basement") {
      this.windHighGain.gain.setTargetAtTime(0.03, now, 1.4);
      this.windLowGain.gain.setTargetAtTime(0.1, now, 1.4);
      this.windFilter.frequency.setTargetAtTime(210, now, 1.4);
      this.roomGain.gain.setTargetAtTime(0.13, now, 1.4);
      this.roomFilter.frequency.setTargetAtTime(150, now, 1.4);
    } else {
      this.windHighGain.gain.setTargetAtTime(0.075, now, 1.4);
      this.windLowGain.gain.setTargetAtTime(0.12, now, 1.4);
      this.windFilter.frequency.setTargetAtTime(320, now, 1.4);
      this.roomGain.gain.setTargetAtTime(0.07, now, 1.4);
      this.roomFilter.frequency.setTargetAtTime(260, now, 1.4);
    }
  }

  setTension(value) {
    this.tension = clamp01(value);
    if (!this.ready) return;
    const now = this.now();
    this.tensionGain.gain.setTargetAtTime(0.006 + this.tension * 0.04, now, 1.0);
    this.tensionOsc.frequency.setTargetAtTime(466 + this.tension * 47, now, 1.4);
    this.shimmerGain.gain.setTargetAtTime(this.tension * 0.012, now, 1.2);
    this.droneFilter.frequency.setTargetAtTime(300 + this.tension * 420, now, 1.2);
  }

  setEntity(proximity, pan = 0) {
    this.entityProximity = clamp01(proximity);
    if (!this.ready) return;
    const now = this.now();
    const p = this.entityProximity;
    this.entityGain.gain.setTargetAtTime(p * p * 0.26 + (p > 0.02 ? 0.006 : 0), now, 0.15);
    this.entitySub.gain.setTargetAtTime(p * p * 0.13, now, 0.2);
    this.entityWhine.gain.setTargetAtTime(p > 0.08 ? p * 0.016 : 0, now, 0.3);
    this.entityFormant.gain.setTargetAtTime(p > 0.35 ? (p - 0.35) * 0.06 : 0, now, 0.2);
    this.entityPanner.pan.setTargetAtTime(clamp(pan, -1, 1), now, 0.12);
    this.entityFormantOsc.frequency.setTargetAtTime(106 + p * 50 + Math.sin(this.time * 3.1) * 8, now, 0.2);
  }

  setPower(on) {
    if (!this.ready) return;
    const now = this.now();
    this.humBus.gain.setTargetAtTime(on ? 0.07 : 0.0, now, on ? 1.8 : 2.4);
    this.humPulse.gain.setTargetAtTime(on ? 0.008 : 0, now, 1.4);
  }

  setEmergency(on) {
    if (!this.ready) return;
    const now = this.now();
    this.humBus.gain.setTargetAtTime(on ? 0.006 : 0.05, now, 1.2);
    this.humOscs[0].frequency.setTargetAtTime(on ? 48 : 60, now, 1.2);
    this.droneBus.gain.setTargetAtTime(on ? 0.6 : 0.34, now, 2.0);
  }

  setTuning(active, progress = 0) {
    this.tuningActive = active;
    this.tuningProgress = progress;
    if (!this.ready) return;
    const now = this.now();
    this.tuningGain.gain.setTargetAtTime(active ? 0.085 : 0, now, 0.2);
    this.tuningToneGain.gain.setTargetAtTime(active ? 0.012 : 0, now, 0.2);
    this.tuningFilter.frequency.setTargetAtTime(900 + progress * 22, now, 0.1);
    this.tuningTone.frequency.setTargetAtTime(180 + progress * 7.4, now, 0.1);
    this.roomGain.gain.setTargetAtTime(active ? 0.02 : 0.07, now, 0.4);
  }

  update(dt) {
    if (!this.ready) return;
    this.time += dt;
    const tension = Math.max(this.tension, this.chase ? 0.65 : 0);
    const interval = lerp(1.4, 0.42, tension);
    this.heartTimer -= dt;
    if (tension > 0.16 && this.heartTimer <= 0) {
      this.heartTimer = interval * (0.9 + Math.random() * 0.2);
      this.heartbeat(0.6 + tension * 0.7);
      if (this.chase && Math.random() < 0.4) this.breath();
    }
    if (this.chase) {
      this.chaseBus.gain.setTargetAtTime(0.085 + this.entityProximity * 0.12, this.now(), 0.5);
    }
  }

  dispose() {
    if (!this.ctx) return;
    try {
      this.ctx.close();
    } catch (err) {
      /* already closed */
    }
    this.ctx = null;
    this.ready = false;
  }
}
