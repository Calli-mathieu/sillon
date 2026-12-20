// Modèle de projet : valeurs par défaut, presets et utilitaires musicaux.
// Le temps est exprimé en "pas" (doubles-croches) : 4 pas = 1 temps.

export const STEPS_PER_BEAT = 4;

export const NOTE_NAMES = ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'];
const FLATS = { DB: 1, EB: 3, GB: 6, AB: 8, BB: 10, CB: 11, FB: 4 };
const FR_NAMES = { DO: 0, RE: 2, 'RÉ': 2, MI: 4, FA: 5, SOL: 7, LA: 9, SI: 11 };

export const SCALES = {
  major: [0, 2, 4, 5, 7, 9, 11],
  minor: [0, 2, 3, 5, 7, 8, 10],
  dorian: [0, 2, 3, 5, 7, 9, 10],
  phrygian: [0, 1, 3, 5, 7, 8, 10],
  lydian: [0, 2, 4, 6, 7, 9, 11],
  mixolydian: [0, 2, 4, 5, 7, 9, 10],
  harmonicMinor: [0, 2, 3, 5, 7, 8, 11],
  pentMajor: [0, 2, 4, 7, 9],
  pentMinor: [0, 3, 5, 7, 10],
  blues: [0, 3, 5, 6, 7, 10],
};

export const SCALE_LABELS = {
  major: 'Majeur', minor: 'Mineur', dorian: 'Dorien', phrygian: 'Phrygien', lydian: 'Lydien',
  mixolydian: 'Mixolydien', harmonicMinor: 'Mineur harmonique', pentMajor: 'Pentatonique maj.',
  pentMinor: 'Pentatonique min.', blues: 'Blues',
};

