// Commandes : la seule façon de modifier un projet.
// L'interface manuelle et l'assistant passent tous deux par applyCommand().

import {
  CHANNEL_TYPES, DEFAULT_PARAMS, SYNTH_PRESETS, DRUM_KINDS, DRUM_LABELS, SYNTH_PRESET_LABELS,
  EFFECT_DEFAULTS, COLORS, SCALES, PARAM_RANGES, EFFECT_RANGES,
  createProject, newId, parsePitch, parseRoot, clamp, stepsPerBar, stepSeconds,
} from './model.js';

const norm = (s) => String(s).toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[\s_\-.]+/g, ' ').trim();

/** Retrouve un élément par identifiant, nom exact, puis nom approché (unique). */
export function resolve(list, ref, kind) {
  if (ref === undefined || ref === null || ref === '') throw new Error(`Référence manquante (${kind})`);
  if (typeof ref === 'number' && list[ref]) return list[ref];
  const r = String(ref);
  let found = list.find((x) => x.id === r);
  if (found) return found;
  const n = norm(r);
  const exact = list.filter((x) => norm(x.name) === n);
  if (exact.length >= 1) return exact[0];
  const partial = list.filter((x) => norm(x.name).includes(n) || n.includes(norm(x.name)));
  if (partial.length === 1) return partial[0];
  const names = list.map((x) => `"${x.name}" (${x.id})`).join(', ') || 'aucun';
  if (partial.length > 1) throw new Error(`${kind} ambigu : "${r}" correspond à ${partial.map((x) => `"${x.name}"`).join(', ')}`);
  throw new Error(`${kind} introuvable : "${r}". Disponibles : ${names}`);
}

const ch = (p, ref) => resolve(p.channels, ref, 'Canal');
const pat = (p, ref) => (ref === undefined || ref === null ? currentPattern(p) : resolve(p.patterns, ref, 'Pattern'));
const smp = (p, ref) => resolve(p.samples, ref, 'Sample');
function mtrack(p, ref) {
  if (ref === undefined || ref === null) return p.mixer.tracks[0];
  if (typeof ref === 'number') {
    if (!p.mixer.tracks[ref]) throw new Error(`Piste de mixage ${ref} inexistante (0 à ${p.mixer.tracks.length - 1})`);
    return p.mixer.tracks[ref];
  }
  return resolve(p.mixer.tracks, ref, 'Piste de mixage');
}

function currentPattern(p) {
  const cur = p.patterns.find((x) => x.id === p.currentPatternId) || p.patterns[0];
  if (!cur) throw new Error('Aucun pattern : créez-en un avec add_pattern');
  return cur;
}

function num(v, name, lo, hi, dflt) {
  if (v === undefined || v === null) {
    if (dflt === undefined) throw new Error(`Paramètre manquant : ${name}`);
    return dflt;
  }
  const n = Number(v);
  if (!Number.isFinite(n)) throw new Error(`Paramètre ${name} invalide : ${JSON.stringify(v)}`);
  return clamp(n, lo, hi);
}

function mergeParams(target, incoming, ranges, label) {
  for (const [k, v] of Object.entries(incoming || {})) {
    if (!(k in target)) throw new Error(`Paramètre inconnu "${k}" pour ${label}. Paramètres : ${Object.keys(target).join(', ')}`);
    if (ranges && ranges[k]) target[k] = num(v, k, ranges[k][0], ranges[k][1]);
    else target[k] = v;
  }
}

/** Le déclencheur d'un sidechain est donné par nom ou id de canal : on le stocke par id. */
function fxParams(p, params) {
  if (!params || params.source === undefined || params.source === null) return params;
  return { ...params, source: ch(p, params.source).id };
}

/** Note jouée par défaut dans le séquenceur pas-à-pas : la note d'origine du sample, do grave pour la 808. */
export const basePitch = (c) => (c.type === 'sampler' ? c.params.rootNote : c.type === 'bass808' ? 36 : 60);

function makeNote(p, n) {
  return {
    id: newId(p, 'n'),
    pitch: parsePitch(n.pitch ?? 60),
    start: Math.round(num(n.start, 'start', 0, 100000) * 1000) / 1000,
    dur: Math.round(num(n.dur ?? n.duration, 'dur', 0.05, 100000, 1) * 1000) / 1000,
    vel: num(n.vel ?? n.velocity, 'vel', 0.01, 1, 0.8),
  };
}

