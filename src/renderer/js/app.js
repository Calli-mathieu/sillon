// Assemblage de l'application : moteur audio, état, panneaux et actions globales.

import { starterProject } from '../../core/commands.js';
import { stepSeconds, createProject } from '../../core/model.js';
import { Store } from './store.js';
import { AudioGraph } from './audio/graph.js';
import { Transport } from './audio/transport.js';
import { SampleStore } from './audio/samples.js';
import { Recorder } from './audio/recorder.js';
import { renderProject } from './audio/render.js';
import { encodeWav } from './audio/wav.js';
import { h, ui, toast, prompt, clear, fill } from './dom.js';
import { mountTopbar } from './ui/topbar.js';
import { mountBrowser } from './ui/browser.js';
import { mountPlaylist } from './ui/playlist.js';
import { mountRack } from './ui/rack.js';
import { mountPianoRoll } from './ui/pianoroll.js';
import { mountMixer } from './ui/mixer.js';
import { mountSound } from './ui/sound.js';
import { mountChat } from './ui/chat.js';
import { makeToolExecutor } from './agent-tools.js';

const $ = (id) => document.getElementById(id);
const AUDIO_RE = /\.(wav|mp3|aiff?|flac|ogg|m4a|aac|opus|webm)$/i;
const TABS = [['rack', 'Canaux'], ['piano', 'Piano roll'], ['mixer', 'Mixeur'], ['sound', 'Son']];
const KEYMAP = { KeyA: 0, KeyW: 1, KeyS: 2, KeyE: 3, KeyD: 4, KeyF: 5, KeyT: 6, KeyG: 7, KeyY: 8, KeyH: 9, KeyU: 10, KeyJ: 11, KeyK: 12, KeyO: 13, KeyL: 14 };

const ctx = new AudioContext({ latencyHint: 'interactive' });
const samples = new SampleStore(ctx);
const graph = new AudioGraph(ctx, samples);
const store = new Store(starterProject());
store.savedRev = store.rev;
const transport = new Transport(graph, () => store.project);
const recorder = new Recorder(ctx);

