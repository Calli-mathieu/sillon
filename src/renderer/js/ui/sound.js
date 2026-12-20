// Réglage du son d'un canal, et éditeur de sample (découpe, inversion, volume).

import { h, clear, fill, select, paramRow, fitCanvas, drag } from '../dom.js';
import { PARAM_RANGES, PARAM_LABELS, SYNTH_PRESET_LABELS, SYNTH_PRESETS, DRUM_KINDS, DRUM_LABELS, pitchName } from '../../../core/model.js';
import { defaultPitch } from './rack.js';

const WAVES = [['sine', 'Sinus'], ['triangle', 'Triangle'], ['sawtooth', 'Dent de scie'], ['square', 'Carré']];
const TYPE_LABELS = { synth: 'Synthétiseur', bass808: 'Basse 808', drum: 'Percussion', sampler: 'Sampler' };

/** Forme d'onde avec poignées de découpe + inversion, volume, normalisation. */
export function sampleEditor(app, s, onChange = () => {}) {
  const cmd = (c, opts) => app.run(() => { app.store.dispatch(c, opts); });
  const canvas = h('canvas');
  const wave = h('div', { class: 'wave', title: 'Glissez les bords pour découper le sample' }, canvas);
  const entry = app.samples.get(s.id);
  const cur = () => app.store.project.samples.find((x) => x.id === s.id) || s;

  function draw() {
    const { ctx, w, h: H } = fitCanvas(canvas);
    if (!w) return;
    const smp = cur();
    ctx.clearRect(0, 0, w, H);
    if (!entry || !entry.buffer) { ctx.fillStyle = '#9097a5'; ctx.fillText('Fichier introuvable', 10, 20); return; }
    const peaks = entry.peaks(Math.floor(w));
    const n = peaks.length / 2;
    for (let i = 0; i < n; i++) {
      const f = i / n;
      const src = smp.reverse ? n - 1 - i : i;
      const inside = f >= smp.trimStart && f <= smp.trimEnd;
      ctx.fillStyle = inside ? '#4cc2ff' : '#3a404d';
      const a = peaks[src * 2] * (H / 2 - 4), b = peaks[src * 2 + 1] * (H / 2 - 4);
      ctx.fillRect(i * (w / n), H / 2 - b, Math.max(1, w / n), Math.max(1, b - a));
    }
    ctx.fillStyle = '#ff8a4c';
    ctx.fillRect(smp.trimStart * w - 1, 0, 2, H); ctx.fillRect(Math.min(w - 2, smp.trimEnd * w - 1), 0, 2, H);
  }
  requestAnimationFrame(draw);
  new ResizeObserver(draw).observe(wave);

  canvas.addEventListener('pointerdown', (e) => {
    const r = canvas.getBoundingClientRect();
    const f0 = (e.clientX - r.left) / r.width;
    const smp = cur();
    const which = Math.abs(f0 - smp.trimStart) < Math.abs(f0 - smp.trimEnd) ? 'trimStart' : 'trimEnd';
    const key = `trim-${Date.now()}`;
    const move = (ev) => {
      const f = Math.max(0, Math.min(1, (ev.clientX - r.left) / r.width));
      const c2 = cur();
      const v = which === 'trimStart' ? Math.min(f, c2.trimEnd - 0.01) : Math.max(f, c2.trimStart + 0.01);
      try { app.store.dispatch({ type: 'update_sample', sample: s.id, [which]: Math.max(0, Math.min(1, v)) }, { coalesce: key }); } catch { /* ignore */ }
      draw();
    };
    move(e);
    drag(e, move, onChange);
  });

  const len = s.duration * (s.trimEnd - s.trimStart);
  return h('div', {},
    wave,
    h('div', { class: 'rowf' },
      h('button', { class: 'btn small', onclick: () => app.preview(cur()) }, '▶ Écouter'),
      h('button', { class: `btn small${s.reverse ? ' on' : ''}`, onclick: () => { cmd({ type: 'update_sample', sample: s.id, reverse: !s.reverse }); onChange(); } }, 'Inverser'),
      h('button', { class: 'btn small', title: 'Ajuste le volume pour que le pic atteigne le maximum', onclick: () => { app.normalize(s.id); onChange(); } }, 'Normaliser'),
      h('button', { class: 'btn small', onclick: () => { cmd({ type: 'update_sample', sample: s.id, trimStart: 0, trimEnd: 1 }); onChange(); } }, 'Réinitialiser la découpe'),
      h('span', { class: 'dim' }, `${len.toFixed(2)} s`)),
    paramRow('Volume du sample', s.gain, [0, 4, 0.01], (v) => cmd({ type: 'update_sample', sample: s.id, gain: v }, { coalesce: `sg-${s.id}` })),
  );
}

