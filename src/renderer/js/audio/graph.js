// Graphe audio : pistes de mixage, effets et instruments.
// Fonctionne aussi bien sur un AudioContext (temps réel) que sur un
// OfflineAudioContext (export), d'où l'absence de tout état global.

import { midiToFreq, stepSeconds } from '../../../core/model.js';

const dbToGain = (db) => Math.pow(10, db / 20);

function distortionCurve(drive) {
  const n = 1024, curve = new Float32Array(n), k = 1 + drive * 40;
  for (let i = 0; i < n; i++) {
    const x = (i / (n - 1)) * 2 - 1;
    curve[i] = Math.tanh(k * x) / Math.tanh(k);
  }
  return curve;
}

function impulse(ctx, seconds) {
  const len = Math.max(1, Math.floor(ctx.sampleRate * seconds));
  const buf = ctx.createBuffer(2, len, ctx.sampleRate);
  for (let c = 0; c < 2; c++) {
    const d = buf.getChannelData(c);
    for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  }
  return buf;
}

// ---------- Effets ----------

function wetDry(ctx) {
  const input = ctx.createGain(), output = ctx.createGain(), dry = ctx.createGain(), wet = ctx.createGain();
  input.connect(dry).connect(output);
  wet.connect(output);
  return { input, output, dry, wet, setMix(m) { wet.gain.value = m; dry.gain.value = 1 - m * 0.5; } };
}

