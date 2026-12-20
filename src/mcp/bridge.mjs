// Connecteur MCP de Sillon : le programme que Claude (Claude Desktop, Claude Code…) lance pour piloter le studio.
// Il parle MCP sur l'entrée et la sortie standard, et transmet chaque appel d'outil à l'app Sillon ouverte.
//
//   node src/mcp/bridge.mjs [fichier-de-connexion]
//
// Sans Node installé, l'exécutable de Sillon fait l'affaire avec ELECTRON_RUN_AS_NODE=1 (voir le README).

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import readline from 'node:readline';
import { MCP_GUIDE, MCP_INSTRUCTIONS, MCP_TOOLS } from '../main/prompt.mjs';

const PROTOCOLS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05'];
const NOT_OPEN = "Sillon n'est pas ouvert, ou son connecteur est désactivé dans les réglages de l'assistant. Demandez à l'utilisateur d'ouvrir l'app Sillon, puis réessayez.";

function defaultFile() {
  const home = os.homedir();
  const base = process.platform === 'darwin' ? path.join(home, 'Library', 'Application Support')
    : process.platform === 'win32' ? (process.env.APPDATA || path.join(home, 'AppData', 'Roaming'))
    : (process.env.XDG_CONFIG_HOME || path.join(home, '.config'));
  return path.join(base, 'Sillon', 'mcp.json');
}
const file = process.argv[2] || process.env.SILLON_MCP_FILE || defaultFile();

async function callApp(name, input) {
  let conn;
  // Relu à chaque appel : le port et le jeton changent à chaque lancement de Sillon.
  try { conn = JSON.parse(fs.readFileSync(file, 'utf8')); } catch { throw new Error(NOT_OPEN); }
  let res;
  try {
    res = await fetch(`http://127.0.0.1:${conn.port}/call`, {
      method: 'POST',
      headers: { 'content-type': 'application/json', authorization: `Bearer ${conn.token}` },
      body: JSON.stringify({ name, input }),
    });
  } catch { throw new Error(NOT_OPEN); }
  const body = await res.json().catch(() => ({ error: `Réponse illisible de Sillon (${res.status})` }));
  if (body.error) throw new Error(body.error);
  return body.result;
}

const send = (msg) => process.stdout.write(`${JSON.stringify(msg)}\n`);
const text = (value, isError) => ({ content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }], ...(isError ? { isError: true } : {}) });

async function handle(msg) {
  const { id, method, params } = msg;
  const isRequest = id !== undefined && id !== null;
  if (!method) return; // réponse à une requête que nous n'envoyons jamais
  if (!isRequest) return; // notifications (initialized, cancelled…) : rien à faire
  try {
    if (method === 'initialize') {
      const asked = params && params.protocolVersion;
      return send({ jsonrpc: '2.0', id, result: {
        protocolVersion: PROTOCOLS.includes(asked) ? asked : PROTOCOLS[0],
        capabilities: { tools: {} },
        serverInfo: { name: 'sillon', title: 'Sillon', version: '0.1.0' },
        instructions: MCP_INSTRUCTIONS,
      } });
    }
    if (method === 'ping') return send({ jsonrpc: '2.0', id, result: {} });
    if (method === 'tools/list') {
      return send({ jsonrpc: '2.0', id, result: { tools: MCP_TOOLS.map((t) => ({ name: t.name, description: t.description, inputSchema: t.input_schema })) } });
    }
    if (method === 'tools/call') {
      const name = params && params.name;
      if (!MCP_TOOLS.some((t) => t.name === name)) return send({ jsonrpc: '2.0', id, error: { code: -32602, message: `Outil inconnu : ${name}` } });
      if (name === 'guide') return send({ jsonrpc: '2.0', id, result: text(MCP_GUIDE) });
      try { return send({ jsonrpc: '2.0', id, result: text(await callApp(name, (params && params.arguments) || {})) }); }
      catch (err) { return send({ jsonrpc: '2.0', id, result: text(String(err.message || err), true) }); }
    }
    send({ jsonrpc: '2.0', id, error: { code: -32601, message: `Méthode inconnue : ${method}` } });
  } catch (err) {
    send({ jsonrpc: '2.0', id, error: { code: -32603, message: String((err && err.message) || err) } });
  }
}

// Les appels sont traités un par un, dans l'ordre d'arrivée, pour que deux lots de commandes ne se mélangent pas.
let queue = Promise.resolve();
const rl = readline.createInterface({ input: process.stdin, crlfDelay: Infinity });
rl.on('line', (line) => {
  if (!line.trim()) return;
  let msg;
  try { msg = JSON.parse(line); } catch { return send({ jsonrpc: '2.0', id: null, error: { code: -32700, message: 'JSON invalide' } }); }
  if (Array.isArray(msg)) return send({ jsonrpc: '2.0', id: null, error: { code: -32600, message: 'Les lots JSON-RPC ne sont pas pris en charge' } });
  if (msg && (msg.method === 'initialize' || msg.method === 'ping')) return handle(msg);
  queue = queue.then(() => handle(msg));
});
rl.on('close', () => queue.finally(() => process.exit(0)));
