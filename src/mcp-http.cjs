'use strict';
// Local-only tool server for GPT chats. Each chat gets its own random token, so a chat can only act as itself
// and no other program or web page on this computer can use it.
const http = require('node:http'); const crypto = require('node:crypto');
const { McpServer } = require('@modelcontextprotocol/sdk/server/mcp.js');
const { StreamableHTTPServerTransport } = require('@modelcontextprotocol/sdk/server/streamableHttp.js');
const { peerTools } = require('./peer-tools.cjs');

class PeerHttp {
  constructor(hub) { this.hub = hub; this.tokens = new Map(); }
  start() {
    this.server = http.createServer((req, res) => this.handle(req, res).catch(() => { if (!res.headersSent) res.writeHead(500); res.end(); }));
    return new Promise((ok, bad) => { this.server.once('error', bad); this.server.listen(0, '127.0.0.1', () => { this.port = this.server.address().port; ok(); }); });
  }
  config(chatId) {
    let token = [...this.tokens].find(([, id]) => id === chatId)?.[0];
    if (!token) { token = crypto.randomBytes(24).toString('hex'); this.tokens.set(token, chatId); }
    return { url: `http://127.0.0.1:${this.port}/mcp`, http_headers: { Authorization: 'Bearer ' + token } };
  }
  async handle(req, res) {
    const chatId = this.tokens.get((req.headers.authorization || '').replace(/^Bearer /, ''));
    if (!chatId || req.headers.host !== `127.0.0.1:${this.port}` || req.headers.origin) { res.writeHead(403).end(); return; }
    if (req.method !== 'POST') { res.writeHead(405).end(); return; }
    const server = new McpServer({ name: 'switchboard', version: '1.0.0' });
    for (const t of peerTools(this.hub, chatId)) server.registerTool(t.name, { description: t.description, inputSchema: t.schema, annotations: { readOnlyHint: t.readOnly, destructiveHint: false, openWorldHint: false } }, t.run);
    const transport = new StreamableHTTPServerTransport({ sessionIdGenerator: undefined, enableJsonResponse: true });
    res.on('close', () => { transport.close(); server.close(); });
    await server.connect(transport); await transport.handleRequest(req, res);
  }
  stop() { this.server?.close(); this.server?.closeAllConnections?.(); }
}
module.exports = { PeerHttp };
