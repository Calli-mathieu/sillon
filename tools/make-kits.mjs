// Fabrique les kits de batterie livrés avec Sillon : chaque son est calculé ici puis écrit en WAV.
// Usage : node tools/make-kits.mjs
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const SR = 44100;
const OUT = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'assets', 'kits');

// ---------- Outils ----------
let seed = 1;
const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296 * 2 - 1; };
const buf = (sec) => new Float32Array(Math.round(sec * SR));
const gen = (sec, fn) => { const b = buf(sec); for (let i = 0; i < b.length; i++) b[i] = fn(i / SR, i); return b; };
const noise = (sec) => gen(sec, () => rnd());
const exp = (t, tau) => Math.exp(-t / tau);
const mix = (...parts) => {
  const n = Math.max(...parts.map(([b]) => b.length)), o = new Float32Array(n);
  for (const [b, g = 1, at = 0] of parts) { const off = Math.round(at * SR); for (let i = 0; i < b.length && i + off < n; i++) o[i + off] += b[i] * g; }
  return o;
};
const shape = (b, fn) => { for (let i = 0; i < b.length; i++) b[i] *= fn(i / SR); return b; };
const drive = (b, k) => { const n = Math.tanh(k); for (let i = 0; i < b.length; i++) b[i] = Math.tanh(b[i] * k) / n; return b; };
function biquad(b, type, f, q = 0.707, gainDb = 0) {
  const w = 2 * Math.PI * f / SR, c = Math.cos(w), s = Math.sin(w), al = s / (2 * q), A = Math.pow(10, gainDb / 40);
  let b0, b1, b2, a0, a1, a2;
  if (type === 'lp') { b0 = (1 - c) / 2; b1 = 1 - c; b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'hp') { b0 = (1 + c) / 2; b1 = -(1 + c); b2 = b0; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else if (type === 'bp') { b0 = al; b1 = 0; b2 = -al; a0 = 1 + al; a1 = -2 * c; a2 = 1 - al; }
  else { b0 = 1 + al * A; b1 = -2 * c; b2 = 1 - al * A; a0 = 1 + al / A; a1 = -2 * c; a2 = 1 - al / A; } // peak
  const o = new Float32Array(b.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < b.length; i++) {
    const y = (b0 * b[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2) / a0;
    x2 = x1; x1 = b[i]; y2 = y1; y1 = y; o[i] = y;
  }
  return o;
}
/** Sinus dont la hauteur glisse de f0 vers f1. */
function sweep(sec, f0, f1, pitchTau, wave = Math.sin) {
  let ph = 0;
  return gen(sec, (t) => { ph += 2 * Math.PI * (f1 + (f0 - f1) * exp(t, pitchTau)) / SR; return wave(ph); });
}
const fadeOut = (b, sec = 0.01) => { const n = Math.min(b.length, Math.round(sec * SR)); for (let i = 0; i < n; i++) b[b.length - 1 - i] *= i / n; return b; };
const finish = (b, peak) => { let m = 0; for (const v of b) m = Math.max(m, Math.abs(v)); const g = m ? peak / m : 1; for (let i = 0; i < b.length; i++) b[i] *= g; return fadeOut(b); };
const bitcrush = (b, bits, hold) => { const q = Math.pow(2, bits - 1); let last = 0; for (let i = 0; i < b.length; i++) { if (i % hold === 0) last = Math.round(b[i] * q) / q; b[i] = last; } return b; };

// ---------- Briques de sons ----------
function kick({ len = 0.5, f0 = 160, f1 = 48, pitchTau = 0.035, ampTau = 0.18, click = 0.3, drv = 1.5, clickHz = 3500 }) {
  const body = shape(sweep(len, f0, f1, pitchTau), (t) => exp(t, ampTau) * Math.min(1, t / 0.001));
  const tick = shape(biquad(noise(0.02), 'hp', clickHz), (t) => exp(t, 0.003));
  return drive(mix([body, 1], [tick, click]), drv);
}
function metal(sec, k, tau, hpHz, bpHz) {
  const fr = [205.3, 304.4, 369.6, 522.7, 540, 800].map((f) => f * k);
  const ph = fr.map(() => 0);
  const raw = gen(sec, () => { let v = 0; for (let j = 0; j < fr.length; j++) { ph[j] += fr[j] / SR; v += (ph[j] % 1) < 0.5 ? 1 : -1; } return v / 6 + rnd() * 0.35; });
  return shape(biquad(biquad(raw, 'bp', bpHz, 0.8), 'hp', hpHz), (t) => exp(t, tau) * Math.min(1, t / 0.0006));
}
function clap({ hz = 1300, q = 1.3, tail = 0.09, spread = 0.011, len = 0.4 }) {
  const n = biquad(biquad(noise(len), 'bp', hz, q), 'hp', 500);
  return shape(n, (t) => {
    let e = 0;
    for (let k = 0; k < 3; k++) { const d = t - k * spread; if (d >= 0) e = Math.max(e, exp(d, 0.004)); }
    const d = t - 3 * spread;
    return d >= 0 ? Math.max(e, exp(d, tail)) : e;
  });
}
function snare({ tone = 190, toneTau = 0.07, noiseTau = 0.13, hp = 1800, len = 0.4, snap = 0.9, bright = 0 }) {
  const body = shape(mix([sweep(len, tone * 1.7, tone, 0.012), 0.7], [sweep(len, tone * 2.6, tone * 1.55, 0.01), 0.35]), (t) => exp(t, toneTau));
  let nz = biquad(noise(len), 'hp', hp);
  if (bright) nz = biquad(nz, 'peak', 7000, 1, bright);
  return drive(mix([body, 0.8], [shape(nz, (t) => exp(t, noiseTau)), snap]), 1.6);
}
const rim = (f = 430) => drive(mix(
  [shape(gen(0.12, (t) => Math.sin(2 * Math.PI * f * t) + 0.6 * Math.sin(2 * Math.PI * f * 2.31 * t)), (t) => exp(t, 0.012)), 1],
  [shape(biquad(noise(0.02), 'hp', 2500), (t) => exp(t, 0.002)), 0.8]), 2);
const tom = (f, len = 0.5, tau = 0.16) => drive(shape(sweep(len, f * 1.9, f, 0.03), (t) => exp(t, tau) * Math.min(1, t / 0.001)), 1.3);
const shaker = (len = 0.16, hp = 6000) => shape(biquad(noise(len), 'hp', hp), (t) => Math.min(1, t / 0.025) * exp(Math.max(0, t - 0.025), 0.035));
const sat = (x) => Math.tanh(x);

// ---------- Kits ----------
const KITS = [
  {
    id: 'velours', name: 'Velours', style: 'House', description: 'Rond et chaud : kick moelleux, clap large, charleys soyeux, percussions organiques et un accord à plaquer.',
    sounds: [
      ['Kick', 0.92, () => kick({ len: 0.5, f0: 150, f1: 50, pitchTau: 0.04, ampTau: 0.2, click: 0.22, drv: 1.3 })],
      ['Clap', 0.75, () => mix([clap({ hz: 1150, tail: 0.11, len: 0.5 }), 1], [clap({ hz: 2300, tail: 0.07, spread: 0.013, len: 0.5 }), 0.5])],
      ['Hat fermé', 0.42, () => metal(0.09, 1, 0.02, 7000, 9500)],
      ['Hat ouvert', 0.42, () => metal(0.5, 1, 0.16, 6500, 9000)],
      ['Shaker', 0.4, () => shaker(0.17, 5500)],
      ['Rim', 0.6, () => rim(520)],
      ['Conga', 0.6, () => mix([tom(235, 0.35, 0.09), 1], [shape(biquad(noise(0.03), 'bp', 1800, 2), (t) => exp(t, 0.006)), 0.35])],
      ['Accord', 0.55, () => {
        // Accord mineur 7 en do, dents de scie désaccordées, filtre qui se referme.
        const notes = [261.63, 311.13, 392, 466.16];
        const raw = gen(0.9, (t) => { let v = 0; for (const f of notes) for (const d of [0.996, 1.004]) v += ((t * f * d) % 1) * 2 - 1; return v / 8; });
        const a = biquad(raw, 'lp', 2600, 1.2), b = biquad(raw, 'lp', 700, 1);
        return shape(Float32Array.from(a, (v, i) => { const m = exp(i / SR, 0.12); return v * m + b[i] * (1 - m); }), (t) => exp(t, 0.28) * Math.min(1, t / 0.003));
      }, { melodic: true, rootNote: 60 }],
    ],
  },
  {
    id: 'beton', name: 'Béton', style: 'Techno', description: 'Dur et industriel : kick saturé, grondement de sub, charleys métalliques, ride froide et un zap.',
    sounds: [
      ['Kick', 0.94, () => drive(biquad(kick({ len: 0.6, f0: 220, f1: 46, pitchTau: 0.03, ampTau: 0.24, click: 0.45, drv: 3.2, clickHz: 2500 }), 'peak', 90, 1, 3), 1.4)],
      ['Rumble', 0.7, () => {
        // Grondement à placer entre les kicks : bruit grave et sub, attaque lente.
        const sub = gen(0.45, (t) => Math.sin(2 * Math.PI * 46 * t));
        const nz = biquad(biquad(noise(0.45), 'lp', 110, 1.5), 'lp', 140);
        return drive(shape(mix([sub, 0.6], [nz, 5]), (t) => Math.min(1, t / 0.12) * exp(Math.max(0, t - 0.2), 0.09)), 2);
      }],
      ['Clap', 0.72, () => drive(clap({ hz: 1500, q: 2, tail: 0.06, spread: 0.008, len: 0.3 }), 2.2)],
      ['Hat fermé', 0.4, () => metal(0.07, 1.32, 0.014, 8500, 11000)],
      ['Hat ouvert', 0.42, () => drive(metal(0.4, 1.32, 0.11, 7500, 10000), 1.8)],
      ['Ride', 0.36, () => mix([metal(1.1, 0.83, 0.4, 5000, 7000), 1], [shape(gen(1.1, (t) => Math.sin(2 * Math.PI * 5270 * t)), (t) => exp(t, 0.25)), 0.12])],
      ['Tom', 0.7, () => drive(tom(92, 0.55, 0.17), 2.4)],
      ['Zap', 0.5, () => shape(sweep(0.18, 5200, 140, 0.022), (t) => exp(t, 0.05))],
    ],
  },
  {
    id: 'minuit', name: 'Minuit', style: 'Trap', description: 'Sombre et tranchant : kick court, 808 longue et saturée, snare qui claque, charleys nets, cloche et crash.',
    sounds: [
      ['Kick', 0.92, () => kick({ len: 0.32, f0: 190, f1: 52, pitchTau: 0.022, ampTau: 0.1, click: 0.55, drv: 2.2, clickHz: 4000 })],
      ['808', 0.88, () => {
        // Accordée en do (65,4 Hz) : petite chute de hauteur à l'attaque, saturation pour l'entendre sur de petites enceintes.
        const s = sweep(2.4, 130, 65.41, 0.018);
        return shape(Float32Array.from(s, (v) => sat(v * 2.6) * 0.8 + v * 0.3), (t) => Math.min(1, t / 0.002) * exp(t, 0.85));
      }, { melodic: true, rootNote: 36, oneShot: false, release: 0.12 }],
      ['Snare', 0.82, () => snare({ tone: 205, toneTau: 0.05, noiseTau: 0.11, hp: 2200, snap: 1.1, bright: 5, len: 0.35 })],
      ['Clap', 0.74, () => mix([clap({ hz: 1400, tail: 0.08, len: 0.4 }), 1], [shape(biquad(noise(0.4), 'hp', 5000), (t) => exp(t, 0.05)), 0.25])],
      ['Hat fermé', 0.4, () => metal(0.055, 1.18, 0.011, 9000, 11500)],
      ['Hat ouvert', 0.4, () => metal(0.45, 1.18, 0.13, 8000, 10500)],
      ['Rim', 0.58, () => rim(640)],
      ['Cloche', 0.5, () => shape(gen(0.7, (t) => Math.sin(2 * Math.PI * 1046.5 * t + 2.2 * exp(t, 0.09) * Math.sin(2 * Math.PI * 1046.5 * 3.51 * t))), (t) => exp(t, 0.17)), { melodic: true, rootNote: 84 }],
      ['Crash', 0.45, () => mix([metal(2.2, 0.9, 0.55, 4500, 8000), 1], [shape(biquad(noise(2.2), 'hp', 6000), (t) => exp(t, 0.5)), 0.5])],
    ],
  },
  {
    id: 'poussiere', name: 'Poussière', style: 'Rap boom-bap', description: 'Grain de vieille machine : kick sourd, snare épaisse, charleys feutrés et une basse ronde.',
    sounds: [
      ['Kick', 0.9, () => bitcrush(biquad(kick({ len: 0.4, f0: 120, f1: 55, pitchTau: 0.05, ampTau: 0.15, click: 0.2, drv: 2 }), 'lp', 3200), 11, 2)],
      ['Snare', 0.8, () => bitcrush(biquad(snare({ tone: 170, toneTau: 0.09, noiseTau: 0.15, hp: 900, snap: 0.8, len: 0.42 }), 'lp', 6500), 10, 2)],
      ['Hat fermé', 0.38, () => bitcrush(biquad(metal(0.08, 0.92, 0.02, 5500, 7500), 'lp', 9000), 9, 2)],
      ['Hat ouvert', 0.38, () => bitcrush(biquad(metal(0.38, 0.92, 0.12, 5000, 7000), 'lp', 9000), 9, 2)],
      ['Rim', 0.55, () => bitcrush(rim(380), 10, 2)],
      ['Shaker', 0.36, () => bitcrush(shaker(0.15, 4000), 9, 2)],
      ['Basse', 0.8, () => shape(biquad(gen(1.6, (t) => sat(1.8 * Math.sin(2 * Math.PI * 65.41 * t)) + 0.25 * Math.sin(2 * Math.PI * 130.81 * t)), 'lp', 900), (t) => Math.min(1, t / 0.004) * exp(t, 0.6)), { melodic: true, rootNote: 36, oneShot: false, release: 0.1 }],
    ],
  },
];

function wav(b) {
  const out = Buffer.alloc(44 + b.length * 2);
  out.write('RIFF', 0); out.writeUInt32LE(36 + b.length * 2, 4); out.write('WAVEfmt ', 8); out.writeUInt32LE(16, 16);
  out.writeUInt16LE(1, 20); out.writeUInt16LE(1, 22); out.writeUInt32LE(SR, 24); out.writeUInt32LE(SR * 2, 28); out.writeUInt16LE(2, 32); out.writeUInt16LE(16, 34);
  out.write('data', 36); out.writeUInt32LE(b.length * 2, 40);
  for (let i = 0; i < b.length; i++) out.writeInt16LE(Math.round(Math.max(-1, Math.min(1, b[i])) * 32767), 44 + i * 2);
  return out;
}

fs.rmSync(OUT, { recursive: true, force: true });
const index = [];
for (const kit of KITS) {
  fs.mkdirSync(path.join(OUT, kit.id), { recursive: true });
  const sounds = kit.sounds.map(([name, peak, make, opts = {}], i) => {
    seed = 1000 * (index.length + 1) + i;
    const data = finish(make(), peak);
    if (data.some((v) => !Number.isFinite(v))) throw new Error(`${kit.name} / ${name} : signal invalide`);
    const file = `${String(i + 1).padStart(2, '0')} ${name}.wav`;
    fs.writeFileSync(path.join(OUT, kit.id, file), wav(data));
    return { name, file, seconds: Math.round(data.length / SR * 100) / 100, ...opts };
  });
  index.push({ id: kit.id, name: kit.name, style: kit.style, description: kit.description, sounds });
}
fs.writeFileSync(path.join(OUT, 'kits.json'), JSON.stringify(index, null, 2));
console.log(index.map((k) => `${k.name} (${k.style}) : ${k.sounds.length} sons`).join('\n'));
