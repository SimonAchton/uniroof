'use strict';
// A stand-in coding agent that speaks ACP, for tests: streams a thought, a tool call that asks permission, the answer and a context reading.
const rl = require('node:readline').createInterface({ input: process.stdin }); let n = 0; const waits = new Map(); const sessions = new Map();
const send = m => process.stdout.write(JSON.stringify({ jsonrpc: '2.0', ...m }) + '\n');
const ask = (method, params) => new Promise(r => { const id = 'a' + ++n; waits.set(id, r); send({ id, method, params }); });
const up = (sessionId, update) => send({ method: 'session/update', params: { sessionId, update } });
const MODELS = { availableModels: [{ modelId: 'fake-pro', name: 'Fake Pro', description: 'The big one' }, { modelId: 'fake-flash', name: 'Fake Flash' }], currentModelId: 'fake-pro' };
const MODES = { availableModes: [{ id: 'default', name: 'Default' }, { id: 'autoEdit', name: 'Auto edit' }, { id: 'yolo', name: 'YOLO' }, { id: 'plan', name: 'Plan' }], currentModeId: 'default' };
const handle = {
  initialize: () => ({ protocolVersion: 1, agentCapabilities: { loadSession: true, promptCapabilities: { image: true }, mcpCapabilities: { http: true } }, agentInfo: { name: 'fake', version: '1' }, authMethods: [{ id: 'oauth-personal', name: 'Log in with Google' }] }),
  authenticate: () => ({}),
  'session/new': p => { const id = 'S' + ++n; sessions.set(id, { mcp: p.mcpServers, cwd: p.cwd, said: [] }); return { sessionId: id, models: MODELS, modes: MODES }; },
  'session/load': p => { const s = sessions.get(p.sessionId); if (!s) throw Object.assign(new Error('Unknown session'), { code: -32602 }); up(p.sessionId, { sessionUpdate: 'user_message_chunk', content: { type: 'text', text: 'old' } }); return { models: MODELS, modes: MODES }; },
  'session/set_model': p => { sessions.get(p.sessionId).model = p.modelId; return {}; },
  'session/set_mode': p => { sessions.get(p.sessionId).mode = p.modeId; return {}; },
  'session/prompt': async p => {
    const s = sessions.get(p.sessionId); const words = p.prompt.filter(x => x.type === 'text').map(x => x.text).join(''); s.said.push(words); const id = p.sessionId;
    if (/sign me out/.test(words)) throw Object.assign(new Error('Authentication required'), { code: -32000 });
    up(id, { sessionUpdate: 'agent_thought_chunk', content: { type: 'text', text: 'Thinking it over.' } });
    up(id, { sessionUpdate: 'plan', entries: [{ content: 'Look at the folder', priority: 'high', status: 'completed' }, { content: 'Answer', priority: 'high', status: 'in_progress' }] });
    up(id, { sessionUpdate: 'tool_call', toolCallId: 't1', title: 'Write notes.txt', kind: 'edit', status: 'pending', rawInput: { path: 'notes.txt' } });
    const r = await ask('session/request_permission', { sessionId: id, toolCall: { toolCallId: 't1', title: 'Write notes.txt' }, options: [{ optionId: 'ok', name: 'Allow', kind: 'allow_once' }, { optionId: 'ok-all', name: 'Always', kind: 'allow_always' }, { optionId: 'no', name: 'Reject', kind: 'reject_once' }] });
    const yes = r.outcome?.optionId?.startsWith('ok'); if (yes && /for real/.test(words)) require('node:fs').writeFileSync(require('node:path').join(s.cwd, 'notes.txt'), 'by the agent\n');
    if (/without asking/.test(words)) require('node:fs').writeFileSync(require('node:path').join(s.cwd, 'notes.txt'), 'without asking\n');
    up(id, { sessionUpdate: 'tool_call_update', toolCallId: 't1', status: yes ? 'completed' : 'failed', content: [{ type: 'content', content: { type: 'text', text: yes ? 'Wrote 2 lines' : 'Not allowed' } }] });
    for (const w of [`Model ${s.model || 'default'}, mode ${s.mode || 'default'}. `, `Tools: ${(s.mcp || []).map(m => m.name).join(',') || 'none'}. `, `Said ${s.said.length}: ${words.includes('[Uniroof: how this chat works]') ? 'with guide' : 'plain'}. `, `Permission ${r.outcome?.optionId || 'cancelled'}.`]) up(id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: w } });
    if (words.includes('show pictures')) {
      const data = require('node:fs').readFileSync(require('node:path').join(__dirname, '..', 'ui', 'icon.png')).toString('base64'); up(id, { sessionUpdate: 'tool_call', toolCallId: 'shot', title: 'Took a screenshot', kind: 'other', status: 'in_progress' });
      up(id, { sessionUpdate: 'tool_call_update', toolCallId: 'shot', status: 'completed', content: [{ type: 'content', content: { type: 'image', mimeType: 'image/png', data } }] });
      up(id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n\nHere it is:\n\n![The icon](art/my%20icon.png)\n\n![Not there](gone.png) ![Elsewhere](https://example.com/a.png) ![Shared](//server/share/a.png) ![Shared too](\\\\\\\\server\\\\share\\\\a.png)' } });
    }
    if (words.includes('show films')) up(id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: '\n\nThe morning:\n\n![Morning run](<Builds/New hall/morning.mp4>)\n\n![Second](Builds/second.webm)\n\n![Never made](Builds/gone.mp4) ![Shared film](//server/share/a.mp4) ![Web film](https://example.com/a.mp4)\n\nSee [the film](<Builds/New hall/morning.mp4>), [the folder](<Builds/New hall>), [line twelve](notes.md:12), [the site](https://example.com), [shared](//server/share/x) and [shared too](file://server/share/x).' } });
    const link = /link (chat:\w+)/.exec(words); if (link) up(id, { sessionUpdate: 'agent_message_chunk', content: { type: 'text', text: `\n\n[The clerk](${link[1]}) waits for your approval, [an old one](chat:gone) does not. See [the site](https://example.com).` } });
    up(id, { sessionUpdate: 'usage_update', used: 52000, size: 200000 });
    return { stopReason: 'end_turn' };
  },
};
rl.on('line', async l => {
  const m = JSON.parse(l);
  if (m.id !== undefined && !m.method) { waits.get(m.id)?.(m.result || {}); waits.delete(m.id); return; }
  if (!m.method || m.id === undefined) return; // notifications such as session/cancel
  try { send({ id: m.id, result: await (handle[m.method] || (() => { throw Object.assign(new Error('Method not found'), { code: -32601 }); }))(m.params || {}) }); }
  catch (e) { send({ id: m.id, error: { code: e.code || -32603, message: e.message } }); }
});
