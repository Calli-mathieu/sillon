// Mixeur : volume, panoramique, mute/solo, vumètres et effets par piste.

import { h, clear, fill, slider, select, paramRow, prompt, fitCanvas } from '../dom.js';
import { EFFECT_LABELS, EFFECT_RANGES, EFFECT_PARAM_LABELS, EFFECT_DEFAULTS } from '../../../core/model.js';
import { analyzeMix, setLoudness } from '../audio/analyze.js';

const toDb = (v) => (v <= 0.001 ? '−∞' : `${(20 * Math.log10(v)).toFixed(1)} dB`);
const FILTER_TYPES = [['lowpass', 'Passe-bas'], ['highpass', 'Passe-haut'], ['bandpass', 'Passe-bande'], ['notch', 'Coupe-bande']];

export function mountMixer(el, app) {
  const sel = { track: 'master', fx: null };
  const peaks = new Map();
  const cmd = (c, opts) => app.run(() => app.store.dispatch(c, opts));
  const BAND_LABELS = { sub: 'Sub', bass: 'Basses', lowMid: 'Bas-médiums', mid: 'Médiums', highMid: 'Haut-médiums', high: 'Aigus' };
  let report = null, busy = false;

  async function work(fn) {
    if (busy) return;
    busy = true; app.store.emit();
    try { await fn(); } catch (e) { app.error(e); }
    busy = false; app.store.emit();
  }
  const analyze = () => work(async () => { report = await analyzeMix(app.store.project, app.samples); });
  const loudness = (target) => work(async () => {
    app.store.begin();
    try { await setLoudness(app, { target }); } finally { app.store.end(); }
    report = await analyzeMix(app.store.project, app.samples);
  });

  function analysisPanel() {
    const box = h('div', { class: 'analysis' },
      h('h4', {}, 'Analyse du mix'),
      h('div', { style: { display: 'flex', gap: '6px', flexWrap: 'wrap' } },
        h('button', { class: 'btn small', disabled: busy, onclick: analyze }, busy ? 'Mesure…' : 'Mesurer'),
        h('button', { class: 'btn small', disabled: busy, title: 'Règle le limiteur du master pour atteindre −14 LUFS (streaming)', onclick: () => loudness(-14) }, 'Volume −14 LUFS'),
        h('button', { class: 'btn small', disabled: busy, title: 'Règle le limiteur du master pour atteindre −10 LUFS (rendu fort)', onclick: () => loudness(-10) }, '−10 LUFS')));
    if (!report) { box.append(h('div', { class: 'hint' }, 'Mesure le niveau perçu, les crêtes et l\'équilibre des fréquences du morceau. L\'assistant utilise ces mêmes mesures quand vous lui demandez de faire le mix.')); return box; }
    if (report.note) { box.append(h('div', { class: 'hint' }, report.note)); return box; }
    const m = report.master;
    const warn = m.peakDb > -0.3 || m.clippedSamples > 0;
    box.append(h('div', { class: 'stats' },
      h('div', {}, h('b', {}, `${m.lufs}`), ' LUFS'),
      h('div', { class: warn ? 'bad' : '' }, h('b', {}, `${m.peakDb}`), ' dB crête'),
      h('div', {}, h('b', {}, `${m.crestDb}`), ' dB dynamique')));
    const max = Math.max(...Object.values(m.bands));
    box.append(h('div', { class: 'bands' }, Object.entries(m.bands).map(([k, v]) =>
      h('div', { class: 'band', title: `${BAND_LABELS[k]} : ${v} dB` }, h('i', { style: { height: `${Math.max(4, 100 + (v - max) * 3.2)}%` } }), h('span', {}, BAND_LABELS[k])))));
    if (report.conflicts && report.conflicts.length) {
      box.append(h('div', { class: 'hint' }, 'Sons qui se chevauchent :'),
        h('ul', { class: 'conf' }, report.conflicts.slice(0, 4).map((c) => h('li', {}, `${c.a} / ${c.b} — ${BAND_LABELS[c.band]}`))));
    } else box.append(h('div', { class: 'hint' }, 'Aucun chevauchement marqué entre les sons.'));
    box.append(h('div', { class: 'hint' }, `Mesuré sur ${report.scope === 'song' ? 'le morceau' : 'le pattern'} (${report.seconds} s). À refaire après chaque changement.`));
    return box;
  }

  function fxPanel(p) {
    const t = p.mixer.tracks.find((x) => x.id === sel.track) || p.mixer.tracks[0];
    const fx = t.effects.find((e) => e.id === sel.fx);
    if (!fx) {
      return h('div', { class: 'fxpanel' }, analysisPanel(), h('h4', { style: { marginTop: '14px' } }, t.name),
        h('div', { class: 'hint' }, t.effects.length ? 'Cliquez sur un effet de la piste pour le régler.' : 'Aucun effet sur cette piste. Ajoutez-en un avec « + Effet » en bas de la piste.'),
        h('div', { class: 'hint' }, 'Chaque son du rack est envoyé vers une piste de mixage (colonne de droite du rack). Pour traiter un son à part, donnez-lui sa propre piste.'));
    }
    const rows = [];
    for (const [k, v] of Object.entries({ ...EFFECT_DEFAULTS[fx.type], ...fx.params })) {
      const range = EFFECT_RANGES[fx.type][k];
      if (range) rows.push(paramRow(EFFECT_PARAM_LABELS[k] || k, v, range, (val) => cmd({ type: 'update_effect', track: t.id, effect: fx.id, params: { [k]: val } }, { coalesce: `fx-${fx.id}-${k}` })));
      else if (k === 'source') rows.push(h('div', { class: 'param' }, h('label', {}, 'Déclencheur'), select([['', '— choisir un son —'], ...p.channels.map((c) => [c.id, c.name])], v || '', (val) => cmd({ type: 'update_effect', track: t.id, effect: fx.id, params: { source: val || null } })), h('output')));
      else if (k === 'type') rows.push(h('div', { class: 'param' }, h('label', {}, 'Type'), select(FILTER_TYPES, v, (val) => cmd({ type: 'update_effect', track: t.id, effect: fx.id, params: { type: val } })), h('output')));
    }
    return h('div', { class: 'fxpanel' },
      h('h4', {}, `${EFFECT_LABELS[fx.type]} · ${t.name}`),
      rows,
      h('div', { style: { display: 'flex', gap: '8px', marginTop: '10px' } },
        h('button', { class: `btn small${fx.enabled ? ' on' : ''}`, onclick: () => cmd({ type: 'update_effect', track: t.id, effect: fx.id, enabled: !fx.enabled }) }, fx.enabled ? 'Activé' : 'Désactivé'),
        h('button', { class: 'btn small danger', onclick: () => { cmd({ type: 'remove_effect', track: t.id, effect: fx.id }); sel.fx = null; } }, 'Retirer'),
        h('button', { class: 'btn small', onclick: () => { sel.fx = null; app.store.emit(); } }, 'Analyse')),
      fx.type === 'sidechain' ? h('div', { class: 'hint' }, 'La piste baisse à chaque note du son déclencheur. Classique : la 808 qui s\'efface sous le kick.') : null);
  }

  function render() {
    const p = app.store.project;
    if (!p.mixer.tracks.some((t) => t.id === sel.track)) { sel.track = 'master'; sel.fx = null; }
    const strips = h('div', { class: 'strips' }, p.mixer.tracks.map((t) => {
      const db = h('div', { class: 'db' }, toDb(t.volume));
      const feeding = t.id === 'master' ? '' : p.channels.filter((c) => c.mixerTrack === t.id).map((c) => c.name).join(', ');
      return h('div', { class: `strip${t.id === 'master' ? ' master' : ''}${sel.track === t.id ? ' sel' : ''}`, onpointerdown: () => { if (sel.track !== t.id) { sel.track = t.id; sel.fx = null; app.store.emit(); } } },
        h('div', { class: 'sname', title: t.id === 'master' ? 'Sortie générale' : `${t.name}${feeding ? ` ← ${feeding}` : ' (aucun son routé)'} · double-clic pour renommer`,
          ondblclick: async () => { if (t.id === 'master') return; const name = await prompt('Renommer la piste', t.name); if (name) cmd({ type: 'update_mixer_track', track: t.id, name }); } }, t.name),
        h('div', { class: 'fader' },
          h('canvas', { dataset: { meter: t.id } }),
          slider({ cls: 'vertical', value: t.volume, min: 0, max: 1.5, step: 0.01, reset: 1, title: 'Volume (double-clic : 0 dB)', onInput: (v) => { db.textContent = toDb(v); cmd({ type: 'update_mixer_track', track: t.id, volume: v }, { coalesce: `mv-${t.id}` }); } })),
        db,
        slider({ cls: 'pan', value: t.pan, min: -1, max: 1, step: 0.02, reset: 0, title: 'Panoramique', onInput: (v) => cmd({ type: 'update_mixer_track', track: t.id, pan: v }, { coalesce: `mp-${t.id}` }) }),
        h('div', { class: 'ms' },
          h('button', { class: `m${t.mute ? ' on' : ''}`, title: 'Muet', onclick: () => cmd({ type: 'update_mixer_track', track: t.id, mute: !t.mute }) }, 'M'),
          t.id !== 'master' ? h('button', { class: `s${t.solo ? ' on' : ''}`, title: 'Solo', onclick: () => cmd({ type: 'update_mixer_track', track: t.id, solo: !t.solo }) }, 'S') : null,
          t.id !== 'master' ? h('button', { title: 'Supprimer la piste', onclick: () => cmd({ type: 'remove_mixer_track', track: t.id }) }, '×') : null),
        h('div', { class: 'fx' },
          t.effects.map((e) => h('button', { class: `fxslot${sel.fx === e.id ? ' sel' : ''}${e.enabled ? '' : ' off'}`, onclick: () => { sel.track = t.id; sel.fx = e.id; app.store.emit(); } }, EFFECT_LABELS[e.type])),
          select([['', '+ Effet'], ...Object.entries(EFFECT_LABELS)], '', (v) => { if (!v) return; app.run(() => { const r = app.store.dispatch({ type: 'add_effect', track: t.id, effectType: v }); sel.track = t.id; sel.fx = r.id; }); })),
      );
    }), h('button', { class: 'btn small', style: { alignSelf: 'flex-start' }, onclick: () => cmd({ type: 'add_mixer_track' }) }, '+ Piste'));
    const old = el.querySelector('.strips');
    const scroll = old ? old.scrollLeft : 0;
    fill(el, h('div', { class: 'mixer' }, strips, fxPanel(p)));
    strips.scrollLeft = scroll;
  }

  function tick() {
    if (!el.classList.contains('on')) return;
    for (const c of el.querySelectorAll('canvas[data-meter]')) {
      const id = c.dataset.meter;
      const lv = app.graph.level(id);
      const prev = peaks.get(id) || 0;
      const cur = Math.max(lv, prev * 0.92);
      peaks.set(id, cur);
      const { ctx, w, h: H } = fitCanvas(c);
      ctx.clearRect(0, 0, w, H);
      const db = cur > 0.0001 ? 20 * Math.log10(cur) : -60;
      const hh = Math.max(0, Math.min(1, (db + 54) / 60)) * H;
      ctx.fillStyle = db > 0 ? '#ff5d6c' : db > -8 ? '#ffd24c' : '#5fd38d';
      ctx.fillRect(0, H - hh, w, hh);
    }
  }

  return { render, tick, select(track, fx) { sel.track = track; sel.fx = fx || null; } };
}