/** Accepte un numéro MIDI (60) ou un nom ("C4", "F#3", "Bb2"). 60 = C4. */
export function parsePitch(v) {
  if (typeof v === 'number' && Number.isFinite(v)) return clamp(Math.round(v), 0, 127);
  if (typeof v === 'string') {
    const s = v.trim();
    if (/^-?\d+$/.test(s)) return clamp(parseInt(s, 10), 0, 127);
    const m = /^([A-Ga-g])([#b♯♭]?)(-?\d)$/.exec(s);
    if (m) {
      let pc = NOTE_NAMES.indexOf(m[1].toUpperCase());
      if (m[2] === '#' || m[2] === '♯') pc += 1;
      if (m[2] === 'b' || m[2] === '♭') pc -= 1;
      return clamp(pc + (parseInt(m[3], 10) + 1) * 12, 0, 127);
    }
  }
  throw new Error(`Hauteur de note invalide : ${JSON.stringify(v)} (attendu : numéro MIDI ou nom comme "C4")`);
}

export function pitchName(p) {
  return NOTE_NAMES[((p % 12) + 12) % 12] + (Math.floor(p / 12) - 1);
}

export function parseRoot(v) {
  if (typeof v === 'number') return ((Math.round(v) % 12) + 12) % 12;
  const s = String(v).trim().toUpperCase().replace('♯', '#').replace('♭', 'B');
  if (NOTE_NAMES.includes(s)) return NOTE_NAMES.indexOf(s);
  if (s in FLATS) return FLATS[s];
  if (s in FR_NAMES) return FR_NAMES[s];
  const base = s.replace(/[#B]$/, '');
  if (base in FR_NAMES && s.length > base.length) return (FR_NAMES[base] + (s.endsWith('#') ? 1 : 11)) % 12;
  throw new Error(`Tonalité invalide : ${v}`);
}

export function inScale(pitch, key) {
  if (!key) return true;
  const sc = SCALES[key.scale] || SCALES.minor;
  return sc.includes((((pitch - key.root) % 12) + 12) % 12);
}

export function midiToFreq(p) {
  return 440 * Math.pow(2, (p - 69) / 12);
}

export function clamp(v, lo, hi) {
  return Math.min(hi, Math.max(lo, v));
}

export function stepsPerBar(p) {
  return (p.beatsPerBar || 4) * STEPS_PER_BEAT;
}

export function stepSeconds(bpm) {
  return 60 / bpm / STEPS_PER_BEAT;
}

// ---------- Instruments ----------

export const CHANNEL_TYPES = ['synth', 'bass808', 'drum', 'sampler'];

export const DRUM_KINDS = ['kick', 'snare', 'clap', 'hat', 'openhat', 'tom', 'rim', 'perc', 'crash', 'cowbell'];

export const DRUM_LABELS = {
  kick: 'Kick', snare: 'Snare', clap: 'Clap', hat: 'Hi-hat fermé', openhat: 'Hi-hat ouvert',
  tom: 'Tom', rim: 'Rimshot', perc: 'Percussion', crash: 'Crash', cowbell: 'Cowbell',
};

const SYNTH_BASE = {
  wave1: 'sawtooth', wave2: 'sawtooth', octave2: 0, detune: 8, mix2: 0.5,
  cutoff: 4000, resonance: 1, filterEnv: 0.2,
  attack: 0.005, decay: 0.2, sustain: 0.7, release: 0.15, tune: 0,
};

export const SYNTH_PRESETS = {
  lead: { ...SYNTH_BASE, wave1: 'sawtooth', wave2: 'square', detune: 10, cutoff: 5000, filterEnv: 0.3, sustain: 0.8, release: 0.12 },
  pad: { ...SYNTH_BASE, detune: 14, cutoff: 1800, filterEnv: 0.05, attack: 0.5, decay: 0.8, sustain: 0.85, release: 1.2 },
  pluck: { ...SYNTH_BASE, wave2: 'triangle', cutoff: 1200, resonance: 3, filterEnv: 0.7, attack: 0.002, decay: 0.18, sustain: 0.0, release: 0.2 },
  bass: { ...SYNTH_BASE, wave1: 'sawtooth', wave2: 'square', octave2: -1, detune: 4, cutoff: 700, resonance: 2, filterEnv: 0.4, decay: 0.25, sustain: 0.6, release: 0.08 },
  keys: { ...SYNTH_BASE, wave1: 'triangle', wave2: 'sine', octave2: 1, detune: 3, mix2: 0.3, cutoff: 3500, filterEnv: 0.25, attack: 0.003, decay: 0.6, sustain: 0.35, release: 0.35 },
  bell: { ...SYNTH_BASE, wave1: 'sine', wave2: 'sine', octave2: 2, detune: 12, mix2: 0.35, cutoff: 9000, filterEnv: 0, attack: 0.002, decay: 1.2, sustain: 0.0, release: 1.0 },
  flute: { ...SYNTH_BASE, wave1: 'triangle', wave2: 'sine', detune: 2, mix2: 0.4, cutoff: 2600, filterEnv: 0.05, attack: 0.06, decay: 0.3, sustain: 0.85, release: 0.2 },
  organ: { ...SYNTH_BASE, wave1: 'square', wave2: 'sine', octave2: 1, detune: 0, mix2: 0.5, cutoff: 3000, filterEnv: 0, attack: 0.005, decay: 0.1, sustain: 1, release: 0.06 },
};

export const SYNTH_PRESET_LABELS = {
  lead: 'Lead', pad: 'Nappe (pad)', pluck: 'Pluck', bass: 'Basse synthé', keys: 'Clavier', bell: 'Cloche', flute: 'Flûte', organ: 'Orgue',
};

export const DEFAULT_PARAMS = {
  synth: SYNTH_PRESETS.lead,
  bass808: { tune: 0, decay: 1.4, drive: 0.35, pitchDrop: 12, dropTime: 0.04, glide: 0.06, tone: 900 },
  drum: { kind: 'kick', tune: 0, decay: 1, tone: 0.5 },
  sampler: { sampleId: null, rootNote: 60, tune: 0, attack: 0.002, release: 0.08, oneShot: true },
};

/** Bornes des paramètres numériques (utilisées par l'UI et la validation). */
export const PARAM_RANGES = {
  synth: {
    octave2: [-2, 2, 1], detune: [0, 50, 1], mix2: [0, 1, 0.01], cutoff: [60, 16000, 1, 'log'], resonance: [0.1, 20, 0.1],
    filterEnv: [0, 1, 0.01], attack: [0.001, 2, 0.001, 'log'], decay: [0.01, 3, 0.01, 'log'], sustain: [0, 1, 0.01],
    release: [0.01, 4, 0.01, 'log'], tune: [-24, 24, 1],
  },
  bass808: {
    tune: [-12, 12, 1], decay: [0.1, 4, 0.01, 'log'], drive: [0, 1, 0.01], pitchDrop: [0, 36, 1],
    dropTime: [0.005, 0.3, 0.001, 'log'], glide: [0, 0.4, 0.005], tone: [80, 8000, 1, 'log'],
  },
  drum: { tune: [-24, 24, 1], decay: [0.2, 3, 0.01], tone: [0, 1, 0.01] },
  sampler: { rootNote: [0, 127, 1], tune: [-24, 24, 1], attack: [0.001, 2, 0.001, 'log'], release: [0.005, 4, 0.005, 'log'] },
};

export const PARAM_LABELS = {
  wave1: 'Onde 1', wave2: 'Onde 2', octave2: 'Octave osc. 2', detune: 'Désaccord', mix2: 'Mix osc. 2',
  cutoff: 'Filtre (coupure)', resonance: 'Résonance', filterEnv: 'Enveloppe filtre',
  attack: 'Attaque', decay: 'Déclin', sustain: 'Maintien', release: 'Relâchement', tune: 'Accordage',
  drive: 'Saturation', pitchDrop: 'Chute de hauteur', dropTime: 'Durée de chute', glide: 'Glide', tone: 'Tonalité',
  kind: 'Type', rootNote: 'Note de base', oneShot: 'Lecture complète', sampleId: 'Sample',
};

// ---------- Effets ----------

export const EFFECT_DEFAULTS = {
  eq: { lowCut: 20, low: 0, lowFreq: 120, mid: 0, midFreq: 500, midQ: 1, mid2: 0, mid2Freq: 3000, mid2Q: 1, high: 0, highFreq: 8000, highCut: 20000 },
  filter: { type: 'lowpass', freq: 2000, q: 1 },
  reverb: { size: 2, mix: 0.25 },
  delay: { time: 0.75, feedback: 0.35, mix: 0.25 },
  distortion: { drive: 0.4, mix: 1 },
  compressor: { threshold: -18, ratio: 4, attack: 0.01, release: 0.2, makeup: 0 },
  sidechain: { source: null, amount: 9, release: 0.18 },
  stereo: { width: 1.3 },
  limiter: { gain: 0, ceiling: -1 },
};

export const EFFECT_LABELS = {
  eq: 'Égaliseur', filter: 'Filtre', reverb: 'Réverbe', delay: 'Delay', distortion: 'Distorsion', compressor: 'Compresseur',
  sidechain: 'Sidechain', stereo: 'Largeur stéréo', limiter: 'Limiteur',
};

export const EFFECT_RANGES = {
  eq: {
    lowCut: [20, 1000, 1, 'log'], low: [-18, 18, 0.5], lowFreq: [40, 500, 1, 'log'], mid: [-18, 18, 0.5], midFreq: [100, 8000, 1, 'log'], midQ: [0.3, 8, 0.1],
    mid2: [-18, 18, 0.5], mid2Freq: [100, 12000, 1, 'log'], mid2Q: [0.3, 8, 0.1], high: [-18, 18, 0.5], highFreq: [1500, 16000, 1, 'log'], highCut: [1000, 20000, 1, 'log'],
  },
  filter: { freq: [40, 18000, 1, 'log'], q: [0.1, 20, 0.1] },
  reverb: { size: [0.2, 8, 0.1], mix: [0, 1, 0.01] },
  delay: { time: [0.125, 4, 0.125], feedback: [0, 0.9, 0.01], mix: [0, 1, 0.01] },
  distortion: { drive: [0, 1, 0.01], mix: [0, 1, 0.01] },
  compressor: { threshold: [-60, 0, 1], ratio: [1, 20, 0.5], attack: [0.001, 0.3, 0.001, 'log'], release: [0.02, 1, 0.01, 'log'], makeup: [0, 18, 0.5] },
  sidechain: { amount: [0, 30, 0.5], release: [0.03, 1, 0.01, 'log'] },
  stereo: { width: [0, 2, 0.01] },
  limiter: { gain: [-12, 24, 0.1], ceiling: [-6, 0, 0.1] },
};

export const EFFECT_PARAM_LABELS = {
  low: 'Graves (dB)', mid: 'Médiums 1 (dB)', high: 'Aigus (dB)', midFreq: 'Fréq. médiums 1', type: 'Type', freq: 'Fréquence', q: 'Résonance',
  lowCut: 'Coupe-bas (Hz)', highCut: 'Coupe-haut (Hz)', lowFreq: 'Fréq. graves', highFreq: 'Fréq. aigus', midQ: 'Largeur médiums 1',
  mid2: 'Médiums 2 (dB)', mid2Freq: 'Fréq. médiums 2', mid2Q: 'Largeur médiums 2',
  size: 'Taille (s)', mix: 'Dosage', time: 'Temps (en temps)', feedback: 'Répétitions', drive: 'Intensité',
  threshold: 'Seuil (dB)', ratio: 'Ratio', attack: 'Attaque', release: 'Relâchement', makeup: 'Gain (dB)',
  source: 'Déclencheur', amount: 'Atténuation (dB)', width: 'Largeur (1 = neutre)', gain: 'Gain d\'entrée (dB)', ceiling: 'Plafond (dB)',
};

export const COLORS = ['#ff8a4c', '#4cc2ff', '#9b7bff', '#5fd38d', '#ffd24c', '#ff6b8b', '#4ce0d2', '#c4d14a'];

// ---------- Projet ----------

export function createProject() {
  const p = {
    version: 1,
    name: 'Nouveau morceau',
    bpm: 120,
    beatsPerBar: 4,
    key: { root: 0, scale: 'minor' },
    mode: 'pattern',
    loop: { enabled: false, start: 0, end: 64 },
    nextId: 1,
    channels: [],
    patterns: [],
    currentPatternId: null,
    playlist: { tracks: [], clips: [] },
    mixer: { tracks: [{ id: 'master', name: 'Master', volume: 1, pan: 0, mute: false, solo: false, effects: [] }] },
    samples: [],
  };
  for (let i = 0; i < 8; i++) p.playlist.tracks.push({ name: `Piste ${i + 1}` });
  return p;
}

export function newId(p, prefix) {
  return `${prefix}${p.nextId++}`;
}

/** Longueur du morceau en pas (fin du dernier clip, arrondie à la mesure). */
export function songLength(p) {
  const spb = stepsPerBar(p);
  let end = 0;
  for (const c of p.playlist.clips) end = Math.max(end, c.start + c.length);
  return Math.max(spb, Math.ceil(end / spb) * spb);
}
