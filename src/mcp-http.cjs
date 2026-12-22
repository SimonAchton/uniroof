'use strict';
// Local-only tool server for GPT chats. Each chat gets its own random token, so a chat can only act as itself
// and no other program or web page on this computer can use it.
const http = require('node:http'); const crypto = require('node:crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { peerTools } = require('./peer-tools.cjs');

class PeerHttp {
  constructor(hub) { this.hub = hub; this.tokens = new Map(); this.hooks = new Map(); }
  start() {
    this.server = http.createServer((req, res) => this.handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }));
    return new Promise((ok, bad) => { this.server.once('error', bad); this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; ok(); }); });
  }
  config(chatId) {
    let token = [...this.tokens].find(([, id]) => id === chatId)?.[0];
    if (!token) { token = crypto.randomBytes(24).toString('hex'); this.tokens.set(token, chatId); }
    return { url: `http://127.0.0.1:${this.port}/mcp`, http_headers: { Authorization: 'Bearer ' + token } };
  }
  // Where Codex asks before each step whether the user has blocked it. The secret is in the address, since the hook is a plain command.
  hook(owner, answer) { let h = [...this.hooks.values()].find(x => x.owner === owner); if (!h) { h = { owner, token: crypto.randomBytes(24).toString('hex') }; this.hooks.set(h.token, h); } h.answer = answer; return `http://127.0.0.1:${this.port}/hook/${h.token}`; }
  async hooked(req, res) {
    const h = this.hooks.get(req.url.slice(6)); if (!h || req.method !== 'POST' || req.headers.host !== `127.0.0.1:${this.port}` || req.headers.origin) { res.writeHead(403).end(); return; }
    const l = []; for await (const d of req) l.push(d); const r = h.answer(JSON.parse(Buffer.concat(l).toString('utf8')));
    res.writeHead(200, { 'content-type': 'application/json' }).end(JSON.stringify(r).replace(/[^\x20-\x7e]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'))); // plain letters survive every console
  }
  async handle(req, res) {
    if (req.url.startsWith('/hook/')) return this.hooked(req, res);
    const chatId = this.tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!chatId || req.headers.host !== `127.0.0.1:${this.port}` || req.headers.origin) { res.writeHead(403).end(); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    const server = new McpServer({ name: 'uniroof', version: '1.0.0' });
    for (const t of peerTools(this.hub, chatId)) server.registerTool(t.name, { description: t.description, inputSchema: t.schema, annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false } }, t.run);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport); await transport.handleRequest(req, res);
  }
  stop() { this.server?.close(); this.server?.closeAllConnections?.(); }
}
module.exports = { PeerHttp };