function ensureTracks(p, index) {
  while (p.playlist.tracks.length <= index) p.playlist.tracks.push({ name: `Piste ${p.playlist.tracks.length + 1}` });
}

function ptrackIndex(p, ref) {
  if (typeof ref === 'number') return clamp(Math.round(ref), 0, 63);
  const n = norm(ref);
  const i = p.playlist.tracks.findIndex((t) => norm(t.name) === n);
  if (i >= 0) return i;
  if (/^\d+$/.test(String(ref))) return clamp(parseInt(ref, 10), 0, 63);
  throw new Error(`Piste de playlist introuvable : "${ref}"`);
}

function freeTrack(p, start, length) {
  for (let t = 0; t < 64; t++) {
    const busy = p.playlist.clips.some((c) => c.track === t && c.start < start + length && c.start + c.length > start);
    if (!busy) return t;
  }
  return 0;
}

function sampleSteps(p, s) {
  const dur = (s.duration || 1) * ((s.trimEnd ?? 1) - (s.trimStart ?? 0));
  return Math.max(1, Math.ceil(dur / stepSeconds(p.bpm)));
}

function parseSteps(steps) {
  if (typeof steps === 'string') {
    const out = [];
    [...steps.replace(/[\s|]/g, '')].forEach((c, i) => { if (c !== '-' && c !== '.' && c !== '0' && c !== '_') out.push(i); });
    return out;
  }
  if (Array.isArray(steps)) return steps.map((s) => (typeof s === 'object' ? s : Number(s)));
  throw new Error('steps doit être un tableau de positions ou une chaîne comme "x---x---x---x---"');
}