const app = {
  store, graph, transport, samples, recorder,
  view: { tab: 'rack', channelId: store.project.channels[0] ? store.project.channels[0].id : null },
  filePath: null,
  recInfo: null,

  toast,
  error(e) { toast(String((e && e.message) || e), true); },
  /** Exécute une action utilisateur ; les erreurs s'affichent sans casser l'interface. */
  run(fn) { try { return fn(); } catch (e) { app.error(e); return undefined; } },
  dragging: () => ui.dragging,

  setTab(tab) { app.view.tab = tab; renderTabs(); panels[tab].render(); },
  selectChannel(id, tab) { app.view.channelId = id; if (tab) app.view.tab = tab; store.emit(); renderTabs(); },
  setMode(mode) { app.run(() => store.dispatch({ type: 'set_mode', mode })); if (transport.playing) transport.play(mode === 'song' ? transport.startPos : 0); },

  async togglePlay() { await transport.toggle(); },
  stop(rewind) {
    if (recorder.active) return app.toggleRecord();
    transport.stop();
    if (rewind) { transport.startPos = 0; playlist.scrollToStart(); store.emit(); }
  },

  /** Joue une note brève sur un canal (écoute immédiate). */
  audition(channelId, pitch, dur = 0.35) {
    if (ctx.state !== 'running') ctx.resume();
    graph.playNote(channelId, pitch, 0.85, ctx.currentTime + 0.005, dur);
  },
  preview(sample) { if (ctx.state !== 'running') ctx.resume(); graph.preview(sample); },

  normalize(ref, strict) {
    const s = store.project.samples.find((x) => x.id === ref) || store.project.samples.find((x) => x.name.toLowerCase() === String(ref).toLowerCase());
    const entry = s && samples.get(s.id);
    if (!s || !entry || !entry.buffer) { const e = new Error(`Sample introuvable ou non chargé : ${ref}`); if (strict) throw e; return app.error(e); }
    const peak = entry.peak();
    const gain = peak > 0.0001 ? Math.min(8, 0.98 / peak) : 1;
    store.dispatch({ type: 'update_sample', sample: s.id, gain: Math.round(gain * 100) / 100 });
    return { gain };
  },

  // ----- Samples -----

  async importPaths(paths, place) {
    let n = 0, firstId = null;
    for (const path of paths) {
      if (!AUDIO_RE.test(path)) continue;
      try {
        const buffer = await samples.decode(await window.api.readFile(path));
        const name = path.split(/[\\/]/).pop().replace(/\.[^.]+$/, '');
        const r = store.dispatch({ type: 'add_sample', name, path, duration: buffer.duration });
        samples.put(r.id, buffer);
        firstId ||= r.id;
        n++;
      } catch (e) {
        app.error(new Error(`Impossible de lire « ${path.split(/[\\/]/).pop()} » : format non pris en charge.`));
      }
    }
    if (n) toast(`${n} sample${n > 1 ? 's importés' : ' importé'}.`);
    if (firstId && place) app.run(() => store.dispatch({ type: 'add_clip', sample: firstId, ...place }));
    store.emit();
  },
  // ----- Kits de batterie livrés -----

  kits: [],
  /** Charge un kit (ou certains de ses sons) : importe les samples et crée un canal par son. */
  async loadKit(ref, only) {
    const norm = (x) => String(x).normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase().trim();
    const kit = app.kits.find((k) => norm(k.id) === norm(ref) || norm(k.name) === norm(ref)) || app.kits.find((k) => norm(k.style).includes(norm(ref)) || norm(ref).includes(norm(k.name)));
    if (!kit) throw new Error(`Kit inconnu : ${ref}. Kits : ${app.kits.map((k) => `${k.name} (${k.style})`).join(', ')}`);
    let sounds = kit.sounds;
    if (Array.isArray(only) && only.length) {
      const want = only.map(norm);
      sounds = kit.sounds.filter((x) => want.some((w) => norm(x.name) === w || norm(x.name).startsWith(w)));
      if (!sounds.length) throw new Error(`Aucun de ces sons dans le kit ${kit.name}. Sons : ${kit.sounds.map((x) => x.name).join(', ')}`);
    }
    // Lecture des fichiers avant toute modification du projet.
    const loaded = [];
    for (const snd of sounds) {
      const path = `kit:${kit.id}/${snd.file}`;
      const existing = store.project.samples.find((x) => x.path === path);
      loaded.push({ snd, path, existing, buffer: existing ? null : await samples.decode(await window.api.readFile(path)) });
    }
    const own = !store.group;
    if (own) store.begin();
    const channels = [];
    try {
      for (const { snd, path, existing, buffer } of loaded) {
        const name = `${snd.name} ${kit.name}`;
        let sampleId = existing && existing.id;
        if (!sampleId) { sampleId = store.dispatch({ type: 'add_sample', name, path, duration: buffer.duration }).id; samples.put(sampleId, buffer); }
        let c = store.project.channels.find((x) => x.type === 'sampler' && x.params.sampleId === sampleId);
        if (!c) {
          const params = { rootNote: snd.rootNote ?? 60 };
          if (snd.oneShot !== undefined) params.oneShot = snd.oneShot;
          if (snd.release !== undefined) params.release = snd.release;
          c = store.dispatch({ type: 'add_channel', instrument: 'sampler', sample: sampleId, name, params });
        }
        channels.push({ id: c.id, name: c.name || name, melodic: snd.melodic || undefined, rootNote: snd.melodic ? snd.rootNote : undefined });
      }
    } finally { if (own) store.end(); }
    store.emit();
    return { kit: kit.name, style: kit.style, channels };
  },

  async importDialog() { const paths = await window.api.pickSamples(); if (paths.length) await app.importPaths(paths); },

  // ----- Enregistrement -----

  async toggleRecord() {
    if (!recorder.active) {
      try {
        await ctx.resume();
        await recorder.start();
      } catch (e) { return app.error(e); }
      transport.recording = true;
      await transport.play(store.project.mode === 'song' ? transport.startPos : 0);
      app.recInfo = { mode: store.project.mode, startPos: transport.playStartPos, startTime: transport.playStartTime, bpm: store.project.bpm };
      store.emit();
      return;
    }
    const data = recorder.stop();
    transport.stop();
    transport.recording = false;
    store.emit();
    if (!data || data.channels[0].length < ctx.sampleRate * 0.1) return toast('Enregistrement trop court, ignoré.');
    const n = store.project.samples.filter((s) => s.recorded).length + 1;
    const name = (await prompt('Nom de l\'enregistrement', `Enregistrement ${n}`)) || `Enregistrement ${n}`;
    try {
      const path = await window.api.saveRecording(name, encodeWav(data.channels, data.sampleRate));
      const buffer = ctx.createBuffer(data.channels.length, data.channels[0].length, data.sampleRate);
      data.channels.forEach((c, i) => buffer.copyToChannel(c, i));
      const r = store.dispatch({ type: 'add_sample', name, path, duration: buffer.duration, recorded: true });
      samples.put(r.id, buffer);
      const info = app.recInfo;
      if (info && info.mode === 'song') {
        // Compense la latence : ce qui est capté a été joué en écoutant un son émis un peu plus tôt.
        const latency = (ctx.outputLatency || 0) + (ctx.baseLatency || 0);
        const pos = info.startPos + (data.startTime - info.startTime - latency) / stepSeconds(info.bpm);
        store.dispatch({ type: 'add_clip', sample: r.id, start: Math.max(0, Math.round(pos * 100) / 100), offset: Math.max(0, -pos) });
        toast(`« ${name} » enregistré et placé dans la playlist.`);
      } else toast(`« ${name} » enregistré. Il est dans vos samples, à gauche.`);
    } catch (e) { app.error(e); }
  },

  // ----- Fichiers -----

  async confirmDiscard() {
    if (!store.dirty) return true;
    return window.api.confirm('Le morceau contient des modifications non enregistrées.', 'Elles seront perdues.', 'Continuer sans enregistrer');
  },
  async newProject() {
    if (!(await app.confirmDiscard())) return;
    transport.stop();
    samples.clear();
    store.load(starterProject());
    app.filePath = null;
    app.view.channelId = store.project.channels[0].id;
    window.api.agentReset();
  },
  async save(saveAs) {
    const path = await window.api.saveProject(JSON.stringify(store.project, null, 1), saveAs ? null : app.filePath, store.project.name);
    if (!path) return;
    app.filePath = path;
    store.markSaved();
    toast('Morceau enregistré.');
  },
  async open() {
    if (!(await app.confirmDiscard())) return;
    const r = await window.api.openProject();
    if (!r) return;
    try {
      const data = JSON.parse(r.json);
      if (!data || !Array.isArray(data.channels) || !Array.isArray(data.patterns) || !data.mixer) throw new Error('format');
      const project = { ...createProject(), ...data };
      transport.stop();
      samples.clear();
      store.load(project);
      app.filePath = r.path;
      app.view.channelId = project.channels[0] ? project.channels[0].id : null;
      window.api.agentReset();
      const missing = await samples.loadMissing(project);
      if (missing.length) app.error(new Error(`Fichiers audio introuvables : ${missing.join(', ')}`));
      store.emit();
    } catch (e) { app.error(new Error('Ce fichier n\'est pas un morceau Sillon valide.')); }
  },
  async exportWav() {
    toast('Export en cours…');
    try {
      const mode = store.project.playlist.clips.length ? 'song' : 'pattern';
      const wav = await renderProject(store.project, samples, { mode });
      const path = await window.api.exportWav(store.project.name, wav);
      if (path) { toast(mode === 'song' ? 'Morceau exporté en WAV.' : 'Pattern exporté en WAV (la playlist est vide).'); window.api.reveal(path); }
    } catch (e) { app.error(e); }
  },
};

