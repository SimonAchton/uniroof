// Prints the Claude model ids this computer offers, and times a tiny GPT classification with a throwaway thread.
import { createRequire } from 'node:module'; const require = createRequire(import.meta.url); import os from 'node:os'; import path from 'node:path'; import fs from 'node:fs';
const { Claude } = require('../src/claude.cjs'); const { Codex } = require('../src/codex.cjs'); const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'switchboard-test-'));
const hub = { emit() {}, items: () => [] }; const c = new Claude(hub, dir), g = new Codex(hub, { config: () => ({}) });
setTimeout(() => { console.log('TIMEOUT'); process.exit(1); }, 55000);
console.log('claude', JSON.stringify((await c.models().catch(e => e.message))));
const schema = { type: 'object', properties: { kind: { type: 'string', enum: ['coding', 'writing', 'quick'] }, level: { type: 'integer' } }, required: ['kind', 'level'], additionalProperties: false };
for (const text of ['hey, what is the capital of Peru?', 'Our websocket server drops 1% of messages under load, find the race and fix it.', 'fix the typo in readme']) {
  const t0 = Date.now(); const r = await g.call('thread/start', { ephemeral: true, serviceTier: 'fast', model: 'gpt-6-luna', cwd: dir, sandbox: 'read-only', approvalPolicy: 'never', baseInstructions: 'Classify the request. Do not carry it out.', config: { mcp_servers: {} } });
  const t1 = Date.now(); const out = await new Promise(res => { let a = ''; const old = g.incoming.bind(g); g.incoming = m => { if (m.params?.threadId === r.thread.id) { if (m.method === 'item/completed' && m.params.item.type === 'agentMessage') a = m.params.item.text; if (m.method === 'turn/completed') { g.incoming = old; res(a || JSON.stringify(m.params.turn.error)); } } old(m); };
    g.raw('turn/start', { threadId: r.thread.id, input: [{ type: 'text', text, text_elements: [] }], effort: 'low', outputSchema: schema }).catch(e => res('ERR ' + e.message)); });
  console.log(`thread ${t1 - t0} ms, answer ${Date.now() - t1} ms`, out);
}
g.closeAll(); process.exit(0);