const handlers = {
  // ----- Projet -----
  set_bpm(p, a) { p.bpm = num(a.bpm, 'bpm', 40, 300); return { bpm: p.bpm }; },
  set_key(p, a) {
    if (a.root !== undefined) p.key.root = parseRoot(a.root);
    if (a.scale !== undefined) {
      if (!SCALES[a.scale]) throw new Error(`Gamme inconnue : ${a.scale}. Gammes : ${Object.keys(SCALES).join(', ')}`);
      p.key.scale = a.scale;
    }
  },
  set_time_signature(p, a) { p.beatsPerBar = Math.round(num(a.beats, 'beats', 2, 12)); },
  rename_project(p, a) { p.name = String(a.name || 'Sans titre').slice(0, 80); },
  set_mode(p, a) {
    if (!['pattern', 'song'].includes(a.mode)) throw new Error('mode doit être "pattern" ou "song"');
    p.mode = a.mode;
  },
  set_loop(p, a) {
    if (a.enabled !== undefined) p.loop.enabled = !!a.enabled;
    if (a.start !== undefined) p.loop.start = num(a.start, 'start', 0, 100000);
    if (a.end !== undefined) p.loop.end = num(a.end, 'end', 1, 100000);
    if (p.loop.end <= p.loop.start) p.loop.end = p.loop.start + stepsPerBar(p);
  },

  // ----- Canaux -----
  add_channel(p, a) {
    const type = a.type || (a.sample ? 'sampler' : 'synth');
    if (!CHANNEL_TYPES.includes(type)) throw new Error(`Type de canal inconnu : ${type}. Types : ${CHANNEL_TYPES.join(', ')}`);
    const params = structuredClone(DEFAULT_PARAMS[type]);
    let name = a.name;
    if (type === 'synth' && a.preset) {
      if (!SYNTH_PRESETS[a.preset]) throw new Error(`Preset inconnu : ${a.preset}. Presets : ${Object.keys(SYNTH_PRESETS).join(', ')}`);
      Object.assign(params, SYNTH_PRESETS[a.preset]);
      name = name || SYNTH_PRESET_LABELS[a.preset];
    }
    if (type === 'drum') {
      const kind = a.kind || a.preset || (a.params && a.params.kind) || 'kick';
      if (!DRUM_KINDS.includes(kind)) throw new Error(`Type de percussion inconnu : ${kind}. Types : ${DRUM_KINDS.join(', ')}`);
      params.kind = kind;
      name = name || DRUM_LABELS[kind];
    }
    if (type === 'sampler') {
      const s = smp(p, a.sample ?? (a.params && a.params.sampleId));
      params.sampleId = s.id;
      name = name || s.name;
    }
    if (type === 'bass808') name = name || '808';
    const { sampleId: _s, kind: _k, ...rest } = a.params || {};
    mergeParams(params, rest, PARAM_RANGES[type], `canal ${type}`);
    const c = {
      id: newId(p, 'ch'), name: String(name || 'Synthé'), type, params,
      volume: num(a.volume, 'volume', 0, 1.5, 0.8), pan: num(a.pan, 'pan', -1, 1, 0),
      mute: false, solo: false, mixerTrack: 'master', color: COLORS[p.channels.length % COLORS.length],
    };
    if (a.mixerTrack !== undefined) c.mixerTrack = mtrack(p, a.mixerTrack).id;
    p.channels.push(c);
    return { id: c.id, name: c.name };
  },
  update_channel(p, a) {
    const c = ch(p, a.channel);
    if (a.name !== undefined) c.name = String(a.name);
    if (a.volume !== undefined) c.volume = num(a.volume, 'volume', 0, 1.5);
    if (a.pan !== undefined) c.pan = num(a.pan, 'pan', -1, 1);
    if (a.mute !== undefined) c.mute = !!a.mute;
    if (a.solo !== undefined) c.solo = !!a.solo;
    if (a.color !== undefined) c.color = String(a.color);
    if (a.mixerTrack !== undefined) c.mixerTrack = mtrack(p, a.mixerTrack).id;
    if (a.preset !== undefined) {
      if (c.type !== 'synth' || !SYNTH_PRESETS[a.preset]) throw new Error(`Preset "${a.preset}" indisponible pour ce canal`);
      Object.assign(c.params, SYNTH_PRESETS[a.preset]);
    }
    if (a.params) {
      const inc = { ...a.params };
      if (inc.sampleId !== undefined) { c.params.sampleId = smp(p, inc.sampleId).id; delete inc.sampleId; }
      if (inc.kind !== undefined && !DRUM_KINDS.includes(inc.kind)) throw new Error(`Type de percussion inconnu : ${inc.kind}`);
      if (inc.rootNote !== undefined) inc.rootNote = parsePitch(inc.rootNote);
      mergeParams(c.params, inc, PARAM_RANGES[c.type], `canal ${c.type}`);
    }
    return { id: c.id };
  },
  remove_channel(p, a) {
    const c = ch(p, a.channel);
    p.channels = p.channels.filter((x) => x !== c);
    for (const pt of p.patterns) delete pt.notes[c.id];
    for (const t of p.mixer.tracks) for (const e of t.effects) if (e.type === 'sidechain' && e.params.source === c.id) e.params.source = null;
  },
  duplicate_channel(p, a) {
    const c = ch(p, a.channel);
    const copy = structuredClone(c);
    copy.id = newId(p, 'ch');
    copy.name = a.name || `${c.name} 2`;
    p.channels.splice(p.channels.indexOf(c) + 1, 0, copy);
    if (a.withNotes) for (const pt of p.patterns) if (pt.notes[c.id]) pt.notes[copy.id] = pt.notes[c.id].map((n) => ({ ...n, id: newId(p, 'n') }));
    return { id: copy.id, name: copy.name };
  },

  // ----- Patterns -----
  add_pattern(p, a) {
    const spb = stepsPerBar(p);
    const length = a.bars !== undefined ? Math.round(num(a.bars, 'bars', 1, 64)) * spb : Math.round(num(a.length, 'length', 1, 4096, spb));
    const pt = { id: newId(p, 'pat'), name: String(a.name || `Pattern ${p.patterns.length + 1}`), length, notes: {}, color: COLORS[(p.patterns.length + 2) % COLORS.length] };
    p.patterns.push(pt);
    if (a.select !== false) p.currentPatternId = pt.id;
    return { id: pt.id, name: pt.name, length };
  },
  update_pattern(p, a) {
    const pt = pat(p, a.pattern);
    if (a.name !== undefined) pt.name = String(a.name);
    if (a.bars !== undefined) pt.length = Math.round(num(a.bars, 'bars', 1, 64)) * stepsPerBar(p);
    else if (a.length !== undefined) pt.length = Math.round(num(a.length, 'length', 1, 4096));
    if (a.color !== undefined) pt.color = String(a.color);
    return { id: pt.id, length: pt.length };
  },
  remove_pattern(p, a) {
    const pt = pat(p, a.pattern);
    p.patterns = p.patterns.filter((x) => x !== pt);
    p.playlist.clips = p.playlist.clips.filter((c) => c.patternId !== pt.id);
    if (p.currentPatternId === pt.id) p.currentPatternId = p.patterns[0] ? p.patterns[0].id : null;
  },
  duplicate_pattern(p, a) {
    const pt = pat(p, a.pattern);
    const copy = structuredClone(pt);
    copy.id = newId(p, 'pat');
    copy.name = a.name || `${pt.name} (copie)`;
    for (const k of Object.keys(copy.notes)) copy.notes[k] = copy.notes[k].map((n) => ({ ...n, id: newId(p, 'n') }));
    p.patterns.push(copy);
    if (a.select !== false) p.currentPatternId = copy.id;
    return { id: copy.id, name: copy.name };
  },
  select_pattern(p, a) { p.currentPatternId = pat(p, a.pattern).id; },

  // ----- Notes -----
  add_notes(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    if (!Array.isArray(a.notes)) throw new Error('notes doit être un tableau');
    const list = (pt.notes[c.id] ||= []);
    const made = a.notes.map((n) => makeNote(p, n));
    list.push(...made);
    const end = Math.max(...made.map((n) => n.start + Math.min(n.dur, 1)), 0);
    if (a.extend !== false && end > pt.length) pt.length = Math.ceil(end / stepsPerBar(p)) * stepsPerBar(p);
    return { added: made.length, ids: made.length <= 4 ? made.map((n) => n.id) : undefined };
  },
  set_notes(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    pt.notes[c.id] = [];
    return handlers.add_notes(p, a);
  },
  set_steps(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    const pitch = parsePitch(a.pitch ?? basePitch(c));
    const steps = parseSteps(a.steps);
    const notes = steps.map((s) => (typeof s === 'object'
      ? { pitch: s.pitch ?? pitch, start: s.step ?? s.start, dur: s.dur ?? 1, vel: s.vel ?? a.vel }
      : { pitch, start: s, dur: a.dur ?? 1, vel: a.vel }));
    return handlers.set_notes(p, { pattern: pt.id, channel: c.id, notes, extend: a.extend });
  },
  toggle_step(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    const step = Math.round(num(a.step, 'step', 0, 100000));
    const list = (pt.notes[c.id] ||= []);
    const hit = list.filter((n) => Math.abs(n.start - step) < 0.01);
    if (hit.length) pt.notes[c.id] = list.filter((n) => !hit.includes(n));
    else list.push(makeNote(p, { pitch: a.pitch ?? basePitch(c), start: step, dur: 1, vel: a.vel }));
    return { on: !hit.length };
  },
  update_notes(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    const list = pt.notes[c.id] || [];
    let n = 0;
    for (const u of a.notes || []) {
      const note = list.find((x) => x.id === u.id);
      if (!note) continue;
      if (u.pitch !== undefined) note.pitch = parsePitch(u.pitch);
      if (u.start !== undefined) note.start = num(u.start, 'start', 0, 100000);
      if (u.dur !== undefined) note.dur = num(u.dur, 'dur', 0.05, 100000);
      if (u.vel !== undefined) note.vel = num(u.vel, 'vel', 0.01, 1);
      n++;
    }
    return { updated: n };
  },
  remove_notes(p, a) {
    const pt = pat(p, a.pattern);
    const c = ch(p, a.channel);
    const ids = new Set(a.ids || []);
    const before = (pt.notes[c.id] || []).length;
    pt.notes[c.id] = (pt.notes[c.id] || []).filter((n) => !ids.has(n.id));
    return { removed: before - pt.notes[c.id].length };
  },
  clear_notes(p, a) {
    const pt = pat(p, a.pattern);
    const from = a.from ?? 0, to = a.to ?? Infinity;
    const targets = a.channel !== undefined ? [ch(p, a.channel).id] : Object.keys(pt.notes);
    for (const id of targets) pt.notes[id] = (pt.notes[id] || []).filter((n) => n.start < from || n.start >= to);
  },
  transpose_notes(p, a) {
    const pt = pat(p, a.pattern);
    const semis = Math.round(num(a.semitones, 'semitones', -48, 48));
    const targets = a.channel !== undefined ? [ch(p, a.channel).id] : Object.keys(pt.notes);
    for (const id of targets) for (const n of pt.notes[id] || []) n.pitch = clamp(n.pitch + semis, 0, 127);
  },
  quantize_notes(p, a) {
    const pt = pat(p, a.pattern);
    const grid = num(a.grid, 'grid', 0.25, 16, 1);
    const targets = a.channel !== undefined ? [ch(p, a.channel).id] : Object.keys(pt.notes);
    for (const id of targets) for (const n of pt.notes[id] || []) n.start = Math.round(n.start / grid) * grid;
  },

  // ----- Playlist -----
  add_clip(p, a) {
    const spb = stepsPerBar(p);
    const start = a.startBar !== undefined ? num(a.startBar, 'startBar', 1, 10000) * spb - spb : num(a.start, 'start', 0, 100000, 0);
    const clip = { id: newId(p, 'clip'), start };
    if (a.sample !== undefined) {
      const s = smp(p, a.sample);
      clip.type = 'audio';
      clip.sampleId = s.id;
      clip.offset = num(a.offset, 'offset', 0, 100000, 0);
      clip.gain = num(a.gain, 'gain', 0, 4, 1);
      clip.mixerTrack = a.mixerTrack !== undefined ? mtrack(p, a.mixerTrack).id : 'master';
      clip.length = sampleSteps(p, s);
    } else {
      const pt = pat(p, a.pattern);
      clip.type = 'pattern';
      clip.patternId = pt.id;
      clip.length = pt.length;
    }
    if (a.bars !== undefined) clip.length = num(a.bars, 'bars', 0.0625, 10000) * spb;
    else if (a.length !== undefined) clip.length = num(a.length, 'length', 0.25, 100000);
    clip.track = a.track !== undefined ? ptrackIndex(p, a.track) : freeTrack(p, clip.start, clip.length);
    ensureTracks(p, clip.track);
    p.playlist.clips.push(clip);
    return { id: clip.id, track: clip.track, start: clip.start, length: clip.length };
  },
  update_clip(p, a) {
    const clip = p.playlist.clips.find((c) => c.id === a.clip);
    if (!clip) throw new Error(`Clip introuvable : ${a.clip}`);
    const spb = stepsPerBar(p);
    if (a.startBar !== undefined) clip.start = num(a.startBar, 'startBar', 1, 10000) * spb - spb;
    if (a.start !== undefined) clip.start = num(a.start, 'start', 0, 100000);
    if (a.bars !== undefined) clip.length = num(a.bars, 'bars', 0.0625, 10000) * spb;
    if (a.length !== undefined) clip.length = num(a.length, 'length', 0.25, 100000);
    if (a.track !== undefined) { clip.track = ptrackIndex(p, a.track); ensureTracks(p, clip.track); }
    if (clip.type === 'audio') {
      if (a.offset !== undefined) clip.offset = num(a.offset, 'offset', 0, 100000);
      if (a.gain !== undefined) clip.gain = num(a.gain, 'gain', 0, 4);
      if (a.mixerTrack !== undefined) clip.mixerTrack = mtrack(p, a.mixerTrack).id;
    }
    return { id: clip.id };
  },
  remove_clip(p, a) {
    const before = p.playlist.clips.length;
    p.playlist.clips = p.playlist.clips.filter((c) => c.id !== a.clip);
    if (before === p.playlist.clips.length) throw new Error(`Clip introuvable : ${a.clip}`);
  },
  clear_playlist(p, a) {
    const from = a.from ?? 0, to = a.to ?? Infinity;
    const track = a.track !== undefined ? ptrackIndex(p, a.track) : null;
    p.playlist.clips = p.playlist.clips.filter((c) => {
      if (track !== null && c.track !== track) return true;
      if (a.only === 'pattern' && c.type !== 'pattern') return true;
      if (a.only === 'audio' && c.type !== 'audio') return true;
      return c.start + c.length <= from || c.start >= to;
    });
  },
  rename_playlist_track(p, a) {
    const i = ptrackIndex(p, a.track);
    ensureTracks(p, i);
    p.playlist.tracks[i].name = String(a.name);
  },

  // ----- Mixeur -----
  add_mixer_track(p, a) {
    const t = { id: newId(p, 'mt'), name: String(a.name || `Piste ${p.mixer.tracks.length}`), volume: num(a.volume, 'volume', 0, 1.5, 1), pan: num(a.pan, 'pan', -1, 1, 0), mute: false, solo: false, effects: [] };
    p.mixer.tracks.push(t);
    for (const ref of a.channels || []) ch(p, ref).mixerTrack = t.id;
    return { id: t.id, name: t.name };
  },
  update_mixer_track(p, a) {
    const t = mtrack(p, a.track);
    if (a.name !== undefined && t.id !== 'master') t.name = String(a.name);
    if (a.volume !== undefined) t.volume = num(a.volume, 'volume', 0, 1.5);
    if (a.pan !== undefined) t.pan = num(a.pan, 'pan', -1, 1);
    if (a.mute !== undefined) t.mute = !!a.mute;
    if (a.solo !== undefined) t.solo = !!a.solo;
    return { id: t.id };
  },
  remove_mixer_track(p, a) {
    const t = mtrack(p, a.track);
    if (t.id === 'master') throw new Error('Impossible de supprimer le Master');
    p.mixer.tracks = p.mixer.tracks.filter((x) => x !== t);
    for (const c of p.channels) if (c.mixerTrack === t.id) c.mixerTrack = 'master';
    for (const c of p.playlist.clips) if (c.mixerTrack === t.id) c.mixerTrack = 'master';
  },
  add_effect(p, a) {
    const t = mtrack(p, a.track);
    if (!EFFECT_DEFAULTS[a.type]) throw new Error(`Effet inconnu : ${a.type}. Effets : ${Object.keys(EFFECT_DEFAULTS).join(', ')}`);
    const fx = { id: newId(p, 'fx'), type: a.type, enabled: true, params: structuredClone(EFFECT_DEFAULTS[a.type]) };
    mergeParams(fx.params, fxParams(p, a.params), EFFECT_RANGES[a.type], `effet ${a.type}`);
    t.effects.push(fx);
    return { id: fx.id, track: t.id };
  },
  update_effect(p, a) {
    const t = mtrack(p, a.track);
    const fx = t.effects.find((e) => e.id === a.effect) || t.effects.find((e) => e.type === a.effect);
    if (!fx) throw new Error(`Effet introuvable sur "${t.name}" : ${a.effect}. Présents : ${t.effects.map((e) => `${e.type} (${e.id})`).join(', ') || 'aucun'}`);
    if (a.enabled !== undefined) fx.enabled = !!a.enabled;
    fx.params = { ...EFFECT_DEFAULTS[fx.type], ...fx.params }; // complète les projets plus anciens
    mergeParams(fx.params, fxParams(p, a.params), EFFECT_RANGES[fx.type], `effet ${fx.type}`);
    return { id: fx.id };
  },
  remove_effect(p, a) {
    const t = mtrack(p, a.track);
    const fx = t.effects.find((e) => e.id === a.effect) || t.effects.find((e) => e.type === a.effect);
    if (!fx) throw new Error(`Effet introuvable : ${a.effect}`);
    t.effects = t.effects.filter((e) => e !== fx);
  },

  // ----- Samples -----
  add_sample(p, a) {
    const s = { id: newId(p, 'smp'), name: String(a.name), path: a.path, duration: num(a.duration, 'duration', 0, 36000, 1), trimStart: 0, trimEnd: 1, reverse: false, gain: 1, recorded: !!a.recorded };
    p.samples.push(s);
    return { id: s.id, name: s.name };
  },
  update_sample(p, a) {
    const s = smp(p, a.sample);
    if (a.name !== undefined) s.name = String(a.name);
    if (a.trimStart !== undefined) s.trimStart = num(a.trimStart, 'trimStart', 0, 0.99);
    if (a.trimEnd !== undefined) s.trimEnd = num(a.trimEnd, 'trimEnd', 0.01, 1);
    if (s.trimEnd <= s.trimStart) s.trimEnd = Math.min(1, s.trimStart + 0.01);
    if (a.reverse !== undefined) s.reverse = !!a.reverse;
    if (a.gain !== undefined) s.gain = num(a.gain, 'gain', 0, 8);
    return { id: s.id };
  },
  remove_sample(p, a) {
    const s = smp(p, a.sample);
    p.samples = p.samples.filter((x) => x !== s);
    p.playlist.clips = p.playlist.clips.filter((c) => c.sampleId !== s.id);
    for (const c of p.channels) if (c.type === 'sampler' && c.params.sampleId === s.id) c.params.sampleId = null;
  },
};