export function mountSound(el, app) {
  function render() {
    const p = app.store.project;
    const c = p.channels.find((x) => x.id === app.view.channelId) || p.channels[0];
    if (!c) { fill(el, h('div', { class: 'empty' }, 'Ajoutez un son depuis le navigateur à gauche, puis sélectionnez-le pour le régler ici.')); return; }
    const cmd = (cm, opts) => app.run(() => app.store.dispatch(cm, opts));
    const setP = (k, v, coalesce = true) => cmd({ type: 'update_channel', channel: c.id, params: { [k]: v } }, coalesce ? { coalesce: `p-${c.id}-${k}` } : undefined);
    const ranges = PARAM_RANGES[c.type];
    const left = h('div', { class: 'col' },
      h('h4', {}, h('span', { style: { width: '10px', height: '10px', borderRadius: '3px', background: c.color, display: 'inline-block' } }), c.name, h('span', { class: 'dim', style: { fontWeight: 400 } }, TYPE_LABELS[c.type])),
      h('div', { class: 'rowf' },
        h('button', { class: 'btn small primary', onclick: () => app.audition(c.id, defaultPitch(c)) }, '▶ Tester'),
        h('button', { class: 'btn small', onclick: () => app.selectChannel(c.id, 'piano') }, 'Piano roll'),
        c.type === 'synth' ? select([['', 'Preset…'], ...Object.entries(SYNTH_PRESET_LABELS)], '', (v) => v && cmd({ type: 'update_channel', channel: c.id, preset: v })) : null,
        c.type === 'drum' ? select(DRUM_KINDS.map((k) => [k, DRUM_LABELS[k]]), c.params.kind, (v) => setP('kind', v, false)) : null),
      paramRow('Volume', c.volume, [0, 1.5, 0.01], (v) => cmd({ type: 'update_channel', channel: c.id, volume: v }, { coalesce: `vol-${c.id}` })),
      paramRow('Panoramique', c.pan, [-1, 1, 0.02], (v) => cmd({ type: 'update_channel', channel: c.id, pan: v }, { coalesce: `pan-${c.id}` })),
      h('div', { class: 'hint' }, 'Astuce : jouez ce son au clavier de l\'ordinateur avec les touches Q S D F G H J K (blanches) et Z E T Y U (noires).'),
    );
    const right = h('div', { class: 'col' });
    if (c.type === 'synth') {
      right.append(
        h('div', { class: 'param' }, h('label', {}, PARAM_LABELS.wave1), select(WAVES, c.params.wave1, (v) => setP('wave1', v, false)), h('output')),
        h('div', { class: 'param' }, h('label', {}, PARAM_LABELS.wave2), select(WAVES, c.params.wave2, (v) => setP('wave2', v, false)), h('output')));
    }
    if (c.type === 'sampler') {
      const s = p.samples.find((x) => x.id === c.params.sampleId);
      right.append(
        h('div', { class: 'param' }, h('label', {}, 'Sample'), select([['', '— aucun —'], ...p.samples.map((x) => [x.id, x.name])], c.params.sampleId || '', (v) => v && setP('sampleId', v, false)), h('output')),
        s ? sampleEditor(app, s) : h('div', { class: 'hint' }, 'Choisissez un sample, ou glissez-en un depuis le navigateur sur ce canal dans le rack.'),
        h('div', { class: 'param' }, h('label', { title: 'Si coché, le sample est lu en entier quelle que soit la durée de la note' }, PARAM_LABELS.oneShot),
          h('input', { type: 'checkbox', checked: !!c.params.oneShot, style: { justifySelf: 'start' }, onchange: (e) => setP('oneShot', e.target.checked, false) }), h('output')));
    }
    for (const [k, range] of Object.entries(ranges)) {
      if (!(k in c.params)) continue;
      const label = k === 'rootNote' ? `${PARAM_LABELS[k]} (${pitchName(c.params[k])})` : PARAM_LABELS[k] || k;
      right.append(paramRow(label, c.params[k], range, (v) => setP(k, v)));
    }
    fill(el, h('div', { class: 'sound' }, left, right));
  }
  return { render, presets: SYNTH_PRESETS };
}