// ----- Panneaux -----

const topbar = mountTopbar($('topbar'), app);
const browser = mountBrowser($('browser'), app);
const playlist = mountPlaylist($('playlist'), app);
const panels = {
  rack: mountRack($('tab-rack'), app),
  piano: mountPianoRoll($('tab-piano'), app),
  mixer: mountMixer($('tab-mixer'), app),
  sound: mountSound($('tab-sound'), app),
};
const chat = mountChat($('chat'), app);
app.chatStatus = (label) => chat.setStatus(label);
const execTool = makeToolExecutor(app);
window.api.onAgentTool(async (name, input, external) => {
  if (!external) return execTool(name, input);
  // Appel d'un Claude extérieur (connecteur MCP) : chaque appel s'annule d'un seul geste.
  const own = !store.group;
  if (own) store.begin();
  try { return await execTool(name, input); }
  finally { if (own) chat.external(store.end()); }
});

function renderTabs() {
  const p = store.project;
  const pt = p.patterns.find((x) => x.id === p.currentPatternId);
  fill($('tabs'), 
    TABS.map(([id, label]) => h('button', { class: app.view.tab === id ? 'on' : '', onclick: () => app.setTab(id) }, label)),
    h('span', { class: 'info' }, pt ? `Pattern en cours : ${pt.name}` : ''));
  for (const [id] of TABS) $(`tab-${id}`).classList.toggle('on', app.view.tab === id);
}