export const COMMAND_TYPES = Object.keys(handlers);

export function applyCommand(project, cmd) {
  if (!cmd || typeof cmd !== 'object') throw new Error('Commande invalide');
  const h = handlers[cmd.type];
  if (!h) throw new Error(`Commande inconnue : "${cmd.type}". Commandes : ${COMMAND_TYPES.join(', ')}`);
  return h(project, cmd) || {};
}

/** Projet de départ : un petit kit prêt à jouer. */
export function starterProject() {
  const p = createProject();
  for (const kind of ['kick', 'snare', 'hat', 'clap']) applyCommand(p, { type: 'add_channel', instrument: 'drum', kind });
  applyCommand(p, { type: 'add_channel', instrument: 'bass808' });
  applyCommand(p, { type: 'add_channel', instrument: 'synth', preset: 'pluck' });
  applyCommand(p, { type: 'add_pattern', name: 'Pattern 1', bars: 1 });
  return p;
}

// "type" désigne déjà le nom de la commande : le type de canal passe par
// "instrument" et le type d'effet par "effectType".
const rawAddChannel = handlers.add_channel;
handlers.add_channel = (p, a) => rawAddChannel(p, { ...a, type: a.channelType || a.instrument || (a.sample !== undefined ? 'sampler' : a.kind ? 'drum' : a.preset && SYNTH_PRESETS[a.preset] ? 'synth' : a.preset && DRUM_KINDS.includes(a.preset) ? 'drum' : 'synth') });
const rawAddEffect = handlers.add_effect;
handlers.add_effect = (p, a) => rawAddEffect(p, { ...a, type: a.effectType || a.effect });

