// Analyse du mix : rend le morceau hors ligne et mesure le master, chaque piste et chaque son.
// C'est ce qui permet à l'assistant de régler le mixage sur des mesures plutôt qu'à l'aveugle.

import { stepSeconds, stepsPerBar } from '../../../core/model.js';
import { collectEvents } from '../../../core/schedule.js';
import { measure, conflicts, BANDS } from '../../../core/metrics.js';
import { AudioGraph } from './graph.js';
import { renderSteps, scheduleProject } from './render.js';

const SR = 44100;
const MAX_FULL_SECONDS = 360;   // durée maximale mesurée pour le master
const DETAIL_SECONDS = 30;      // extrait utilisé pour le détail par son
const TAPS_PER_PASS = 14;

async function renderPass(project, samples, mode, from, to, taps, tail) {
  const seconds = (to - from) * stepSeconds(project.bpm) + tail;
  const n = 2 + taps.length;
  const ctx = new OfflineAudioContext(n, Math.ceil(seconds * SR), SR);
  const merger = ctx.createChannelMerger(n);
  ctx.destination.channelInterpretation = 'discrete';
  merger.connect(ctx.destination);
  const out = ctx.createGain(), split = ctx.createChannelSplitter(2);
  out.channelCount = 2; out.channelCountMode = 'explicit';
  out.connect(split); split.connect(merger, 0, 0); split.connect(merger, 1, 1);
  const graph = new AudioGraph(ctx, samples, { live: false, output: out });
  graph.sync(project);
  taps.forEach((tap, k) => {
    const src = tap.kind === 'channel' ? graph.channels.get(tap.id) && graph.channels.get(tap.id).pan : graph.strips.get(tap.id) && graph.strips.get(tap.id).fader;
    if (!src) return;
    const mono = ctx.createGain();
    mono.channelCount = 1; mono.channelCountMode = 'explicit';
    src.connect(mono); mono.connect(merger, 0, 2 + k);
  });
  scheduleProject(graph, project, mode, to, from);
  const buf = await ctx.startRendering();
  return Array.from({ length: n }, (_, i) => buf.getChannelData(i));
}

/** Fenêtre la plus dense du morceau (en pas), pour le détail par son. */
function busiestWindow(project, mode, steps, windowSteps) {
  if (steps <= windowSteps) return [0, steps];
  const spb = stepsPerBar(project);
  const bars = Math.ceil(steps / spb), counts = new Array(bars).fill(0);
  for (const ev of collectEvents(project, 0, steps, mode)) counts[Math.min(bars - 1, Math.floor(ev.step / spb))] += 1;
  const w = Math.max(1, Math.floor(windowSteps / spb));
  let best = 0, bestSum = -1, sum = 0;
  for (let i = 0; i < bars; i++) {
    sum += counts[i];
    if (i >= w) sum -= counts[i - w];
    if (i >= w - 1 && sum > bestSum) { bestSum = sum; best = i - w + 1; }
  }
  return [best * spb, Math.min(steps, (best + w) * spb)];
}

/**
 * detail = false : master seul (rapide). detail = true : + chaque piste de mixage et chaque son.
 * Les niveaux sont en dB pleine échelle ; les bandes sont sur la même échelle que rmsDb.
 */
export async function analyzeMix(project, samples, { scope, detail = true } = {}) {
  const mode = scope === 'pattern' || scope === 'song' ? scope : (project.playlist.clips.length ? 'song' : 'pattern');
  const sd = stepSeconds(project.bpm);
  const steps = Math.min(renderSteps(project, mode), Math.floor(MAX_FULL_SECONDS / sd));
  const result = { scope: mode, seconds: Math.round(steps * sd * 10) / 10 };

  const [l, r] = await renderPass(project, samples, mode, 0, steps, [], 1);
  result.master = measure([l, r], SR);
  if (result.master.rmsDb < -90) { result.note = 'Le rendu est silencieux : aucune note ou tout est coupé.'; return result; }
  if (!detail) return result;

  const [from, to] = busiestWindow(project, mode, steps, Math.floor(DETAIL_SECONDS / sd));
  if (from > 0 || to < steps) result.detailWindow = { fromBar: from / stepsPerBar(project) + 1, toBar: to / stepsPerBar(project) };
  const taps = [
    ...project.channels.map((c) => ({ kind: 'channel', id: c.id, name: c.name })),
    ...project.mixer.tracks.filter((t) => t.id !== 'master').map((t) => ({ kind: 'track', id: t.id, name: t.name })),
  ];
  const measured = [];
  for (let i = 0; i < taps.length; i += TAPS_PER_PASS) {
    const chunk = taps.slice(i, i + TAPS_PER_PASS);
    const data = await renderPass(project, samples, mode, from, to, chunk, 1);
    chunk.forEach((tap, k) => measured.push({ ...tap, ...measure([data[2 + k]], SR) }));
  }
  const pack = (m) => {
    if (m.rmsDb < -80) return { id: m.id, name: m.name, silent: true };
    const top = BANDS.map(([b]) => b).sort((a, b) => m.bands[b] - m.bands[a])[0];
    return { id: m.id, name: m.name, lufs: m.lufs, peakDb: m.peakDb, rmsDb: m.rmsDb, crestDb: m.crestDb, mainBand: top, bands: m.bands };
  };
  result.channels = measured.filter((m) => m.kind === 'channel').map((m) => {
    const c = project.channels.find((x) => x.id === m.id);
    return { ...pack(m), mixerTrack: c.mixerTrack, muted: c.mute || undefined };
  });
  result.tracks = measured.filter((m) => m.kind === 'track').map(pack);
  result.conflicts = conflicts(measured.filter((m) => m.kind === 'channel' && m.rmsDb >= -80));
  result.notes = 'channels = chaque son avant sa piste de mixage (après son volume et son panoramique) ; tracks = pistes de mixage après effets ; master = sortie finale après tous les effets du master.';
  return result;
}

/** Ajuste le gain du limiteur du master pour viser un niveau perçu cible. */
export async function setLoudness(app, { target = -14, ceiling = -1 } = {}) {
  const store = app.store;
  const find = () => store.project.mixer.tracks[0].effects.find((e) => e.type === 'limiter');
  if (!find()) store.dispatch({ type: 'add_effect', track: 'master', effectType: 'limiter', params: { ceiling } });
  else store.dispatch({ type: 'update_effect', track: 'master', effect: find().id, params: { ceiling }, enabled: true });
  let m = null;
  for (let i = 0; i < 4; i++) {
    m = (await analyzeMix(store.project, app.samples, { detail: false })).master;
    if (m.rmsDb < -90) throw new Error('Le morceau est silencieux : impossible de régler le volume final.');
    const delta = target - m.lufs;
    if (Math.abs(delta) < 0.4) break;
    const gain = Math.max(-12, Math.min(24, find().params.gain + delta));
    if (gain === find().params.gain) break;
    store.dispatch({ type: 'update_effect', track: 'master', effect: find().id, params: { gain: Math.round(gain * 10) / 10 } });
  }
  m = (await analyzeMix(store.project, app.samples, { detail: false })).master;
  return { targetLufs: target, lufs: m.lufs, peakDb: m.peakDb, crestDb: m.crestDb, limiterGainDb: find().params.gain, reached: Math.abs(m.lufs - target) < 1 };
}
