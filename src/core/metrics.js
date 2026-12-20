// Mesures audio pures (sans Web Audio) : niveau perçu, crêtes, spectre, stéréo.

const db = (x) => (x > 1e-12 ? 10 * Math.log10(x) : -120);
const round1 = (x) => Math.round(x * 10) / 10;

export const BANDS = [
  ['sub', 20, 60], ['bass', 60, 250], ['lowMid', 250, 500], ['mid', 500, 2000], ['highMid', 2000, 6000], ['high', 6000, 16000],
];

function biquad(x, b0, b1, b2, a1, a2) {
  const y = new Float32Array(x.length);
  let x1 = 0, x2 = 0, y1 = 0, y2 = 0;
  for (let i = 0; i < x.length; i++) {
    const v = b0 * x[i] + b1 * x1 + b2 * x2 - a1 * y1 - a2 * y2;
    x2 = x1; x1 = x[i]; y2 = y1; y1 = v; y[i] = v;
  }
  return y;
}

/** Pondération K de la norme ITU-R BS.1770 (étagère aiguë puis passe-haut). */
function kWeight(x, fs) {
  let K = Math.tan(Math.PI * 1681.974450955533 / fs);
  const Q1 = 0.7071752369554196, Vh = Math.pow(10, 3.999843853973347 / 20), Vb = Math.pow(Vh, 0.4996667741545416);
  let a0 = 1 + K / Q1 + K * K;
  const s1 = biquad(x, (Vh + Vb * K / Q1 + K * K) / a0, 2 * (K * K - Vh) / a0, (Vh - Vb * K / Q1 + K * K) / a0, 2 * (K * K - 1) / a0, (1 - K / Q1 + K * K) / a0);
  K = Math.tan(Math.PI * 38.13547087602444 / fs);
  const Q2 = 0.5003270373238773;
  a0 = 1 + K / Q2 + K * K;
  return biquad(s1, 1, -2, 1, 2 * (K * K - 1) / a0, (1 - K / Q2 + K * K) / a0);
}

/** Niveau perçu intégré (LUFS) d'un signal mono ou stéréo, avec les deux portes de la norme. */
export function lufs(channels, fs) {
  const w = channels.map((c) => kWeight(c, fs));
  const block = Math.round(0.4 * fs), hop = Math.round(0.1 * fs), n = w[0].length;
  const powers = [];
  for (let start = 0; start + block <= n; start += hop) {
    let sum = 0;
    for (const c of w) { let acc = 0; for (let i = start; i < start + block; i++) acc += c[i] * c[i]; sum += acc / block; }
    powers.push(sum);
  }
  if (!powers.length) return -120;
  const L = (p) => -0.691 + db(p);
  const mean = (arr) => arr.reduce((a, b) => a + b, 0) / arr.length;
  const abs = powers.filter((p) => L(p) > -70);
  if (!abs.length) return -120;
  const rel = L(mean(abs)) - 10;
  const gated = abs.filter((p) => L(p) > rel);
  return L(mean(gated.length ? gated : abs));
}

function fft(re, im) {
  const n = re.length;
  for (let i = 1, j = 0; i < n; i++) {
    let bit = n >> 1;
    for (; j & bit; bit >>= 1) j ^= bit;
    j ^= bit;
    if (i < j) { const t = re[i]; re[i] = re[j]; re[j] = t; const u = im[i]; im[i] = im[j]; im[j] = u; }
  }
  for (let len = 2; len <= n; len <<= 1) {
    const ang = -2 * Math.PI / len, wr = Math.cos(ang), wi = Math.sin(ang);
    for (let i = 0; i < n; i += len) {
      let cr = 1, ci = 0;
      for (let k = 0; k < len / 2; k++) {
        const a = i + k, b = a + len / 2;
        const tr = re[b] * cr - im[b] * ci, ti = re[b] * ci + im[b] * cr;
        re[b] = re[a] - tr; im[b] = im[a] - ti; re[a] += tr; im[a] += ti;
        const nr = cr * wr - ci * wi; ci = cr * wi + ci * wr; cr = nr;
      }
    }
  }
}

