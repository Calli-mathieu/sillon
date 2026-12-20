// Pont sécurisé entre l'interface et le processus principal.
const { contextBridge, ipcRenderer, webUtils } = require('electron');

contextBridge.exposeInMainWorld('api', {
  readFile: (p) => ipcRenderer.invoke('fs:read', p),
  listKits: () => ipcRenderer.invoke('kits:list'),
  pickSamples: () => ipcRenderer.invoke('samples:pick'),
  pathForFile: (file) => webUtils.getPathForFile(file),
  saveRecording: (name, data) => ipcRenderer.invoke('recording:save', name, data),
  saveProject: (json, currentPath, name) => ipcRenderer.invoke('project:save', json, currentPath, name),
  openProject: () => ipcRenderer.invoke('project:open'),
  exportWav: (name, data) => ipcRenderer.invoke('export:wav', name, data),
  reveal: (p) => ipcRenderer.invoke('reveal', p),
  confirm: (message, detail, ok) => ipcRenderer.invoke('confirm', message, detail, ok),
  setDirty: (v) => ipcRenderer.send('dirty', v),
  micAccess: () => ipcRenderer.invoke('mic:access'),
  getSettings: () => ipcRenderer.invoke('settings:get'),
  setSettings: (patch) => ipcRenderer.invoke('settings:set', patch),
  agentSend: (payload) => ipcRenderer.invoke('agent:send', payload),
  agentStop: () => ipcRenderer.invoke('agent:stop'),
  copyText: (text) => ipcRenderer.invoke('clipboard:write', text),
  mcpInfo: () => ipcRenderer.invoke('mcp:info'),
  agentReset: () => ipcRenderer.invoke('agent:reset'),
  onAgentEvent: (fn) => ipcRenderer.on('agent:event', (_e, ev) => fn(ev)),
  onAgentTool: (fn) => ipcRenderer.on('agent:tool', async (_e, { id, name, input, external }) => {
    try { ipcRenderer.send('agent:tool-result', { id, result: await fn(name, input, external) }); }
    catch (err) { ipcRenderer.send('agent:tool-result', { id, error: String(err && err.message || err) }); }
  }),
  onMenu: (fn) => ipcRenderer.on('menu', (_e, action) => fn(action)),
});