const EFFECT_BUILDERS = {
  eq(ctx) {
    const mk = (type) => { const f = ctx.createBiquadFilter(); f.type = type; return f; };
    const lc = mk('highpass'), low = mk('lowshelf'), m1 = mk('peaking'), m2 = mk('peaking'), high = mk('highshelf'), hc = mk('lowpass');
    lc.Q.value = 0.707; hc.Q.value = 0.707;
    lc.connect(low).connect(m1).connect(m2).connect(high).connect(hc);
    return {
      input: lc, output: hc,
      update(p) {
        lc.frequency.value = p.lowCut ?? 20; hc.frequency.value = p.highCut ?? 20000;
        low.gain.value = p.low; low.frequency.value = p.lowFreq ?? 120;
        m1.gain.value = p.mid; m1.frequency.value = p.midFreq; m1.Q.value = p.midQ ?? 1;
        m2.gain.value = p.mid2 ?? 0; m2.frequency.value = p.mid2Freq ?? 3000; m2.Q.value = p.mid2Q ?? 1;
        high.gain.value = p.high; high.frequency.value = p.highFreq ?? 8000;
      },
    };
  },
  filter(ctx) {
    const f = ctx.createBiquadFilter();
    return { input: f, output: f, update(p) { f.type = ['lowpass', 'highpass', 'bandpass', 'notch'].includes(p.type) ? p.type : 'lowpass'; f.frequency.value = p.freq; f.Q.value = p.q; } };
  },
  reverb(ctx) {
    const wd = wetDry(ctx), conv = ctx.createConvolver();
    let size = null;
    wd.input.connect(conv).connect(wd.wet);
    return { input: wd.input, output: wd.output, update(p) { if (p.size !== size) { size = p.size; conv.buffer = impulse(ctx, size); } wd.setMix(p.mix); } };
  },
  delay(ctx) {
    const wd = wetDry(ctx), d = ctx.createDelay(8), fb = ctx.createGain(), damp = ctx.createBiquadFilter();
    damp.type = 'lowpass'; damp.frequency.value = 4500;
    wd.input.connect(d); d.connect(damp).connect(fb).connect(d); d.connect(wd.wet);
    return { input: wd.input, output: wd.output, update(p, info) { d.delayTime.value = Math.min(8, p.time * 60 / info.bpm); fb.gain.value = p.feedback; wd.setMix(p.mix); } };
  },
  distortion(ctx) {
    const wd = wetDry(ctx), ws = ctx.createWaveShaper(), post = ctx.createGain();
    let drive = null;
    ws.oversample = '2x';
    wd.input.connect(ws).connect(post).connect(wd.wet);
    return { input: wd.input, output: wd.output, update(p) { if (p.drive !== drive) { drive = p.drive; ws.curve = null; ws.curve = distortionCurve(drive); post.gain.value = 1 - drive * 0.45; } wd.wet.gain.value = p.mix; wd.dry.gain.value = 1 - p.mix; } };
  },
  compressor(ctx) {
    const c = ctx.createDynamicsCompressor(), g = ctx.createGain();
    c.connect(g);
    return { input: c, output: g, update(p) { c.threshold.value = p.threshold; c.ratio.value = p.ratio; c.attack.value = p.attack; c.release.value = p.release; c.knee.value = 6; g.gain.value = dbToGain(p.makeup); } };
  },
  // Atténue la piste à chaque note du canal déclencheur (ex. la 808 s'efface sous le kick).
  sidechain(ctx) {
    const g = ctx.createGain();
    let p = { amount: 9, release: 0.18, source: null };
    return {
      input: g, output: g,
      update(np) { p = np; },
      source: () => p.source,
      duck(t) {
        g.gain.setTargetAtTime(Math.pow(10, -p.amount / 20), t, 0.004);
        g.gain.setTargetAtTime(1, t + 0.035, Math.max(0.01, p.release / 3));
      },
    };
  },
  // Largeur stéréo : dose la différence gauche/droite (0 = mono, 1 = neutre, 2 = très large).
  stereo(ctx) {
    const input = ctx.createGain(), split = ctx.createChannelSplitter(2), merge = ctx.createChannelMerger(2);
    input.channelCount = 2; input.channelCountMode = 'explicit';
    const ll = ctx.createGain(), lr = ctx.createGain(), rl = ctx.createGain(), rr = ctx.createGain();
    input.connect(split);
    split.connect(ll, 0); split.connect(lr, 0); split.connect(rl, 1); split.connect(rr, 1);
    ll.connect(merge, 0, 0); rl.connect(merge, 0, 0); lr.connect(merge, 0, 1); rr.connect(merge, 0, 1);
    return { input, output: merge, update(p) { const same = (1 + p.width) / 2, cross = (1 - p.width) / 2; ll.gain.value = same; rr.gain.value = same; lr.gain.value = cross; rl.gain.value = cross; } };
  },
  // Limiteur : gain d'entrée, compression très rapide, puis écrêtage doux au plafond.
  limiter(ctx) {
    const pre = ctx.createGain(), comp = ctx.createDynamicsCompressor(), clip = ctx.createWaveShaper();
    comp.knee.value = 2; comp.ratio.value = 20; comp.attack.value = 0.002; comp.release.value = 0.09;
    clip.oversample = '4x';
    pre.connect(comp).connect(clip);
    let ceiling = null;
    return {
      input: pre, output: clip,
      update(p) {
        pre.gain.value = dbToGain(p.gain);
        comp.threshold.value = p.ceiling - 4;
        if (p.ceiling !== ceiling) {
          ceiling = p.ceiling;
          const c = dbToGain(ceiling), n = 2048, curve = new Float32Array(n), knee = 0.88 * c;
          for (let i = 0; i < n; i++) {
            const x = (i / (n - 1)) * 2 - 1, a = Math.abs(x);
            curve[i] = Math.sign(x) * (a <= knee ? a : knee + (c - knee) * Math.tanh((a - knee) / (c - knee)));
          }
          clip.curve = null; clip.curve = curve;
        }
      },
    };
  },
};

// ---------- Graphe ----------

export class AudioGraph {
  /** @param samples objet exposant get(sampleId) -> { buffer, reversed } */
  constructor(ctx, samples, { live = true, output = null } = {}) {
    this.ctx = ctx;
    this.samples = samples;
    this.live = live;
    this.strips = new Map();
    this.channels = new Map();
    this.sources = new Set();
    this.project = null;
    this.limiter = ctx.createDynamicsCompressor();
    this.limiter.threshold.value = -1.5; this.limiter.knee.value = 0; this.limiter.ratio.value = 20;
    this.limiter.attack.value = 0.002; this.limiter.release.value = 0.12;
    // Le compresseur natif ajoute un gain de compensation automatique : on le retire pour rester à gain unité.
    const trim = ctx.createGain();
    trim.gain.value = Math.pow(10, -(0.6 * (1.5 - 1.5 / 20)) / 20);
    this.limiter.connect(trim).connect(output || ctx.destination);
    const len = ctx.sampleRate * 2;
    this.noise = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = this.noise.getChannelData(0);
    for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  }