/** Résumé compact de l'état, destiné à l'assistant. */
export function summarize(p, opts = {}) {
  const spb = stepsPerBar(p);
  const out = {
    name: p.name, bpm: p.bpm, beatsPerBar: p.beatsPerBar, stepsPerBar: spb,
    key: { root: ['C', 'C#', 'D', 'D#', 'E', 'F', 'F#', 'G', 'G#', 'A', 'A#', 'B'][p.key.root], scale: p.key.scale },
    mode: p.mode, currentPattern: p.currentPatternId,
    channels: p.channels.map((c) => ({ id: c.id, name: c.name, instrument: c.type, volume: c.volume, pan: c.pan, mute: c.mute || undefined, mixerTrack: c.mixerTrack, params: c.params })),
    patterns: p.patterns.map((pt) => {
      const o = { id: pt.id, name: pt.name, length: pt.length, bars: pt.length / spb, noteCounts: {} };
      for (const [cid, list] of Object.entries(pt.notes)) if (list.length) o.noteCounts[cid] = list.length;
      if (opts.pattern && (opts.pattern === pt.id || norm(opts.pattern) === norm(pt.name))) {
        o.notes = {};
        for (const [cid, list] of Object.entries(pt.notes)) o.notes[cid] = [...list].sort((x, y) => x.start - y.start).map((n) => ({ id: n.id, pitch: n.pitch, start: n.start, dur: n.dur, vel: n.vel }));
      }
      return o;
    }),
    playlist: {
      trackNames: p.playlist.tracks.map((t) => t.name),
      clips: [...p.playlist.clips].sort((a, b) => a.start - b.start || a.track - b.track).map((c) => ({ id: c.id, track: c.track, startBar: c.start / spb + 1, bars: c.length / spb, pattern: c.patternId, sample: c.sampleId, mixerTrack: c.type === 'audio' ? c.mixerTrack : undefined })),
    },
    mixer: p.mixer.tracks.map((t) => ({ id: t.id, name: t.name, volume: t.volume, pan: t.pan, mute: t.mute || undefined, effects: t.effects.map((e) => ({ id: e.id, effectType: e.type, enabled: e.enabled, params: e.params })) })),
    samples: p.samples.map((s) => ({ id: s.id, name: s.name, seconds: Math.round(s.duration * 100) / 100, recorded: s.recorded || undefined, trimStart: s.trimStart || undefined, trimEnd: s.trimEnd !== 1 ? s.trimEnd : undefined, reverse: s.reverse || undefined, gain: s.gain !== 1 ? s.gain : undefined })),
  };
  return out;
}
