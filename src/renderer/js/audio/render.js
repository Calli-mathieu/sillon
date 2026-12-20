// Export du morceau en WAV via un rendu hors ligne.

import { songLength, stepSeconds, stepsPerBar } from '../../../core/model.js';
import { collectEvents } from '../../../core/schedule.js';
import { AudioGraph } from './graph.js';
import { audioBufferToWav } from './wav.js';

/** Longueur à rendre, en pas. */
export function renderSteps(project, mode) {
  const pt = project.patterns.find((x) => x.id === project.currentPatternId);
  return mode === 'song' ? songLength(project) : (pt ? pt.length : stepsPerBar(project));
}

/** Planifie les événements du morceau (ou du pattern) sur un graphe hors ligne, à partir du pas `from`. */
export function scheduleProject(graph, project, mode, steps, from = 0) {
  const sd = stepSeconds(project.bpm);
  for (const ev of collectEvents(project, from, steps, mode, { includeStarted: from > 0 })) {
    const t = (ev.step - from) * sd;
    if (ev.type === 'note') graph.playNote(ev.channelId, ev.pitch, ev.vel, t, ev.dur * sd);
    else graph.playClip(ev.clip, t, ev.offset, ev.length);
  }
}

export async function renderProject(project, samples, { mode = 'song', tail = 2.5 } = {}) {
  const steps = renderSteps(project, mode);
  const sr = 44100;
  const ctx = new OfflineAudioContext(2, Math.ceil((steps * stepSeconds(project.bpm) + tail) * sr), sr);
  const graph = new AudioGraph(ctx, samples, { live: false });
  graph.sync(project);
  scheduleProject(graph, project, mode, steps);
  return audioBufferToWav(await ctx.startRendering());
}
