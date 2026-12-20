// Panneau de l'assistant : conversation et réglages.

import { h, clear, fill, modal } from '../dom.js';
import { summarize } from '../../../core/commands.js';

const MODEL_LABELS = { 'claude-opus-5-5': 'Claude Opus 5.5 (recommandé)', 'claude-sonnet-5-5': 'Claude Sonnet 5.5 (plus rapide)', 'claude-haiku-5-5': 'Claude Haiku 5.5 (le plus rapide)', 'claude-fable-5-2': 'Claude Fable 5.2 (le plus capable)' };
const SUGGESTIONS = [
  'Fais-moi un beat trap à 150 BPM avec des 808 et des hi-hats qui roulent',
  'Ajoute une mélodie mélancolique au piano par-dessus',
  'Construis un morceau complet : intro, couplet, refrain, outro',
  'Fais-moi le mix : équilibre, nettoie et mets au bon volume',
];

export function mountChat(el, app) {
  let settings = { model: 'claude-opus-5-5', hasKey: false, connector: true, models: Object.keys(MODEL_LABELS) };
  let busy = false, current = null, working = null, finish = null;
  const msgs = h('div', { class: 'msgs' });
  const modeLabel = h('span', { class: 'mode' });
  const input = h('textarea', { placeholder: 'Demandez quelque chose… (Entrée pour envoyer)' });
  const sendBtn = h('button', { class: 'btn primary' }, 'Envoyer');
  el.append(
    h('div', { class: 'chat-head' }, h('b', {}, 'Assistant'), modeLabel,
      h('button', { class: 'btn small ghost', title: 'Nouvelle conversation', onclick: () => reset() }, 'Effacer'),
      h('button', { class: 'btn small', title: 'Réglages de l\'assistant', onclick: () => openSettings() }, 'Réglages')),
    msgs,
    h('div', { class: 'composer' }, input, sendBtn));

  const scroll = () => { msgs.scrollTop = msgs.scrollHeight; };
  const refreshMode = () => { modeLabel.textContent = `${settings.hasKey ? 'Clé API' : 'Sans clé'} · ${(MODEL_LABELS[settings.model] || settings.model).replace(/ \(.*/, '').replace('Claude ', '')}`; };

  function welcome() {
    fill(msgs, h('div', { class: 'msg bot' },
      'Bonjour ! Décrivez ce que vous voulez entendre : je crée les sons, j\'écris les notes, j\'agence le morceau et je règle le mixage. Vous pouvez reprendre la main à tout moment, et chaque intervention s\'annule d\'un clic.',
      h('div', { class: 'suggest' }, SUGGESTIONS.map((s) => h('button', { class: 'btn', onclick: () => send(s) }, s)))));
  }

  async function reset() {
    if (busy) return;
    await window.api.agentReset();
    welcome();
  }

  function setBusy(v) {
    busy = v;
    sendBtn.textContent = v ? 'Arrêter' : 'Envoyer';
    sendBtn.classList.toggle('primary', !v);
  }

  async function send(text) {
    text = (text ?? input.value).trim();
    if (!text || busy) return;
    input.value = '';
    const sug = msgs.querySelector('.suggest');
    if (sug) sug.remove();
    msgs.append(h('div', { class: 'msg user' }, text));
    current = null;
    working = h('div', { class: 'working' }, h('i'), h('span', {}, 'Réflexion…'));
    msgs.append(working);
    scroll();
    setBusy(true);
    app.store.begin();
    let res;
    try {
      const done = new Promise((resolve) => { finish = resolve; });
      await window.api.agentSend({ text, state: summarize(app.store.project) });
      res = await done;
    } catch (e) {
      res = { ok: false, error: String(e.message || e) };
    }
    finish = null;
    const count = app.store.end();
    working.remove();
    setBusy(false);
    if (count) {
      const undoBtn = h('button', { class: 'btn small', onclick: () => { if (app.store.undo()) { undoBtn.disabled = true; undoBtn.textContent = 'Annulé'; } } }, 'Annuler ces changements');
      const target = current || msgs.appendChild(h('div', { class: 'msg bot' }));
      target.append(h('div', { class: 'acts' }, h('span', { class: 'ok' }, `✓ ${count} modification${count > 1 ? 's' : ''}`), undoBtn));
    }
    if (!res.ok && !res.aborted) {
      const err = h('div', { class: 'msg err' }, res.error);
      if (/réglages|clé API/i.test(res.error)) err.append(h('div', { class: 'acts' }, h('button', { class: 'btn small', onclick: () => openSettings() }, 'Ouvrir les réglages')));
      msgs.append(err);
    } else if (res.aborted) msgs.append(h('div', { class: 'working' }, 'Interrompu.'));
    scroll();
    input.focus();
  }

  window.api.onAgentEvent((ev) => {
    if (!busy) return;
    if (ev.type === 'done') { if (finish) finish(ev); return; }
    if (ev.type === 'text') {
      if (!current) { current = h('div', { class: 'msg bot' }); msgs.insertBefore(current, working); }
      current.append(ev.text);
      working.lastChild.textContent = 'Rédaction…';
    } else if (ev.type === 'step') {
      // Un nouveau message commence après un appel d'outil.
      if (current && current.textContent.trim()) current = null;
      working.lastChild.textContent = 'Réflexion…';
    } else if (ev.type === 'tool') {
      working.lastChild.textContent = ev.label;
    }
    scroll();
  });

  sendBtn.addEventListener('click', () => (busy ? window.api.agentStop() : send()));
  input.addEventListener('keydown', (e) => { if (e.key === 'Enter' && !e.shiftKey) { e.preventDefault(); send(); } });

  function external(count) {
    if (!count) return;
    const undoBtn = h('button', { class: 'btn small', onclick: () => { if (app.store.undo()) { undoBtn.disabled = true; undoBtn.textContent = 'Annulé'; } } }, 'Annuler');
    // Un seul bouton reste actif : l'annulation défait toujours la dernière modification.
    for (const old of msgs.querySelectorAll('.ext button')) old.remove();
    msgs.append(h('div', { class: 'working ext' }, h('span', { class: 'ok' }, `Votre Claude (connecteur) · ✓ ${count} modification${count > 1 ? 's' : ''}`), undoBtn));
    scroll();
  }

  function openSettings() {
    modal((box, close) => {
      const key = h('input', { type: 'password', placeholder: settings.hasKey ? 'Clé enregistrée — laissez vide pour la conserver' : 'sk-ant-…', autocomplete: 'off' });
      const model = h('select', {}, settings.models.map((m) => h('option', { value: m, selected: m === settings.model }, MODEL_LABELS[m] || m)));
      const connector = h('input', { type: 'checkbox', checked: settings.connector });
      const copy = (label, make) => h('button', { class: 'btn small', onclick: async () => {
        try { await window.api.copyText(make(await window.api.mcpInfo())); app.toast('Copié.'); } catch (e) { app.error(e); }
      } }, label);
      const quote = (x) => `"${x.replace(/(["\\$`])/g, '\\$1')}"`;
      box.append(h('h3', {}, 'Réglages de l\'assistant'),
        h('b', {}, 'Assistant intégré (clé API)'),
        h('p', {}, 'Pour discuter ici, dans Sillon. Collez une clé API Anthropic (créée sur platform.claude.com) : l\'usage est facturé sur votre compte développeur. La clé est chiffrée dans le trousseau du système et ne quitte cet ordinateur que pour appeler l\'API Claude.'),
        key,
        settings.hasKey ? h('button', { class: 'btn small danger', style: { marginTop: '6px' }, onclick: async () => { settings = await window.api.setSettings({ apiKey: '' }); refreshMode(); close(); app.toast('Clé API supprimée.'); } }, 'Supprimer la clé enregistrée') : '',
        h('p', { style: { marginTop: '10px' } }, 'Modèle'), model,
        h('hr'),
        h('b', {}, 'Brancher mon Claude (connecteur MCP)'),
        h('p', {}, 'Pour piloter Sillon depuis votre propre app Claude (Claude Desktop, Claude Code ou tout client MCP), avec votre compte à vous. La conversation se passe alors dans Claude, et les changements apparaissent ici en direct.'),
        h('label', { class: 'check' }, connector, ' Autoriser un Claude de cet ordinateur à piloter Sillon'),
        h('div', { class: 'acts' },
          copy('Copier la configuration pour Claude Desktop', (i) => JSON.stringify({ mcpServers: { sillon: { command: i.command, args: i.args, env: i.env } } }, null, 2)),
          copy('Copier la commande pour Claude Code', (i) => `claude mcp add sillon ${Object.entries(i.env).map(([k, v]) => `-e ${k}=${v}`).join(' ')} -- ${[i.command, ...i.args].map(quote).join(' ')}`)),
        h('p', {}, h('small', {}, 'Claude Desktop : Réglages → Développeur → Modifier la configuration, collez puis redémarrez Claude. Claude Code : collez la commande dans un terminal. Sillon doit être ouvert pendant que Claude travaille.')),
        h('div', { class: 'foot' },
          h('button', { class: 'btn', onclick: close }, 'Annuler'),
          h('button', { class: 'btn primary', onclick: async () => {
            try {
              const patch = { model: model.value, connector: connector.checked };
              if (key.value.trim()) patch.apiKey = key.value;
              settings = await window.api.setSettings(patch);
              refreshMode();
              close();
            } catch (e) { app.error(e); }
          } }, 'Enregistrer')));
    });
  }

  window.api.getSettings().then((s) => { settings = s; refreshMode(); });
  refreshMode();
  welcome();

  return { render() {}, external, setStatus(label) { if (busy && working) { working.lastChild.textContent = label; } }, focus() { input.focus(); } };
}
