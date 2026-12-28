'use strict';
// Where Anthropic's own program and its library are. A copy you build yourself has them in node_modules. The shared download leaves them out, because
// they are not ours to pass on: claude-program.json then names the exact files, which are fetched unchanged from Anthropic's npm page when the user asks.
const fs = require('node:fs'); const path = require('node:path'); const { createHash } = require('node:crypto'); const { spawn } = require('node:child_process'); const { once } = require('node:events'); const { pathToFileURL } = require('node:url');
const APP = path.join(__dirname, '..'); const LIB = '@anthropic-ai/claude-agent-sdk'; const WIN = process.platform === 'win32'; const EXE = `@anthropic-ai/claude-agent-sdk-${process.platform}-${process.arch}`; const FILE = WIN ? 'claude.exe' : 'claude';

class Program {
  constructor(data, app = APP) {
    this.app = app; this.lib = null; const own = path.join(app, 'node_modules'); this.plan = null;
    if (!fs.existsSync(path.join(own, EXE, FILE))) try { this.plan = JSON.parse(fs.readFileSync(path.join(app, 'claude-program.json'), 'utf8')); } catch { /* a damaged copy: reported as missing */ }
    this.base = this.plan ? path.join(data, 'programs') : null; this.dir = this.plan ? path.join(this.base, 'claude-' + this.plan.version, 'node_modules') : own;
  }
  get exe() { return path.join(this.dir, EXE, FILE); }
  get ready() { return fs.existsSync(this.exe) && fs.existsSync(path.join(this.dir, LIB, 'sdk.mjs')); }
  check() { if (!this.ready) throw Object.assign(new Error('Claude runs in Anthropic’s own program, which is not on this computer yet.'), { code: 'missing-claude' }); }
  async sdk() { this.check(); return this.lib ||= import(pathToFileURL(path.join(this.dir, LIB, 'sdk.mjs')).href); }

  // keep: fetched ahead for a new version of Uniroof, so the one in use stays
  fetch(tell = () => {}, o = {}) { return this.busy ||= this.get(tell, o).finally(() => { this.busy = null; }); }
  async get(tell, { keep, signal }) {
    if (this.ready) return; if (!this.plan) throw new Error('This copy of Uniroof is damaged. Download it again.');
    const final = path.dirname(this.dir); const tmp = path.join(this.base, 'new-' + process.pid); fs.rmSync(tmp, { recursive: true, force: true }); fs.mkdirSync(tmp, { recursive: true });
    try {
      let had = 0;
      for (const p of this.plan.parts) {
        const file = path.join(tmp, 'part.tgz'); const hash = createHash('sha512'); const out = fs.createWriteStream(file);
        const r = await fetch(p.url, { signal }).catch(() => { throw new Error('Anthropic’s npm page could not be reached. Check the internet connection and try again.'); }); if (!r.ok) throw new Error(`The download did not start (${r.status}).`);
        for await (const b of r.body) { hash.update(b); had += b.length; if (!out.write(b)) await once(out, 'drain'); tell(Math.round(had / 1e6)); }
        await new Promise((ok, bad) => { out.once('error', bad); out.end(ok); });
        if ('sha512-' + hash.digest('base64') !== p.integrity) throw new Error('The downloaded file is not the one Anthropic published, so it was thrown away. Try again.');
        const to = path.join(tmp, 'node_modules', p.name); fs.mkdirSync(to, { recursive: true });
        await new Promise((ok, bad) => { const t = spawn(WIN ? path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'tar.exe') : 'tar', ['-xzf', file, '-C', to, '--strip-components=1'], { windowsHide: true }); let e = ''; t.stderr.on('data', d => { e += d; }); t.on('error', bad); t.on('close', c => c ? bad(new Error('The download could not be unpacked. ' + e.trim().slice(-200))) : ok()); });
        fs.rmSync(file);
      }
      fs.cpSync(path.join(this.app, 'node_modules', 'zod'), path.join(tmp, 'node_modules', 'zod'), { recursive: true }); // the one other package the library needs
      fs.rmSync(final, { recursive: true, force: true }); fs.renameSync(tmp, final);
    } finally { fs.rmSync(tmp, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); }
    if (!keep) this.tidy();
  }
  tidy() { if (this.plan && this.ready) for (const d of fs.readdirSync(this.base)) if (/^claude-/.test(d) && d !== 'claude-' + this.plan.version) fs.rm(path.join(this.base, d), { recursive: true, force: true }, () => {}); } // older versions
}
module.exports = { Program };
