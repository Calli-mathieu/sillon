// Exécution, côté interface, des outils appelés par l'assistant.

import { summarize } from '../../core/commands.js';
import { analyzeMix, setLoudness } from './audio/analyze.js';

const INTERNAL = new Set(['add_sample']);
const LABELS = {
  add_channel: 'Ajout d\'un son', set_notes: 'Écriture des notes', add_notes: 'Écriture des notes', set_steps: 'Programmation du rythme',
  add_pattern: 'Création d\'un pattern', add_clip: 'Agencement du morceau', add_effect: 'Ajout d\'effets', update_effect: 'Réglage des effets',
  update_channel: 'Réglage des sons', set_bpm: 'Réglage du tempo', add_mixer_track: 'Mixage', update_mixer_track: 'Mixage',
};

export function makeToolExecutor(app) {
  const special = {
    play(cmd) { if (cmd.from !== undefined) app.transport.startPos = Math.max(0, Number(cmd.from) || 0); app.transport.play(); return { playing: true }; },
    stop() { app.stop(false); return { playing: false }; },
    normalize_sample(cmd) { return app.normalize(cmd.sample, true); },
    load_kit(cmd) { app.chatStatus('Chargement du kit…'); return app.loadKit(cmd.kit ?? cmd.name, cmd.sounds); },
    set_loudness(cmd) { app.chatStatus('Réglage du volume final…'); return setLoudness(app, { target: cmd.target, ceiling: cmd.ceiling }); },
  };

  return async function exec(name, input) {
    if (name === 'get_state') return summarize(app.store.project, input || {});
    if (name === 'analyze_mix') {
      app.chatStatus('Écoute et mesure du mix…');
      return analyzeMix(app.store.project, app.samples, { scope: input && input.scope, detail: !(input && input.detail === false) });
    }
    if (name !== 'run_commands') throw new Error(`Outil inconnu : ${name}`);
    const commands = input && input.commands;
    if (!Array.isArray(commands)) throw new Error('run_commands attend { commands: [...] }');
    const results = [];
    for (const cmd of commands) {
      try {
        if (!cmd || typeof cmd.type !== 'string') throw new Error('Chaque commande doit avoir un champ "type"');
        if (INTERNAL.has(cmd.type)) throw new Error(`La commande ${cmd.type} n'est pas disponible : seuls l'import et l'enregistrement par l'utilisateur créent des samples.`);
        if (LABELS[cmd.type]) app.chatStatus(`${LABELS[cmd.type]}…`);
        const r = special[cmd.type] ? await special[cmd.type](cmd) : app.store.dispatch(cmd);
        results.push({ ok: true, ...r });
      } catch (e) {
        results.push({ ok: false, type: cmd && cmd.type, error: String(e.message || e) });
      }
    }
    return { results };
  };
}