/** Énergie moyenne par bande de fréquences, en dB (même échelle pour tous les signaux). */
export function bandLevels(x, fs, maxFrames = 120) {
  const N = 8192;
  const out = Object.fromEntries(BANDS.map(([name]) => [name, 0]));
  if (!x.length) return Object.fromEntries(BANDS.map(([name]) => [name, -120]));
  const frames = Math.max(1, Math.min(maxFrames, Math.floor(x.length / N)));
  const stride = frames > 1 ? Math.floor((x.length - N) / (frames - 1)) : 0;
  const re = new Float32Array(N), im = new Float32Array(N), win = new Float32Array(N);
  for (let i = 0; i < N; i++) win[i] = 0.5 - 0.5 * Math.cos(2 * Math.PI * i / (N - 1));
  for (let f = 0; f < frames; f++) {
    const off = f * stride;
    for (let i = 0; i < N; i++) { re[i] = (off + i < x.length ? x[off + i] : 0) * win[i]; im[i] = 0; }
    fft(re, im);
    for (const [name, lo, hi] of BANDS) {
      const a = Math.max(1, Math.floor(lo * N / fs)), b = Math.min(N / 2 - 1, Math.ceil(hi * N / fs));
      let p = 0;
      for (let k = a; k <= b; k++) p += re[k] * re[k] + im[k] * im[k];
      out[name] += p;
    }
  }
  // Normalisation : même échelle que rmsDb (une sinusoïde pleine échelle donne environ -3 dB dans sa bande).
  const norm = frames * (N * N) * 0.375 / 2;
  for (const [name] of BANDS) out[name] = round1(db(out[name] / norm));
  return out;
}

/** Mesures de base d'un signal (mono : [x], stéréo : [l, r]). */
export function measure(channels, fs) {
  let peak = 0, sq = 0, clipped = 0;
  const n = channels[0].length;
  for (const c of channels) for (let i = 0; i < n; i++) { const v = Math.abs(c[i]); if (v > peak) peak = v; if (v >= 0.999) clipped++; sq += c[i] * c[i]; }
  const rms = sq / (n * channels.length);
  const mono = channels.length === 1 ? channels[0] : Float32Array.from(channels[0], (v, i) => (v + channels[1][i]) / 2);
  const res = { lufs: round1(lufs(channels, fs)), peakDb: round1(db(peak * peak)), rmsDb: round1(db(rms)), bands: bandLevels(mono, fs) };
  res.crestDb = round1(res.peakDb - res.rmsDb);
  if (channels.length === 2) {
    let lr = 0, ll = 0, rr = 0, mid = 0, side = 0;
    const [l, r] = channels;
    for (let i = 0; i < n; i++) { lr += l[i] * r[i]; ll += l[i] * l[i]; rr += r[i] * r[i]; const m = (l[i] + r[i]) / 2, s = (l[i] - r[i]) / 2; mid += m * m; side += s * s; }
    res.stereoCorrelation = ll && rr ? Math.round((lr / Math.sqrt(ll * rr)) * 100) / 100 : 1;
    res.sideToMidDb = round1(db(side) - db(mid));
    res.clippedSamples = clipped;
  }
  return res;
}

/** Paires de sons qui occupent fortement la même bande (risque de masquage). */
export function conflicts(items, limit = 6) {
  const out = [];
  for (let i = 0; i < items.length; i++) {
    for (let j = i + 1; j < items.length; j++) {
      for (const [band] of BANDS) {
        const a = items[i].bands[band], b = items[j].bands[band];
        if (a < -38 || b < -38 || Math.abs(a - b) > 12) continue;
        // Ne compte que si la bande est importante pour chacun des deux sons.
        const top = (it) => Math.max(...Object.values(it.bands));
        if (a < top(items[i]) - 9 || b < top(items[j]) - 9) continue;
        out.push({ a: items[i].name, b: items[j].name, band, levelsDb: [a, b], score: Math.min(a, b) });
      }
    }
  }
  return out.sort((x, y) => y.score - x.score).slice(0, limit).map(({ score, ...rest }) => rest);
}
