// Porte locale du connecteur MCP : le pont lancé par Claude (src/mcp/bridge.mjs) y envoie ses appels d'outils.
// Écoute uniquement sur cette machine (127.0.0.1) et exige un jeton tiré au hasard à chaque lancement.

import http from 'node:http';
import crypto from 'node:crypto';
import fs from 'node:fs/promises';

const MAX_BODY = 4 * 1024 * 1024;

export function createMcpHost({ file, execTool, version }) {
  let server = null;
  let token = null;

  function handle(req, res) {
    const reply = (code, body) => { res.writeHead(code, { 'content-type': 'application/json' }); res.end(JSON.stringify(body)); };
    // Une page web ne doit jamais pouvoir piloter le studio : on refuse tout appel venant d'un navigateur.
    if (req.headers.origin) return reply(403, { error: 'Origine refusée' });
    const given = Buffer.from(String(req.headers.authorization || ''));
    const expected = Buffer.from(`Bearer ${token}`);
    if (given.length !== expected.length || !crypto.timingSafeEqual(given, expected)) return reply(401, { error: 'Jeton invalide' });
    if (req.method !== 'POST' || req.url !== '/call') return reply(404, { error: 'Introuvable' });
    const chunks = [];
    let size = 0;
    req.on('data', (c) => { size += c.length; if (size > MAX_BODY) req.destroy(); else chunks.push(c); });
    req.on('end', async () => {
      try {
        const { name, input } = JSON.parse(Buffer.concat(chunks).toString('utf8'));
        reply(200, { result: await execTool(String(name), input || {}) });
      } catch (err) {
        reply(200, { error: String((err && err.message) || err) });
      }
    });
  }

  async function start() {
    if (server) return;
    token = crypto.randomBytes(32).toString('hex');
    const s = http.createServer(handle);
    await new Promise((resolve, reject) => { s.once('error', reject); s.listen(0, '127.0.0.1', resolve); });
    server = s;
    await fs.writeFile(file, JSON.stringify({ port: s.address().port, token, pid: process.pid, version }), { mode: 0o600 });
  }

  async function stop() {
    if (!server) return;
    const s = server;
    server = null;
    s.close();
    s.closeAllConnections();
    await fs.rm(file, { force: true });
  }

  return { start, stop, get running() { return !!server; } };
}
