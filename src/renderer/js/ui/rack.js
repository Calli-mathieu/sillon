// Rack de canaux : séquenceur pas-à-pas, un canal par son.

import { h, clear, fill, menu, prompt, slider, select } from '../dom.js';
import { stepsPerBar, DRUM_KINDS, DRUM_LABELS, SYNTH_PRESET_LABELS } from '../../../core/model.js';

export { basePitch as defaultPitch } from '../../../core/commands.js';
import { basePitch as defaultPitch } from '../../../core/commands.js';

export function mountRack(el, app) {
  const playhead = h('div', { class: 'playhead' });
  let stepsLeft = 0;

  function channelMenu(e, c) {
    e.preventDefault();
    menu(e.clientX, e.clientY, [
      ['Ouvrir dans le piano roll', () => app.selectChannel(c.id, 'piano')],
      ['Régler le son', () => app.selectChannel(c.id, 'sound')],
      ['Renommer…', async () => { const name = await prompt('Renommer le canal', c.name); if (name) app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, name })); }],
      ['Dupliquer', () => app.run(() => app.store.dispatch({ type: 'duplicate_channel', channel: c.id, withNotes: true }))],
      ['Créer une piste de mixage dédiée', () => app.run(() => app.store.dispatch({ type: 'add_mixer_track', name: c.name, channels: [c.id] }))],
      ['Effacer ses notes dans ce pattern', () => app.run(() => app.store.dispatch({ type: 'clear_notes', channel: c.id }))],
      '-',
      ['Supprimer le canal', () => app.run(() => app.store.dispatch({ type: 'remove_channel', channel: c.id }))],
    ]);
  }

  function addMenu(e) {
    const add = (args) => () => app.run(() => { const r = app.store.dispatch({ type: 'add_channel', ...args }); app.selectChannel(r.id); });
    const r = e.target.getBoundingClientRect();
    menu(r.left, r.top - 8, [
      { label: 'Batterie' }, ...DRUM_KINDS.map((k) => [DRUM_LABELS[k], add({ instrument: 'drum', kind: k })]),
      { label: 'Basses et synthés' }, ['808', add({ instrument: 'bass808' })],
      ...Object.entries(SYNTH_PRESET_LABELS).map(([k, label]) => [label, add({ instrument: 'synth', preset: k })]),
      app.store.project.samples.length ? { label: 'Vos samples' } : null,
      ...app.store.project.samples.map((s) => [s.name, add({ sample: s.id })]),
    ]).style.transform = 'translateY(-100%)';
  }

  function render() {
    const p = app.store.project;
    const pt = p.patterns.find((x) => x.id === p.currentPatternId);
    const spb = stepsPerBar(p);
    const box = h('div', { class: 'rack' });
    if (!pt) {
      box.append(h('div', { class: 'empty' }, 'Aucun pattern. ', h('button', { class: 'btn small', onclick: () => app.run(() => app.store.dispatch({ type: 'add_pattern' })) }, 'Créer un pattern')));
      fill(el, box);
      return;
    }
    const mixOpts = p.mixer.tracks.map((t) => [t.id, t.name]);
    for (const c of p.channels) {
      const notes = pt.notes[c.id] || [];
      const on = new Set(notes.map((n) => Math.floor(n.start + 1e-6)));
      const steps = h('div', { class: 'steps' });
      for (let s = 0; s < pt.length; s++) {
        steps.append(h('button', {
          class: `step${Math.floor(s / 4) % 2 ? ' alt' : ''}${s && s % spb === 0 ? ' gap' : ''}${on.has(s) ? ' on' : ''}`,
          style: on.has(s) ? { background: c.color } : null,
          onpointerdown: (e) => {
            if (e.button !== 0) return;
            app.run(() => {
              const r = app.store.dispatch({ type: 'toggle_step', channel: c.id, step: s, pitch: defaultPitch(c) });
              if (r.on && !app.transport.playing) app.audition(c.id, defaultPitch(c));
            });
          },
        }));
      }
      box.append(h('div', { class: 'row', dataset: { ch: c.id } },
        h('button', { class: `dot${c.mute ? ' off' : ''}`, title: c.mute ? 'Réactiver' : 'Couper le son', onclick: () => app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, mute: !c.mute })) }),
        h('button', { class: `solo${c.solo ? ' on' : ''}`, title: 'Solo', onclick: () => app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, solo: !c.solo })) }, 'S'),
        h('button', {
          class: `btn small cname${app.view.channelId === c.id ? ' sel' : ''}`, style: { borderLeftColor: c.color },
          title: `${c.name} — clic : écouter et sélectionner · double-clic : piano roll · clic droit : options`,
          onclick: () => { app.selectChannel(c.id); app.audition(c.id, defaultPitch(c)); },
          ondblclick: () => app.selectChannel(c.id, 'piano'),
          oncontextmenu: (e) => channelMenu(e, c),
          ondragover: (e) => { if (c.type === 'sampler' && e.dataTransfer.types.includes('text/sample-id')) e.preventDefault(); },
          ondrop: (e) => { const id = e.dataTransfer.getData('text/sample-id'); if (id) { e.preventDefault(); e.stopPropagation(); app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, params: { sampleId: id } })); } },
        }, c.name),
        slider({ value: c.volume, min: 0, max: 1.5, step: 0.01, title: 'Volume', reset: 0.8, onInput: (v) => app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, volume: v }, { coalesce: `vol-${c.id}` })) }),
        slider({ value: c.pan, min: -1, max: 1, step: 0.02, title: 'Panoramique (double-clic : centre)', reset: 0, onInput: (v) => app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, pan: v }, { coalesce: `pan-${c.id}` })) }),
        select(mixOpts, c.mixerTrack, (v) => app.run(() => app.store.dispatch({ type: 'update_channel', channel: c.id, mixerTrack: v })), { title: 'Piste de mixage' }),
        steps,
      ));
    }
    box.append(h('div', { class: 'rack-foot' },
      h('button', { class: 'btn small', onclick: addMenu }, '+ Ajouter un son'),
      h('span', { class: 'dim' }, 'Longueur du pattern'),
      select([1, 2, 4, 8, 16].map((b) => [b, `${b} mesure${b > 1 ? 's' : ''}`]).concat([1, 2, 4, 8, 16].includes(pt.length / spb) ? [] : [[pt.length / spb, `${pt.length / spb} mesures`]]), pt.length / spb,
        (v) => app.run(() => app.store.dispatch({ type: 'update_pattern', pattern: pt.id, bars: Number(v) }))),
      h('span', { class: 'dim' }, p.channels.length ? '' : 'Ajoutez un son pour commencer.'),
    ), playhead);
    const scroll = el.scrollLeft, scrollT = el.scrollTop;
    fill(el, box);
    el.scrollLeft = scroll; el.scrollTop = scrollT;
    const firstSteps = box.querySelector('.steps');
    stepsLeft = firstSteps ? firstSteps.offsetLeft : 0;
    box.ondragover = (e) => { if (e.dataTransfer.types.includes('text/sample-id')) e.preventDefault(); };
    box.ondrop = (e) => { const id = e.dataTransfer.getData('text/sample-id'); if (id) { e.preventDefault(); app.run(() => { const r = app.store.dispatch({ type: 'add_channel', sample: id }); app.selectChannel(r.id); }); } };
  }

  function tick() {
    const p = app.store.project, t = app.transport;
    const show = t.playing && p.mode === 'pattern' && stepsLeft > 0;
    playhead.style.display = show ? 'block' : 'none';
    if (!show) return;
    const pos = t.position(), spb = stepsPerBar(p);
    const s = Math.floor(pos);
    playhead.style.transform = `translateX(${stepsLeft + pos * 20 + Math.floor(s / spb) * 4}px)`;
  }

  return { render, tick };
}
