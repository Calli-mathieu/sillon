// Barre du haut : fichier, transport, tempo, tonalité, entrée audio.

import { h, clear, fill, select } from '../dom.js';
import { NOTE_NAMES, SCALE_LABELS, stepsPerBar } from '../../../core/model.js';

export function mountTopbar(el, app) {
  let devices = [];
  const refreshDevices = async () => { devices = await app.recorder.devices(); render(); };
  navigator.mediaDevices.addEventListener('devicechange', refreshDevices);
  refreshDevices();

  function render() {
    const p = app.store.project, t = app.transport;
    const cmd = (c, opts) => { try { app.store.dispatch(c, opts); } catch (e) { app.error(e); } };
    fill(el, 
      h('div', { class: 'logo' }, 'Sillon'),
      h('input', { class: 'projname', type: 'text', value: p.name, title: 'Nom du morceau', onchange: (e) => cmd({ type: 'rename_project', name: e.target.value }) }),
      h('button', { class: 'btn icon ghost', title: 'Annuler (⌘Z)', disabled: !app.store.undoStack.length, onclick: () => app.store.undo() }, '↶'),
      h('button', { class: 'btn icon ghost', title: 'Rétablir (⇧⌘Z)', disabled: !app.store.redoStack.length, onclick: () => app.store.redo() }, '↷'),
      h('div', { class: 'sep' }),
      h('button', { class: `btn icon play${t.playing ? ' on' : ''}`, title: 'Lecture / pause (Espace)', onclick: () => app.togglePlay() }, t.playing ? '❚❚' : '▶'),
      h('button', { class: 'btn icon', title: 'Stop et retour au début', onclick: () => app.stop(true) }, '■'),
      h('button', { class: `btn icon rec${app.recorder.active ? ' on' : ''}`, title: 'Enregistrer depuis l\'entrée audio (R)', onclick: () => app.toggleRecord() }, '●'),
      h('div', { class: 'seg', title: 'Pattern : boucle le pattern sélectionné. Morceau : joue la playlist.' },
        h('button', { class: p.mode === 'pattern' ? 'on' : '', onclick: () => app.setMode('pattern') }, 'Pattern'),
        h('button', { class: p.mode === 'song' ? 'on' : '', onclick: () => app.setMode('song') }, 'Morceau')),
      h('div', { class: 'pos', id: 'pos', title: 'Mesure : temps' }, '1 : 1'),
      h('div', { class: 'sep' }),
      h('label', { class: 'field' }, 'BPM', h('input', { type: 'number', min: 40, max: 300, step: 1, value: p.bpm, onchange: (e) => cmd({ type: 'set_bpm', bpm: Number(e.target.value) || p.bpm }) })),
      h('label', { class: 'field', title: 'Tonalité : les notes de la gamme sont mises en évidence dans le piano roll' }, 'Tonalité',
        select(NOTE_NAMES.map((n, i) => [i, n]), p.key.root, (v) => cmd({ type: 'set_key', root: Number(v) })),
        select(Object.entries(SCALE_LABELS), p.key.scale, (v) => cmd({ type: 'set_key', scale: v }))),
      h('button', { class: `btn small${t.metronome ? ' on' : ''}`, title: 'Métronome', onclick: () => { t.metronome = !t.metronome; render(); } }, 'Métronome'),
      h('div', { class: 'spacer' }),
      h('label', { class: 'field', title: 'Entrée utilisée pour enregistrer (carte son, micro)' }, 'Entrée',
        select([['', 'Par défaut'], ...devices.map((d, i) => [d.deviceId, d.label || `Entrée ${i + 1}`])], app.recorder.deviceId, (v) => app.recorder.setDevice(v), { style: { maxWidth: '150px' } })),
      h('div', { class: 'inlevel', title: 'Niveau d\'entrée pendant l\'enregistrement' }, h('i', { id: 'inlevel' })),
    );
  }

  function tick() {
    const p = app.store.project;
    const pos = app.transport.position();
    const spb = stepsPerBar(p);
    const posEl = document.getElementById('pos');
    if (posEl) posEl.textContent = `${Math.floor(pos / spb) + 1} : ${Math.floor((pos % spb) / 4) + 1}`;
    const lv = document.getElementById('inlevel');
    if (lv) lv.style.width = `${Math.min(100, app.recorder.level * 140)}%`;
  }

  return { render, tick };
}