  // -- Synchronisation avec le projet --

  sync(project) {
    this.project = project;
    const info = { bpm: project.bpm };
    const anySolo = project.mixer.tracks.some((t) => t.solo && t.id !== 'master');
    const seen = new Set();
    // Le master d'abord : les autres pistes s'y branchent.
    const ordered = [...project.mixer.tracks].sort((a, b) => (a.id === 'master' ? -1 : b.id === 'master' ? 1 : 0));
    for (const t of ordered) {
      seen.add(t.id);
      let s = this.strips.get(t.id);
      if (!s) { s = this._makeStrip(t.id); this.strips.set(t.id, s); }
      const audible = !t.mute && (t.id === 'master' || !anySolo || t.solo);
      this._set(s.fader.gain, audible ? t.volume : 0);
      this._set(s.pan.pan, t.pan);
      this._syncEffects(s, t.effects, info);
    }
    for (const [id, s] of this.strips) if (!seen.has(id)) { s.input.disconnect(); s.fader.disconnect(); s.analyser && s.analyser.disconnect(); this.strips.delete(id); }

    const chSolo = project.channels.some((c) => c.solo);
    const seenCh = new Set();
    for (const c of project.channels) {
      seenCh.add(c.id);
      let node = this.channels.get(c.id);
      if (!node) {
        node = { gain: this.ctx.createGain(), pan: this.ctx.createStereoPanner(), route: null, last: null };
        node.gain.connect(node.pan);
        this.channels.set(c.id, node);
      }
      const audible = !c.mute && (!chSolo || c.solo);
      this._set(node.gain.gain, audible ? c.volume : 0);
      this._set(node.pan.pan, c.pan);
      const target = this.strips.has(c.mixerTrack) ? c.mixerTrack : 'master';
      if (node.route !== target) { node.pan.disconnect(); node.pan.connect(this.strips.get(target).input); node.route = target; }
    }
    for (const [id, node] of this.channels) if (!seenCh.has(id)) { node.pan.disconnect(); this.channels.delete(id); }
  }

  _set(param, value) {
    if (this.live) param.setTargetAtTime(value, this.ctx.currentTime, 0.012);
    else param.value = value;
  }

  _makeStrip(id) {
    const ctx = this.ctx;
    const s = { id, input: ctx.createGain(), pan: ctx.createStereoPanner(), fader: ctx.createGain(), fx: [], fxKey: null, analyser: null };
    s.pan.connect(s.fader);
    if (this.live) {
      s.analyser = ctx.createAnalyser();
      s.analyser.fftSize = 512;
      s.fader.connect(s.analyser);
    }
    s.fader.connect(id === 'master' ? this.limiter : this.strips.get('master').input);
    s.input.connect(s.pan);
    return s;
  }

  _syncEffects(s, effects, info) {
    const active = effects.filter((e) => e.enabled && EFFECT_BUILDERS[e.type]);
    const key = active.map((e) => e.id).join(',');
    if (key !== s.fxKey) {
      s.input.disconnect();
      for (const f of s.fx) f.node.output.disconnect();
      const old = new Map(s.fx.map((f) => [f.id, f]));
      s.fx = active.map((e) => old.get(e.id) || { id: e.id, type: e.type, node: EFFECT_BUILDERS[e.type](this.ctx) });
      let prev = s.input;
      for (const f of s.fx) { prev.connect(f.node.input); prev = f.node.output; }
      prev.connect(s.pan);
      s.fxKey = key;
    }
    active.forEach((e, i) => s.fx[i].node.update(e.params, info));
  }

  // -- Lecture --

  _track(src, endTime) {
    if (!this.live) return;
    this.sources.add(src);
    src.onended = () => this.sources.delete(src);
  }

  stopAll() {
    for (const s of this.sources) { try { s.stop(); } catch { /* déjà arrêté */ } }
    this.sources.clear();
    for (const node of this.channels.values()) node.last = null;
  }