let pending = false;
function renderAll() {
  graph.sync(store.project);
  if (!store.project.channels.some((c) => c.id === app.view.channelId)) app.view.channelId = store.project.channels[0] ? store.project.channels[0].id : null;
  window.api.setDirty(store.dirty);
  document.title = `${store.project.name}${store.dirty ? ' •' : ''} — Sillon`;
  if (ui.dragging) {
    // Pendant un glissement, on ne reconstruit pas les contrôles (le geste serait interrompu).
    pending = true;
    playlist.draw();
    if (app.view.tab === 'piano') panels.piano.draw();
    return;
  }
  pending = false;
  topbar.render();
  browser.render();
  playlist.render();
  renderTabs();
  panels[app.view.tab].render();
}
store.on(renderAll);
transport.onstate = () => store.emit();
samples.onload = () => store.emit();
addEventListener('pointerup', () => { if (ui.dragging) { ui.dragging = false; if (pending) renderAll(); } }, true);

function frame() {
  topbar.tick();
  playlist.tick();
  panels.rack.tick();
  panels.piano.tick();
  panels.mixer.tick();
  requestAnimationFrame(frame);
}

// ----- Raccourcis clavier -----

const held = new Set();
addEventListener('keydown', (e) => {
  const typing = /^(INPUT|TEXTAREA|SELECT)$/.test(document.activeElement.tagName) && document.activeElement.type !== 'range';
  if (typing || e.metaKey || e.ctrlKey || e.altKey || document.querySelector('.overlay')) return;
  if (e.code === 'Space') { e.preventDefault(); app.togglePlay(); return; }
  if (e.code === 'KeyR') { app.toggleRecord(); return; }
  if (e.key === 'Backspace' || e.key === 'Delete') { if (playlist.deleteSelected()) e.preventDefault(); return; }
  if (e.code in KEYMAP && !e.repeat && app.view.channelId) {
    const c = store.project.channels.find((x) => x.id === app.view.channelId);
    held.add(e.code);
    app.audition(c.id, (c.type === 'bass808' ? 36 : 60) + KEYMAP[e.code], 0.4);
  }
});

// ----- Glisser-déposer de fichiers depuis le Finder -----

let dragDepth = 0;
const hasFiles = (e) => e.dataTransfer && [...e.dataTransfer.types].includes('Files');
addEventListener('dragenter', (e) => { if (hasFiles(e)) { dragDepth++; $('dropzone').classList.add('on'); } });
addEventListener('dragleave', (e) => { if (hasFiles(e) && --dragDepth <= 0) { dragDepth = 0; $('dropzone').classList.remove('on'); } });
addEventListener('dragover', (e) => { if (hasFiles(e)) e.preventDefault(); });
addEventListener('drop', (e) => {
  if (!hasFiles(e)) return;
  e.preventDefault();
  dragDepth = 0;
  $('dropzone').classList.remove('on');
  const paths = [...e.dataTransfer.files].map((f) => window.api.pathForFile(f)).filter(Boolean);
  if (!paths.some((p) => AUDIO_RE.test(p))) return app.error(new Error('Aucun fichier audio reconnu (WAV, MP3, AIFF, FLAC, OGG, M4A).'));
  app.importPaths(paths, playlist.dropTarget(e.clientX, e.clientY));
});

// ----- Menus et séparateur -----

window.api.onMenu((action) => ({
  new: app.newProject, open: app.open, save: () => app.save(false), saveAs: () => app.save(true),
  import: app.importDialog, export: app.exportWav,
  undo: () => { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) store.undo(); else document.execCommand('undo'); },
  redo: () => { if (!/^(INPUT|TEXTAREA)$/.test(document.activeElement.tagName)) store.redo(); else document.execCommand('redo'); },
}[action] || (() => {}))());

$('splitter').addEventListener('pointerdown', (e) => {
  const bottom = $('bottom'), startY = e.clientY, startH = bottom.offsetHeight;
  const move = (ev) => { bottom.style.height = `${Math.max(150, Math.min(innerHeight - 220, startH + startY - ev.clientY))}px`; };
  const up = () => { removeEventListener('pointermove', move); removeEventListener('pointerup', up); };
  addEventListener('pointermove', move);
  addEventListener('pointerup', up);
});

renderAll();
requestAnimationFrame(frame);
window.__app = app; // accès pour le débogage
window.api.listKits().then((kits) => { app.kits = kits; store.emit(); }).catch((e) => console.error('Kits indisponibles', e));
