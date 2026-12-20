// Connecteur MCP : le pont (stdio) et la porte locale de l'app, de bout en bout.
import test from 'node:test';
import assert from 'node:assert/strict';
import { spawn } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createMcpHost } from '../src/main/mcp-host.mjs';

const bridge = path.join(path.dirname(fileURLToPath(import.meta.url)), '..', 'src', 'mcp', 'bridge.mjs');

function client(file) {
  const p = spawn(process.execPath, [bridge, file], { stdio: ['pipe', 'pipe', 'inherit'] });
  let buf = '', seq = 0;
  const waiters = new Map();
  p.stdout.on('data', (d) => {
    buf += d;
    for (let i; (i = buf.indexOf('\n')) >= 0;) { const m = JSON.parse(buf.slice(0, i)); buf = buf.slice(i + 1); waiters.get(m.id)?.(m); }
  });
  const rpc = (method, params) => new Promise((resolve) => { const id = ++seq; waiters.set(id, resolve); p.stdin.write(`${JSON.stringify({ jsonrpc: '2.0', id, method, params })}\n`); });
  return { rpc, close: () => new Promise((resolve) => { p.on('exit', resolve); p.stdin.end(); }) };
}

test('le pont répond au protocole et relaie les outils vers l\'app', async () => {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'sillon-mcp-'));
  const file = path.join(dir, 'mcp.json');
  const calls = [];
  const host = createMcpHost({ file, version: 'test', execTool: async (name, input) => { calls.push([name, input]); if (name === 'analyze_mix') throw new Error('panne'); return { ok: true, name }; } });
  await host.start();
  const c = client(file);
  try {
    const init = await c.rpc('initialize', { protocolVersion: '2025-06-18', capabilities: {}, clientInfo: { name: 't', version: '0' } });
    assert.equal(init.result.protocolVersion, '2025-06-18');
    assert.ok(init.result.instructions.includes('guide'));
    const tools = (await c.rpc('tools/list')).result.tools;
    assert.deepEqual(tools.map((t) => t.name), ['guide', 'run_commands', 'get_state', 'analyze_mix']);
    assert.ok(tools.every((t) => t.inputSchema.type === 'object'));
    const guide = await c.rpc('tools/call', { name: 'guide', arguments: {} });
    assert.ok(guide.result.content[0].text.includes('set_notes'));
    const run = await c.rpc('tools/call', { name: 'run_commands', arguments: { commands: [{ type: 'set_bpm', bpm: 150 }] } });
    assert.deepEqual(JSON.parse(run.result.content[0].text), { ok: true, name: 'run_commands' });
    assert.deepEqual(calls[0], ['run_commands', { commands: [{ type: 'set_bpm', bpm: 150 }] }]);
    const failed = await c.rpc('tools/call', { name: 'analyze_mix', arguments: {} });
    assert.equal(failed.result.isError, true);
    assert.equal(failed.result.content[0].text, 'panne');
    assert.equal((await c.rpc('tools/call', { name: 'inconnu', arguments: {} })).error.code, -32602);

    // Sans le jeton, ou depuis une page web, la porte reste fermée.
    const { port, token } = JSON.parse(fs.readFileSync(file, 'utf8'));
    const post = (headers) => fetch(`http://127.0.0.1:${port}/call`, { method: 'POST', headers, body: '{"name":"get_state"}' }).then((r) => r.status);
    assert.equal(await post({}), 401);
    assert.equal(await post({ authorization: `Bearer ${token}`, origin: 'https://exemple.test' }), 403);
    assert.equal(await post({ authorization: `Bearer ${token}` }), 200);

    await host.stop();
    assert.equal(fs.existsSync(file), false);
    const closed = await c.rpc('tools/call', { name: 'get_state', arguments: {} });
    assert.equal(closed.result.isError, true);
    assert.match(closed.result.content[0].text, /n'est pas ouvert/);
  } finally {
    await c.close();
    await host.stop();
    fs.rmSync(dir, { recursive: true, force: true });
  }
});