  /** Joue une note sur un canal. time et dur en secondes. */
  playNote(channelId, pitch, vel, time, dur) {
    const c = this.project && this.project.channels.find((x) => x.id === channelId);
    const node = this.channels.get(channelId);
    if (!c || !node) return;
    const t = Math.max(time, this.ctx.currentTime);
    if (c.type === 'synth') this._synth(c.params, node, pitch, vel, t, dur);
    else if (c.type === 'bass808') this._808(c.params, node, pitch, vel, t, dur);
    else if (c.type === 'drum') this._drum(c.params, node.gain, pitch, vel, t);
    else if (c.type === 'sampler') this._sampler(c.params, node.gain, pitch, vel, t, dur);
    if (c.mute) return;
    for (const s of this.strips.values()) for (const f of s.fx) if (f.type === 'sidechain' && f.node.source() === channelId) f.node.duck(t);
  }

  _synth(p, node, pitch, vel, t, dur) {
    const ctx = this.ctx;
    const f = midiToFreq(pitch + (p.tune || 0));
    const o1 = ctx.createOscillator(), o2 = ctx.createOscillator();
    const g1 = ctx.createGain(), g2 = ctx.createGain(), filt = ctx.createBiquadFilter(), amp = ctx.createGain();
    o1.type = p.wave1; o2.type = p.wave2;
    o1.frequency.value = f;
    o2.frequency.value = f * Math.pow(2, p.octave2);
    o2.detune.value = p.detune;
    o1.detune.value = -p.detune / 2;
    g1.gain.value = 1 - p.mix2 * 0.5; g2.gain.value = p.mix2;
    filt.type = 'lowpass'; filt.Q.value = p.resonance;
    const peakF = Math.min(18000, p.cutoff * (1 + p.filterEnv * 10));
    filt.frequency.setValueAtTime(peakF, t);
    filt.frequency.setTargetAtTime(p.cutoff, t + Math.min(p.attack, dur), Math.max(0.01, p.decay / 3));
    const peak = vel * 0.32;
    const a = Math.min(p.attack, dur);
    const end = t + dur;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + a);
    amp.gain.setTargetAtTime(peak * p.sustain, t + a, Math.max(0.005, p.decay / 3));
    amp.gain.setTargetAtTime(0, Math.max(end, t + a + 0.001), Math.max(0.005, p.release / 3));
    o1.connect(g1).connect(filt); o2.connect(g2).connect(filt);
    filt.connect(amp).connect(node.gain);
    const stop = end + p.release * 2 + 0.1;
    o1.start(t); o2.start(t); o1.stop(stop); o2.stop(stop);
    this._track(o1); this._track(o2);
  }

  _808(p, node, pitch, vel, t, dur) {
    const ctx = this.ctx;
    const f = midiToFreq(pitch + (p.tune || 0));
    const osc = ctx.createOscillator(), shaper = ctx.createWaveShaper(), tone = ctx.createBiquadFilter(), amp = ctx.createGain();
    const last = node.last;
    const overlap = last && last.end > t + 0.001;
    if (overlap) {
      last.amp.gain.cancelScheduledValues(t);
      last.amp.gain.setTargetAtTime(0, t, 0.006);
      try { last.osc.stop(t + 0.08); } catch { /* ignore */ }
    }
    osc.type = 'sine';
    if (overlap && p.glide > 0) {
      osc.frequency.setValueAtTime(last.freq, t);
      osc.frequency.exponentialRampToValueAtTime(f, t + p.glide);
    } else {
      osc.frequency.setValueAtTime(f * Math.pow(2, p.pitchDrop / 12), t);
      osc.frequency.setTargetAtTime(f, t, Math.max(0.002, p.dropTime / 3));
    }
    shaper.curve = distortionCurve(p.drive * 0.5);
    tone.type = 'lowpass'; tone.frequency.value = p.tone + f * 2;
    const peak = vel * 0.6 * (1 - p.drive * 0.3);
    const end = t + dur;
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + 0.004);
    amp.gain.setTargetAtTime(0, t + 0.004, p.decay / 2.2);
    amp.gain.setTargetAtTime(0, Math.max(end, t + 0.01), 0.035);
    osc.connect(shaper).connect(tone).connect(amp).connect(node.gain);
    osc.start(t); osc.stop(end + 0.3);
    node.last = { osc, amp, end, freq: f };
    this._track(osc);
  }

  _noise(t, len) {
    const src = this.ctx.createBufferSource();
    src.buffer = this.noise;
    src.loop = true;
    src.start(t, Math.random() * 1.5);
    src.stop(t + len);
    this._track(src);
    return src;
  }

  _env(t, peak, decay, attack = 0.001) {
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + attack);
    g.gain.exponentialRampToValueAtTime(0.0001, t + attack + decay);
    return g;
  }

  _tone(type, t, f0, f1, sweep, len) {
    const o = this.ctx.createOscillator();
    o.type = type;
    o.frequency.setValueAtTime(f0, t);
    if (f1 !== f0) o.frequency.exponentialRampToValueAtTime(f1, t + sweep);
    o.start(t); o.stop(t + len);
    this._track(o);
    return o;
  }

  _drum(p, out, pitch, vel, t) {
    const ctx = this.ctx;
    const tune = Math.pow(2, (pitch - 60 + (p.tune || 0)) / 12);
    const dk = p.decay || 1;
    const tone = p.tone ?? 0.5;
    const v = vel;
    const hp = (freq) => { const f = ctx.createBiquadFilter(); f.type = 'highpass'; f.frequency.value = freq; return f; };
    const bp = (freq, q = 1) => { const f = ctx.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = freq; f.Q.value = q; return f; };
    switch (p.kind) {
      case 'kick': {
        const d = 0.38 * dk;
        this._tone('sine', t, 170 * tune, 46 * tune, 0.09, d + 0.05).connect(this._env(t, v * 0.85, d)).connect(out);
        this._noise(t, 0.03).connect(hp(800 + tone * 3000)).connect(this._env(t, v * 0.25, 0.015)).connect(out);
        break;
      }
      case 'snare': {
        const d = 0.2 * dk;
        this._tone('triangle', t, 240 * tune, 170 * tune, 0.06, 0.15).connect(this._env(t, v * 0.5, 0.11)).connect(out);
        this._noise(t, d + 0.05).connect(hp(900 + tone * 2500)).connect(this._env(t, v * 0.55, d)).connect(out);
        break;
      }
      case 'clap': {
        const d = 0.22 * dk;
        const g = ctx.createGain();
        g.gain.setValueAtTime(0, t);
        for (const off of [0, 0.011, 0.023]) { g.gain.setValueAtTime(v * 0.7, t + off); g.gain.exponentialRampToValueAtTime(0.05, t + off + 0.009); }
        g.gain.setValueAtTime(v * 0.7, t + 0.034);
        g.gain.exponentialRampToValueAtTime(0.0001, t + 0.034 + d);
        this._noise(t, d + 0.1).connect(bp((900 + tone * 1200) * tune, 1.2)).connect(g).connect(out);
        break;
      }
      case 'hat': case 'openhat': case 'crash': {
        const d = (p.kind === 'hat' ? 0.045 : p.kind === 'openhat' ? 0.32 : 1.4) * dk;
        const freq = (p.kind === 'crash' ? 4000 : 6500) + tone * 4000;
        this._noise(t, d + 0.05).connect(hp(freq * Math.min(2, tune))).connect(this._env(t, v * (p.kind === 'crash' ? 0.4 : 0.42), d)).connect(out);
        break;
      }
      case 'tom': {
        const d = 0.32 * dk;
        this._tone('sine', t, 180 * tune, 95 * tune, 0.12, d + 0.05).connect(this._env(t, v * 0.8, d)).connect(out);
        break;
      }
      case 'rim': {
        this._tone('triangle', t, 820 * tune, 820 * tune, 0.01, 0.06).connect(this._env(t, v * 0.5, 0.03 * dk)).connect(out);
        this._noise(t, 0.03).connect(bp(2500, 2)).connect(this._env(t, v * 0.3, 0.012)).connect(out);
        break;
      }
      case 'cowbell': {
        const g = this._env(t, v * 0.3, 0.25 * dk), f = bp(900 * tune, 3);
        this._tone('square', t, 540 * tune, 540 * tune, 0.01, 0.4 * dk).connect(f);
        this._tone('square', t, 805 * tune, 805 * tune, 0.01, 0.4 * dk).connect(f);
        f.connect(g).connect(out);
        break;
      }
      default: { // perc
        const d = 0.12 * dk;
        this._tone('sine', t, 520 * tune, 330 * tune, 0.04, d + 0.05).connect(this._env(t, v * 0.6, d)).connect(out);
      }
    }
  }

  _sampleSource(sample, t, rate, extraOffset = 0, maxDur = Infinity) {
    const entry = this.samples.get(sample.id);
    if (!entry || !entry.buffer) return null;
    const buf = sample.reverse ? entry.reversed() : entry.buffer;
    const total = buf.duration;
    const a = sample.reverse ? 1 - (sample.trimEnd ?? 1) : sample.trimStart || 0;
    const b = sample.reverse ? 1 - (sample.trimStart || 0) : sample.trimEnd ?? 1;
    const offset = a * total + extraOffset;
    const length = Math.min(b * total - offset, maxDur * rate);
    if (length <= 0.001) return null;
    const src = this.ctx.createBufferSource();
    src.buffer = buf;
    src.playbackRate.value = rate;
    src.start(t, offset, length);
    this._track(src);
    return { src, seconds: length / rate };
  }

  _sampler(p, out, pitch, vel, t, dur) {
    const sample = this.project.samples.find((s) => s.id === p.sampleId);
    if (!sample) return;
    const rate = Math.pow(2, (pitch - p.rootNote + (p.tune || 0)) / 12);
    const r = this._sampleSource(sample, t, rate);
    if (!r) return;
    const amp = this.ctx.createGain();
    const peak = vel * (sample.gain ?? 1);
    const a = Math.min(p.attack, r.seconds / 2);
    amp.gain.setValueAtTime(0, t);
    amp.gain.linearRampToValueAtTime(peak, t + a);
    const end = p.oneShot ? t + r.seconds - 0.01 : Math.min(t + Math.max(dur, a), t + r.seconds);
    const rel = p.oneShot ? 0.004 : Math.max(0.004, p.release / 3);
    amp.gain.setTargetAtTime(0, Math.max(end, t + a), rel);
    try { r.src.stop(end + rel * 6 + 0.02); } catch { /* ignore */ }
    r.src.connect(amp).connect(out);
  }

  /** Joue un clip audio de la playlist. offset et length en pas. */
  playClip(clip, time, offsetSteps, lengthSteps) {
    const sample = this.project.samples.find((s) => s.id === clip.sampleId);
    if (!sample) return;
    const t = Math.max(time, this.ctx.currentTime);
    const sp = stepSeconds(this.project.bpm);
    const r = this._sampleSource(sample, t, 1, offsetSteps * sp, lengthSteps * sp);
    if (!r) return;
    const g = this.ctx.createGain();
    const peak = (clip.gain ?? 1) * (sample.gain ?? 1);
    g.gain.setValueAtTime(0, t);
    g.gain.linearRampToValueAtTime(peak, t + 0.004);
    g.gain.setTargetAtTime(0, t + r.seconds - 0.012, 0.004);
    const strip = this.strips.get(clip.mixerTrack) || this.strips.get('master');
    r.src.connect(g).connect(strip.input);
  }

  /** Pré-écoute d'un sample brut (navigateur). */
  preview(sample) {
    this.stopPreview();
    const r = this._sampleSource(sample, this.ctx.currentTime + 0.01, 1);
    if (!r) return;
    const g = this.ctx.createGain();
    g.gain.value = sample.gain ?? 1;
    r.src.connect(g).connect(this.strips.get('master').input);
    this._preview = r.src;
  }

  stopPreview() {
    if (this._preview) { try { this._preview.stop(); } catch { /* ignore */ } this._preview = null; }
  }

  click(time, accent) {
    const o = this.ctx.createOscillator(), g = this.ctx.createGain();
    o.frequency.value = accent ? 1600 : 1000;
    g.gain.setValueAtTime(0.25, time);
    g.gain.exponentialRampToValueAtTime(0.0001, time + 0.04);
    o.connect(g).connect(this.ctx.destination);
    o.start(time); o.stop(time + 0.05);
  }

  /** Niveau crête (0..1) d'une piste de mixage. */
  level(stripId) {
    const s = this.strips.get(stripId);
    if (!s || !s.analyser) return 0;
    const buf = (this._lvl ||= new Float32Array(512));
    s.analyser.getFloatTimeDomainData(buf);
    let peak = 0;
    for (let i = 0; i < buf.length; i++) { const v = Math.abs(buf[i]); if (v > peak) peak = v; }
    return peak;
  }
}
