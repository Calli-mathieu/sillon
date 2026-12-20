// Processus principal : fenêtre, fichiers, réglages et assistant.

import { app, BrowserWindow, clipboard, ipcMain, dialog, safeStorage, systemPreferences, session, Menu, shell } from 'electron';
import path from 'node:path';
import fs from 'node:fs/promises';
import { rmSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { createApiAgent } from './src/main/agent-api.mjs';
import { createMcpHost } from './src/main/mcp-host.mjs';

const here = path.dirname(fileURLToPath(import.meta.url));
const AUDIO_EXT = ['wav', 'mp3', 'aif', 'aiff', 'flac', 'ogg', 'm4a', 'aac', 'opus', 'webm'];
const MODELS = ['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-haiku-5-5', 'claude-fable-5-2'];

app.setName('Sillon');
let win = null;
let dirty = false;

const settingsFile = () => path.join(app.getPath('userData'), 'settings.json');
const libraryDir = () => path.join(app.getPath('music'), 'Sillon');

async function readSettings() {
  try { return JSON.parse(await fs.readFile(settingsFile(), 'utf8')); } catch { return {}; }
}
async function writeSettings(s) {
  await fs.mkdir(path.dirname(settingsFile()), { recursive: true });
  await fs.writeFile(settingsFile(), JSON.stringify(s, null, 2), { mode: 0o600 });
}
function publicSettings(s) {
  return { model: MODELS.includes(s.model) ? s.model : MODELS[0], hasKey: !!s.apiKeyEnc, models: MODELS, connector: s.connector !== false };
}
function decryptKey(s) {
  if (!s.apiKeyEnc || !safeStorage.isEncryptionAvailable()) return null;
  try { return safeStorage.decryptString(Buffer.from(s.apiKeyEnc, 'base64')); } catch { return null; }
}

async function uniquePath(dir, base, ext) {
  const clean = base.replace(/[/\\:*?"<>|]/g, '-').trim() || 'Sans titre';
  for (let i = 0; i < 1000; i++) {
    const p = path.join(dir, `${clean}${i ? ` ${i + 1}` : ''}.${ext}`);
    try { await fs.access(p); } catch { return p; }
  }
  return path.join(dir, `${clean}-${Date.now()}.${ext}`);
}

function createWindow() {
  win = new BrowserWindow({
    width: 1500, height: 940, minWidth: 1100, minHeight: 680,
    backgroundColor: '#15171c',
    title: 'Sillon',
    webPreferences: { preload: path.join(here, 'preload.cjs'), contextIsolation: true, nodeIntegration: false, backgroundThrottling: false },
  });
  win.loadFile(path.join(here, 'src/renderer/index.html'));
  win.webContents.setWindowOpenHandler(({ url }) => { if (/^https:\/\//.test(url)) shell.openExternal(url); return { action: 'deny' }; });
  win.webContents.on('will-navigate', (e) => e.preventDefault());
  win.on('close', (e) => {
    if (!dirty) return;
    const choice = dialog.showMessageBoxSync(win, { type: 'question', buttons: ['Quitter sans enregistrer', 'Annuler'], defaultId: 1, cancelId: 1, message: 'Le morceau contient des modifications non enregistrées.', detail: 'Voulez-vous vraiment quitter ?' });
    if (choice === 1) e.preventDefault();
  });
  win.on('closed', () => { win = null; });
}

function buildMenu() {
  const send = (action) => () => win && win.webContents.send('menu', action);
  const template = [
    ...(process.platform === 'darwin' ? [{ role: 'appMenu' }] : []),
    { label: 'Fichier', submenu: [
      { label: 'Nouveau morceau', accelerator: 'CmdOrCtrl+N', click: send('new') },
      { label: 'Ouvrir…', accelerator: 'CmdOrCtrl+O', click: send('open') },
      { type: 'separator' },
      { label: 'Enregistrer', accelerator: 'CmdOrCtrl+S', click: send('save') },
      { label: 'Enregistrer sous…', accelerator: 'CmdOrCtrl+Shift+S', click: send('saveAs') },
      { type: 'separator' },
      { label: 'Importer des samples…', accelerator: 'CmdOrCtrl+I', click: send('import') },
      { label: 'Exporter en WAV…', accelerator: 'CmdOrCtrl+E', click: send('export') },
    ] },
    { label: 'Édition', submenu: [
      { label: 'Annuler', accelerator: 'CmdOrCtrl+Z', click: send('undo') },
      { label: 'Rétablir', accelerator: 'CmdOrCtrl+Shift+Z', click: send('redo') },
      { type: 'separator' },
      { role: 'cut', label: 'Couper' }, { role: 'copy', label: 'Copier' }, { role: 'paste', label: 'Coller' }, { role: 'selectAll', label: 'Tout sélectionner' },
    ] },
    { label: 'Présentation', submenu: [{ role: 'togglefullscreen', label: 'Plein écran' }, { role: 'toggleDevTools', label: 'Outils de développement' }] },
    { role: 'windowMenu', label: 'Fenêtre' },
  ];
  Menu.setApplicationMenu(Menu.buildFromTemplate(template));
}

// ---------- Fichiers ----------

// Les sons des kits livrés sont référencés par "kit:<kit>/<fichier>" pour survivre à un déplacement de l'app.
const KITS_DIR = path.join(here, 'assets', 'kits');
function realPath(p) {
  if (typeof p !== 'string' || !p.startsWith('kit:')) return p;
  const full = path.resolve(KITS_DIR, p.slice(4));
  if (!full.startsWith(KITS_DIR + path.sep)) throw new Error('Chemin de kit invalide');
  return full;
}

// L'interface ne lit que des fichiers audio : même un fichier de morceau piégé ne peut pas faire lire autre chose.
ipcMain.handle('fs:read', async (_e, p) => {
  const full = realPath(p);
  if (typeof full !== 'string' || !AUDIO_EXT.includes(path.extname(full).slice(1).toLowerCase())) throw new Error('Seuls les fichiers audio peuvent être lus.');
  const buf = await fs.readFile(full);
  return buf.buffer.slice(buf.byteOffset, buf.byteOffset + buf.byteLength);
});

ipcMain.handle('kits:list', async () => JSON.parse(await fs.readFile(path.join(KITS_DIR, 'kits.json'), 'utf8')));

ipcMain.handle('samples:pick', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Importer des samples', properties: ['openFile', 'multiSelections'], filters: [{ name: 'Audio', extensions: AUDIO_EXT }] });
  return r.canceled ? [] : r.filePaths;
});

ipcMain.handle('recording:save', async (_e, name, data) => {
  const dir = path.join(libraryDir(), 'Enregistrements');
  await fs.mkdir(dir, { recursive: true });
  const p = await uniquePath(dir, name, 'wav');
  await fs.writeFile(p, Buffer.from(data));
  return p;
});

ipcMain.handle('project:save', async (_e, json, currentPath, name) => {
  let target = currentPath;
  if (!target) {
    const r = await dialog.showSaveDialog(win, { title: 'Enregistrer le morceau', defaultPath: path.join(libraryDir(), `${name || 'Morceau'}.sillon`), filters: [{ name: 'Morceau Sillon', extensions: ['sillon'] }] });
    if (r.canceled) return null;
    target = r.filePath;
  }
  await fs.mkdir(path.dirname(target), { recursive: true });
  await fs.writeFile(target, json);
  return target;
});

ipcMain.handle('project:open', async () => {
  const r = await dialog.showOpenDialog(win, { title: 'Ouvrir un morceau', properties: ['openFile'], defaultPath: libraryDir(), filters: [{ name: 'Morceau Sillon', extensions: ['sillon', 'cadence', 'json'] }] });
  if (r.canceled) return null;
  return { path: r.filePaths[0], json: await fs.readFile(r.filePaths[0], 'utf8') };
});

ipcMain.handle('export:wav', async (_e, name, data) => {
  const r = await dialog.showSaveDialog(win, { title: 'Exporter en WAV', defaultPath: path.join(app.getPath('music'), `${name || 'Morceau'}.wav`), filters: [{ name: 'Audio WAV', extensions: ['wav'] }] });
  if (r.canceled) return null;
  await fs.writeFile(r.filePath, Buffer.from(data));
  return r.filePath;
});

ipcMain.handle('clipboard:write', (_e, text) => clipboard.writeText(String(text)));
ipcMain.handle('reveal', (_e, p) => shell.showItemInFolder(realPath(p)));
ipcMain.on('dirty', (_e, v) => { dirty = !!v; if (win && process.platform === 'darwin') win.setDocumentEdited(dirty); });
ipcMain.handle('confirm', (_e, message, detail, ok) => dialog.showMessageBoxSync(win, { type: 'question', buttons: [ok || 'Continuer', 'Annuler'], defaultId: 0, cancelId: 1, message, detail }) === 0);

ipcMain.handle('mic:access', async () => {
  if (process.platform !== 'darwin') return true;
  if (systemPreferences.getMediaAccessStatus('microphone') === 'granted') return true;
  return systemPreferences.askForMediaAccess('microphone');
});

// ---------- Réglages ----------

ipcMain.handle('settings:get', async () => publicSettings(await readSettings()));
ipcMain.handle('settings:set', async (_e, patch) => {
  const s = await readSettings();
  if (typeof patch.connector === 'boolean') s.connector = patch.connector;
  if (MODELS.includes(patch.model)) s.model = patch.model;
  if (typeof patch.apiKey === 'string') {
    const key = patch.apiKey.trim();
    if (!key) delete s.apiKeyEnc;
    else {
      if (!safeStorage.isEncryptionAvailable()) throw new Error('Le stockage chiffré du système est indisponible : la clé ne peut pas être enregistrée.');
      s.apiKeyEnc = safeStorage.encryptString(key).toString('base64');
    }
  }
  await writeSettings(s);
  await syncConnector(s);
  return publicSettings(s);
});

// ---------- Assistant ----------

const agent = createApiAgent();
const pendingTools = new Map();
let toolSeq = 0;
let running = null;

// external = appel venu du connecteur MCP (un Claude extérieur), et non de l'assistant intégré.
function execTool(name, input, external = false) {
  return new Promise((resolve, reject) => {
    if (!win) return reject(new Error('La fenêtre de Sillon est fermée.'));
    const id = ++toolSeq;
    pendingTools.set(id, { resolve, reject, external });
    win.webContents.send('agent:tool', { id, name, input, external });
  });
}
ipcMain.on('agent:tool-result', (_e, { id, result, error }) => {
  const p = pendingTools.get(id);
  if (!p) return;
  pendingTools.delete(id);
  if (error) p.reject(new Error(error)); else p.resolve(result);
});

ipcMain.handle('agent:send', async (_e, { text, state }) => {
  if (running) throw new Error('Une demande est déjà en cours.');
  const s = await readSettings();
  const pub = publicSettings(s);
  const controller = new AbortController();
  running = controller;
  const emit = (ev) => win && win.webContents.send('agent:event', ev);
  // Le résultat part sur le même canal que le texte, pour arriver après lui dans l'ordre.
  try {
    await agent.turn({ apiKey: decryptKey(s), model: pub.model, text, state, execTool, emit, signal: controller.signal });
    emit({ type: 'done', ok: true });
  } catch (err) {
    emit({ type: 'done', ok: false, aborted: !!err.aborted, error: String(err.message || err) });
  } finally {
    running = null;
    for (const [id, p] of pendingTools) if (!p.external) { pendingTools.delete(id); p.reject(new Error('Interrompu')); }
  }
});
ipcMain.handle('agent:stop', () => { if (running) running.abort(); });
ipcMain.handle('agent:reset', () => agent.reset());

// ---------- Connecteur MCP (brancher son propre Claude) ----------

const mcpFile = () => path.join(app.getPath('userData'), 'mcp.json');
const bridgeFile = path.join(here, 'src', 'mcp', 'bridge.mjs');
let mcpHost = null;

async function syncConnector(s) {
  mcpHost ||= createMcpHost({ file: mcpFile(), version: app.getVersion(), execTool: (name, input) => execTool(name, input, true) });
  try {
    if (s.connector !== false) await mcpHost.start(); else await mcpHost.stop();
  } catch (err) { console.error('Connecteur MCP :', err); }
}

// Ce que l'utilisateur doit donner à son Claude pour qu'il lance le pont. L'exécutable de Sillon sert de Node.
ipcMain.handle('mcp:info', () => ({
  running: !!(mcpHost && mcpHost.running),
  command: process.execPath,
  args: [bridgeFile, mcpFile()],
  env: { ELECTRON_RUN_AS_NODE: '1' },
}));

// ---------- Cycle de vie ----------

app.whenReady().then(() => {
  session.defaultSession.setPermissionRequestHandler((_wc, permission, cb) => cb(permission === 'media'));
  session.defaultSession.setPermissionCheckHandler((_wc, permission) => permission === 'media');
  buildMenu();
  createWindow();
  readSettings().then(syncConnector);
  app.on('activate', () => { if (!win) createWindow(); });
});
app.on('window-all-closed', () => app.quit());
app.on('will-quit', () => { if (mcpHost && mcpHost.running) rmSync(mcpFile(), { force: true }); });
