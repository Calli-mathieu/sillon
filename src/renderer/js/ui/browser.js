// Navigateur : instruments intégrés et samples de l'utilisateur.

import { h, clear, fill, menu, prompt, modal, toast } from '../dom.js';
import { DRUM_KINDS, DRUM_LABELS, SYNTH_PRESET_LABELS } from '../../../core/model.js';
import { sampleEditor } from './sound.js';

export function mountBrowser(el, app) {
  const add = (args) => app.run(() => {
    const r = app.store.dispatch({ type: 'add_channel', ...args });
    app.selectChannel(r.id, 'rack');
  });

  function sampleMenu(e, s) {
    e.preventDefault();
    menu(e.clientX, e.clientY, [
      ['Créer un instrument (jouer en mélodie)', () => add({ sample: s.id })],
      ['Placer dans la playlist', () => app.run(() => { app.store.dispatch({ type: 'add_clip', sample: s.id, start: Math.round(app.transport.startPos) }); app.setMode('song'); })],
      ['Modifier (découpe, inversion, volume)…', () => openEditor(s.id)],
      ['Renommer…', async () => { const name = await prompt('Renommer le sample', s.name); if (name) app.run(() => app.store.dispatch({ type: 'update_sample', sample: s.id, name })); }],
      ['Afficher dans le Finder', () => window.api.reveal(s.path)],
      '-',
      ['Retirer du morceau', () => app.run(() => app.store.dispatch({ type: 'remove_sample', sample: s.id }))],
    ]);
  }

  function openEditor(id) {
    modal((box, close) => {
      box.style.width = '560px';
      const body = h('div');
      const draw = () => {
        const s = app.store.project.samples.find((x) => x.id === id);
        if (!s) return close();
        fill(body, h('h3', {}, s.name), sampleEditor(app, s, draw));
      };
      draw();
      box.append(body, h('div', { class: 'foot' }, h('button', { class: 'btn primary', onclick: close }, 'Fermer')));
    });
  }

  function render() {
    const p = app.store.project;
    fill(el, 
      h('div', { class: 'section-title' }, 'Sons intégrés'),
      h('div', { class: 'b-group' },
        h('div', { class: 'b-sub' }, 'Batterie'),
        h('div', { class: 'chips' }, DRUM_KINDS.map((k) => h('button', { class: 'chip', title: 'Ajouter ce son au rack', onclick: () => add({ instrument: 'drum', kind: k }) }, DRUM_LABELS[k]))),
        h('div', { class: 'b-sub' }, 'Basses'),
        h('div', { class: 'chips' },
          h('button', { class: 'chip', onclick: () => add({ instrument: 'bass808' }) }, '808'),
          h('button', { class: 'chip', onclick: () => add({ instrument: 'synth', preset: 'bass' }) }, 'Basse synthé')),
        h('div', { class: 'b-sub' }, 'Synthés'),
        h('div', { class: 'chips' }, Object.entries(SYNTH_PRESET_LABELS).filter(([k]) => k !== 'bass').map(([k, label]) => h('button', { class: 'chip', onclick: () => add({ instrument: 'synth', preset: k }) }, label)))),
      app.kits.length ? h('div', { class: 'section-title' }, 'Kits de batterie') : null,
      app.kits.length ? h('div', { class: 'b-group' }, app.kits.map((k) => h('button', {
        class: 'kit', title: `${k.description}\n\nSons : ${k.sounds.map((x) => x.name).join(', ')}\n\nCliquez pour ajouter tout le kit au rack.`,
        onclick: async () => { try { const r = await app.loadKit(k.id); app.setTab('rack'); toast(`Kit ${r.kit} ajouté : ${r.channels.length} sons dans le rack.`); } catch (e) { app.error(e); } },
      }, h('b', {}, k.name), h('span', {}, k.style), h('i', {}, `${k.sounds.length} sons`)))) : null,
      h('div', { class: 'section-title' }, 'Samples et enregistrements',
        h('button', { class: 'btn small', title: 'Importer des fichiers audio (⌘I)', onclick: () => app.importDialog() }, 'Importer')),
      h('div', { class: 'b-group' },
        p.samples.length ? p.samples.map((s) => h('div', {
          class: 'sample', draggable: true, title: `${s.name}\nGlissez vers la playlist ou le rack · clic droit pour plus d'options`,
          ondragstart: (e) => { e.dataTransfer.setData('text/sample-id', s.id); e.dataTransfer.effectAllowed = 'copy'; },
          oncontextmenu: (e) => sampleMenu(e, s),
          ondblclick: async () => { const name = await prompt('Renommer le sample', s.name); if (name) app.run(() => app.store.dispatch({ type: 'update_sample', sample: s.id, name })); },
        },
          h('button', { class: 'pv', title: 'Écouter', onclick: (e) => { e.stopPropagation(); app.preview(s); } }, '▶'),
          h('span', { class: 'name' }, s.name),
          s.recorded ? h('span', { class: 'tag', title: 'Enregistrement' }, '●') : null,
          h('span', { class: 'dur' }, `${s.duration.toFixed(1)} s`),
        )) : h('div', { class: 'empty' }, 'Glissez des fichiers audio ici, ou enregistrez avec le bouton ●. Donnez-leur des noms parlants : l\'assistant les retrouve par leur nom.')),
    );
  }

  return { render };
}
