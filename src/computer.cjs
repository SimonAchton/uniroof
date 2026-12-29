#!/usr/bin/env node
'use strict';
// One computer that lets another one use it: pairing, commands, files in one folder, its screen. Uniroof itself uses this file, and on a
// computer without Uniroof (a Mac, for example) it runs alone with Node: node computer.cjs. It needs nothing else.
//
// How it is kept safe: both sides have a key of their own, and everything goes over TLS 1.3 where each checks the other's certificate against the one
// saved when pairing. Pairing needs the code shown on the computer that is to be used. Both prove that they know the code without sending it, tied to
// both certificates, so nobody in between can take part. A code works once, for ten minutes and five tries.
// What a paired computer may do is decided here, on the computer that is used, and checked here at every request.
const fs = require('node:fs'), path = require('node:path'), os = require('node:os'), https = require('node:https'), dgram = require('node:dgram'), crypto = require('node:crypto'); const { spawn, execFile } = require('node:child_process'); const { Transform, PassThrough } = require('node:stream'); const { EventEmitter } = require('node:events');
const PORT = 47616; const FIND = 47615; const VERSION = 1; const WIN = process.platform === 'win32', MAC = process.platform === 'darwin';
const hash = b => crypto.createHash('sha256').update(b).digest('hex'); const sleep = ms => new Promise(r => setTimeout(r, ms));
const fail = (code, message) => Object.assign(new Error(message), { status: code });
// How long things wait, in milliseconds. A weak Wi-Fi line has gaps of minutes, so what may be repeated is repeated quietly: after 3 s, later every 30 s.
const T = { first: 3000, most: 30000, reach: 7000, answer: 40000, alive: 15000, wait: 300000, call: 60000, soon: 45000, start: 600000, after: 900000, meet: 180000, copy: 600000, still: 60000, keep: 3600000, end: 10000, usage: 300000, known: 47 * 36e5 };
// The line failed, not the request: no answer came, so nothing is known about the other side. A file that cannot be read here is not such a case.
const broken = e => !e.status && /^(away|other|slow|cut|closed|ECONN\w*|EPIPE|ETIMEDOUT|ENET\w*|EHOST\w*|ENOTFOUND|EAI_AGAIN|EADDRNOTAVAIL|EPROTO|ERR_STREAM_PREMATURE_CLOSE|ERR_SSL\w*|ERR_TLS\w*)$/.test(e.code || '');
// Long work on many files lets other things in between, at least every 20 ms: await rest() in its loop.
const breaks = () => { let at = Date.now(); return () => Date.now() - at < 20 ? undefined : new Promise(r => setImmediate(() => { at = Date.now(); r(); })); };
const alive = s => s.setKeepAlive(true, T.alive); // the system asks after 15 quiet seconds and gives up after ten more: a dead line is noticed, a short gap survived

// --- keys and pairing ----------------------------------------------------------------------------------------------
const der = (tag, ...parts) => { const b = Buffer.concat(parts); const n = b.length; return Buffer.concat([Buffer.from(n < 128 ? [tag, n] : n < 256 ? [tag, 0x81, n] : [tag, 0x82, n >> 8, n & 255]), b]); };
function certificate() { // a plain self-signed certificate; what counts is its fingerprint
  const { privateKey, publicKey } = crypto.generateKeyPairSync('ec', { namedCurve: 'prime256v1' });
  const alg = der(0x30, Buffer.from('06082a8648ce3d040302', 'hex')); const name = der(0x30, der(0x31, der(0x30, Buffer.from('0603550403', 'hex'), der(0x0c, Buffer.from('Uniroof')))));
  const body = der(0x30, der(0xa0, der(0x02, Buffer.from([2]))), der(0x02, Buffer.concat([Buffer.from([1]), crypto.randomBytes(15)])), alg, name, der(0x30, der(0x17, Buffer.from('250101000000Z')), der(0x18, Buffer.from('20991231235959Z'))), name, publicKey.export({ type: 'spki', format: 'der' }));
  const cert = der(0x30, body, alg, der(0x03, Buffer.from([0]), crypto.sign('sha256', body, privateKey)));
  return { key: privateKey.export({ type: 'pkcs8', format: 'pem' }), cert: `-----BEGIN CERTIFICATE-----\n${cert.toString('base64').match(/.{1,64}/g).join('\n')}\n-----END CERTIFICATE-----\n`, id: hash(cert) };
}
function identity(dir) {
  const file = path.join(dir, 'key.json'); try { return JSON.parse(fs.readFileSync(file, 'utf8')); } catch (e) { if (e.code !== 'ENOENT') throw e; }
  fs.mkdirSync(dir, { recursive: true, mode: 0o700 }); const me = certificate(); fs.writeFileSync(file, JSON.stringify(me), { mode: 0o600 }); return me;
}
const LETTERS = '23456789ABCDEFGHJKLMNPQRSTUVWXYZ'; const newCode = () => [...crypto.randomBytes(8)].map(b => LETTERS[b & 31]).join(''); const tidyCode = c => String(c).toUpperCase().replace(/[^A-Z0-9]/g, '');
const prove = async (code, who, guest, host) => { const k = await new Promise((ok, bad) => crypto.scrypt(tidyCode(code), `uniroof ${guest} ${host}`, 32, { N: 65536, r: 8, p: 1, maxmem: 128 * 1024 * 1024 }, (e, k) => e ? bad(e) : ok(k))); return crypto.createHmac('sha256', k).update(who).digest('hex'); };
const same = (a, b) => typeof a === 'string' && a.length === b.length && crypto.timingSafeEqual(Buffer.from(a), Buffer.from(b));

// --- what a paired computer may do ---------------------------------------------------------------------------------
// Characters that would hide or reorder a part of a command are spelled out.
const visible = s => String(s).replace(/\r\n/g, '\n').replace(/[\x00-\x08\x0b-\x1f\x7f-\x9f\u200b-\u200f\u2028-\u202e\u2060-\u206f\ufeff]/g, c => '\\u' + c.charCodeAt(0).toString(16).padStart(4, '0'));
const RANGE = { files: ['off', 'read', 'write'], run: ['off', 'ask', 'on'], chats: ['off', 'read', 'use', 'full'], screen: ['off', 'see', 'use'] };
const LEVELS = {
  watch: { files: 'read', run: 'off', chats: 'read', screen: 'see' }, // looks, changes nothing
  chats: { files: 'read', run: 'off', chats: 'use', screen: 'off' }, // full use of the chats; what they want to change is approved here
  ask: { files: 'write', run: 'ask', chats: 'use', screen: 'see' }, // the start for every new one
  full: { files: 'write', run: 'on', chats: 'full', screen: 'use' }, // like sitting at it; nothing is asked
};
// A name or a choice of one's own. Commands and chats that never ask can change every file, so they are not given while files may not be changed.
function level(l) {
  const v = (typeof l === 'string' ? LEVELS[l] : l) || LEVELS.ask; const o = {}; for (const k of Object.keys(RANGE)) o[k] = RANGE[k].includes(v[k]) ? v[k] : 'off';
  if (o.files !== 'write' && o.run === 'on') o.run = 'ask'; if (o.chats === 'full' && o.run !== 'on') o.chats = 'use'; return o;
}
const reach = (may, what, need) => RANGE[what].indexOf(may[what]) >= RANGE[what].indexOf(need);
const REFUSED = { files: 'Its files may not be', run: 'Commands may not be', chats: 'Its chats may not be', screen: 'Its screen may not be' };

// --- an open connection both ways: messages and pictures, in order --------------------------------------------------
class Pipe extends EventEmitter {
  constructor(from, to, max) {
    super(); Object.assign(this, { from, to, open: true }); let early = []; const tell = (...m) => { if (early) early.push(m); else if (this.open) try { this.emit(...m); } catch (e) { console.error(e); this.close(); } }; // what comes before anyone listens is kept
    this.on('newListener', k => { if (k === 'message' && early) process.nextTick(() => { const e = early || []; early = null; for (const m of e) tell(...m); }); }); let l = [], n = 0, need = 5, head = null; this.heard = Date.now();
    from.on('data', d => {
      if (!this.open) return; this.heard = Date.now(); l.push(d); n += d.length; if (n < need) return; let b = l.length > 1 ? Buffer.concat(l) : l[0];
      for (;;) {
        if (!head) { if (b.length < 5) { need = 5; break; } head = { size: b.readUInt32BE(0), kind: b[4] }; if (head.size > max) return this.close(); b = b.subarray(5); }
        if (b.length < head.size) { need = head.size; break; } const x = b.subarray(0, head.size); const { kind } = head; b = b.subarray(head.size); head = null;
        if (kind === 1) tell('bytes', x); else if (kind === 0) { let v; try { v = JSON.parse(x.toString()); } catch { return this.close(); } if (!v || typeof v !== 'object' || Array.isArray(v)) return this.close(); tell('message', v); } if (!this.open) return;
      } l = [b]; n = b.length;
    });
    for (const s of [from, to]) { s.on('error', () => this.close()); s.on('close', () => this.close()); } from.on('end', () => this.close());
    this.beat = setInterval(() => { if (Date.now() - this.heard > 25000) this.close(); else this.put(2, Buffer.alloc(0)); }, 8000); this.beat.unref?.();
  }
  put(kind, b) { if (!this.open) return; const h = Buffer.alloc(5); h.writeUInt32BE(b.length); h[4] = kind; this.to.write(b.length ? Buffer.concat([h, b]) : h); if (this.to.writableLength > 128e6) this.close(); } // the other side does not keep up
  say(v) { this.put(0, Buffer.from(JSON.stringify(v))); }
  bytes(b) { this.put(1, b); }
  close() { if (!this.open) return; this.open = false; clearInterval(this.beat); this.to.end(); setTimeout(() => { this.from.destroy(); this.to.destroy(); }, 200).unref?.(); this.emit('close'); }
}

// --- what a computer can do ----------------------------------------------------------------------------------------
const cleanEnv = () => { const env = { ...process.env }; for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC|OPENAI|CODEX|ELECTRON_|UNIROOF_)/i.test(k)) delete env[k]; return env; };
const POWERSHELL = path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'WindowsPowerShell', 'v1.0', 'powershell.exe');
const ask = (cmd, args, ms = 20000) => new Promise(r => execFile(cmd, args, { windowsHide: true, timeout: ms, maxBuffer: 5e6 }, (e, out, err) => r({ ok: !e, out: String(out).trim(), err: String(err || e?.message || '').trim() })));
const ps = (script, ms) => ask(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', script], ms);
// A Mac counts its file cache as used memory, so what could be freed is asked for separately; graphics use comes from the graphics driver.
const macFree = t => { const page = Number(/page size of (\d+)/.exec(t)?.[1]); const n = k => Number(new RegExp(`Pages ${k}:\\s+(\\d+)`).exec(t)?.[1] || 0); return page ? page * (n('free') + n('inactive') + n('speculative') + n('purgeable')) : null; };
const free = async () => (MAC ? macFree((await ask('/usr/bin/vm_stat', [], 4000)).out) : null) ?? os.freemem();
const macGpu = t => { const l = [...t.matchAll(/"Device Utilization %"\s*=\s*(\d+)/g)].map(m => Number(m[1])); return l.length ? Math.max(...l) : null; };
const SCREEN = f => `Add-Type -AssemblyName System.Windows.Forms,System.Drawing; Add-Type 'using System.Runtime.InteropServices; public class Dpi { [DllImport("user32.dll")] public static extern bool SetProcessDPIAware(); }'; [void][Dpi]::SetProcessDPIAware()
$b=[System.Windows.Forms.SystemInformation]::VirtualScreen; $p=New-Object Drawing.Bitmap $b.Width,$b.Height; $g=[Drawing.Graphics]::FromImage($p); $g.CopyFromScreen($b.Left,$b.Top,0,0,$p.Size); $s=[Math]::Min(1,1920/$b.Width)
$o=New-Object Drawing.Bitmap ([int]($b.Width*$s)),([int]($b.Height*$s)); $h=[Drawing.Graphics]::FromImage($o); $h.InterpolationMode='HighQualityBicubic'; $h.DrawImage($p,0,0,$o.Width,$o.Height); $o.Save('${f.replace(/'/g, "''")}',[Drawing.Imaging.ImageFormat]::Png)`;

// Windows does not keep the mark that says a file is a program, so a copied one gets it back.
const program = f => { const b = Buffer.alloc(4); const h = fs.openSync(f, 'r'); try { fs.readSync(h, b, 0, 4, 0); } finally { fs.closeSync(h); } return b.toString('latin1', 0, 2) === '#!' || ['7f454c46', 'cffaedfe', 'cafebabe', 'cefaedfe'].includes(b.toString('hex')); };

const KEYS = 48 * 36e5; // how long a start is remembered
// Puts a file in its place in one step: whoever reads it finds the old one or the new one, never a half.
function whole(file, text) { const t = file + '.new'; const h = fs.openSync(t, 'w', 0o600); try { fs.writeFileSync(h, text); fs.fsyncSync(h); } finally { fs.closeSync(h); } fs.renameSync(t, file); }
const opened = fd => ({ fd, fs: { open: fs.open, read: fs.read, close: (_, ok) => process.nextTick(ok, null) } }); // for reading an open file more than once: who opened it closes it
const gone = s => new Promise(ok => { if (s.closed) return ok(); s.once('close', ok); s.destroy(); }); // when the last piece asked from the disk is here: only then its file may be closed
const sum = async (file, end, p, fd) => { const h = crypto.createHash('sha256'); if (end === 0) return h; const s = fs.createReadStream(file, { start: 0, ...(end ? { end: end - 1 } : {}), ...(fd === undefined ? {} : opened(fd)) }); try { for await (const d of s) { h.update(d); if (p) p.at = Date.now(); if (p?.over?.()) break; } } finally { await gone(s); } return h; }; // p.at: when it last got on; over: nobody waits for it any more; fd: the file as it was opened, also when another one has its name by now
// Work that can take long before there is an answer. As long as it gets on, the other side hears so every few seconds and does not give up, however long it takes.
const patient = (r, p, work) => { let at; const t = setInterval(() => { if (p.at !== at && !r.headersSent && !r.destroyed) { at = p.at; r.writeProcessing(); } }, T.still / 6); return work.finally(() => clearInterval(t)); };
const unchanged = (fd, s) => { const n = fs.fstatSync(fd); return n.size === s.size && n.mtimeMs === s.mtimeMs; };
const BUILD = (() => { try { return JSON.parse(fs.readFileSync(path.join(__dirname, '..', 'build.json'), 'utf8')).build; } catch { return undefined; } })(); // written by build.cjs: which version this is
const PARTS = '.uniroof-parts'; // in the shared folder: files that are on their way
class Worker {
  // log: a file that remembers which starts were taken, so that none is taken twice, also after Uniroof was started again here.
  constructor(root, log) { this.root = root; this.jobs = new Map(); this.seq = 0; this.changed = () => {}; this.boot = crypto.randomBytes(2).toString('hex'); this.log = log; this.keys = new Map(); this.short = Date.now(); if (log) this.recall(); }
  // Reads that list. When it is there but cannot be read, nothing may start until it can: a start could be the second one.
  recall() {
    let text = ''; try { text = fs.readFileSync(this.log, 'utf8'); } catch (e) { if (e.code !== 'ENOENT') return; } this.known = true; const now = Date.now(); let old = 0;
    for (const l of text.split('\n')) { const m = /^(\S*) ([\w-]{8,64})(?: (\d{13}))?$/.exec(l); if (!m) continue; const at = Number(m[3]) || now; if (now - at > KEYS) old++; else this.keys.set(`${m[1]} ${m[2]}`, { at }); } // a line that was cut off is left out: that start did not run
    if (old) this.shorten();
  }
  // Leaves out what is older than two days; a sender gives up long before. The old list stays until the new one is complete.
  shorten() { const now = Date.now(); for (const [k, v] of this.keys) if (now - v.at > KEYS) this.keys.delete(k); this.short = now; if (this.log) try { whole(this.log, [...this.keys].map(([k, v]) => `${k} ${v.at}\n`).join('')); } catch { /* the longer one is as good */ } }
  // key: made by the sender for one start. The same key is the same start, however often it arrives.
  keyed(by, key) { if (key === undefined) return null; if (!/^[\w-]{8,64}$/.test(key)) throw fail(400, 'That was not understood.'); return `${by} ${key}`; }
  // What is known of a start here, for 48 hours. Nothing is said, and nothing starts, before the list has been read.
  entry(name) {
    if (this.log && !this.known) this.recall(); if (this.log && !this.known) throw fail(503, 'That computer cannot read which commands it has started, so it is not known whether this one ran there. It starts nothing until it can read them.');
    const v = this.keys.get(name); if (v && Date.now() - v.at > KEYS) { this.keys.delete(name); return; } return v;
  }
  // Written down for good before anything starts. If that fails, it does not start.
  took(name, id) {
    const at = Date.now(); if (at - this.short > 36e5) this.shorten(); if (this.keys.size >= 50000) throw fail(429, 'Too many commands were started there in two days.');
    if (this.log) try { const h = fs.openSync(this.log, 'a', 0o600); try { fs.writeFileSync(h, `\n${name} ${at}\n`); fs.fsyncSync(h); } finally { fs.closeSync(h); } } // the first line break ends a line that was cut off
    catch (e) { throw fail(503, `That computer cannot write down which commands it has started (${e.code || e.message}), and without that one could run twice.`); }
    this.keys.set(name, { at, id });
  }
  // The job a question is about. 404: never heard of it. 410: it was started here, but its result is gone.
  which({ id, key }, by) {
    const name = this.keyed(by, key), known = name && this.entry(name); if (known) { const at = known.id; if (!this.jobs.has(at)) throw fail(410, at === 'stopped' ? 'It was stopped before it began.' : 'That command was started here, but its result is gone: Uniroof was closed here since, or it ended long ago.'); id = at; }
    else if (name && id === undefined || this.jobs.get(id)?.by !== by) throw fail(404, 'There is no such command.'); return id;
  }
  // Only real files and folders inside the shared folder; a link that leads out of it does not count.
  inside(rel) {
    fs.mkdirSync(this.root, { recursive: true }); const root = fs.realpathSync(this.root); rel = String(rel || '.').replace(/\\/g, '/'); const full = path.resolve(root, rel); const within = p => p === root || p.startsWith(root + path.sep);
    if (rel.includes('\0') || WIN && /:/.test(rel) || !within(full)) throw fail(400, 'Only paths inside the shared folder can be used.');
    let p = full; while (!fs.existsSync(p)) p = path.dirname(p); if (!within(fs.realpathSync(p))) throw fail(400, 'Only paths inside the shared folder can be used.'); return full;
  }
  async info() {
    if (this.gpu === undefined) this.gpu = (WIN ? await ps('(Get-CimInstance Win32_VideoController | Where-Object AdapterRAM).Name -join ", "') : MAC ? await ask('/bin/sh', ['-c', "system_profiler SPDisplaysDataType | awk -F': ' '/Chipset Model/{print $2}' | paste -sd, -"]) : await ask('/bin/sh', ['-c', "lspci 2>/dev/null | sed -n 's/.*\\(VGA\\|3D\\)[^:]*: //p' | paste -sd, -"])).out;
    const c = os.cpus(); return { name: os.hostname().replace(/\.local$/, ''), system: WIN ? os.version() : MAC ? 'macOS' : 'Linux', platform: process.platform, arch: os.arch(), cpu: c[0]?.model.trim(), cores: c.length, memoryGB: Math.round(os.totalmem() / 2 ** 30), freeGB: Math.round(await free() / 2 ** 30), gpu: this.gpu, folder: this.root, shell: WIN ? 'PowerShell' : MAC ? 'zsh' : 'sh', uniroof: BUILD, running: this.running() };
  }
  running() { return [...this.jobs.values()].filter(j => j.state === 'running').map(j => ({ id: j.id, command: j.command, by: j.by, started: j.started, waiting: j.waiting })); }
  // may: asks somebody at this computer first; the time starts when they have said yes.
  run({ command, folder, seconds, key }, by = '', may) {
    const name = this.keyed(by, key); if (name && this.entry(name)) return { ...this.job(this.which({ key }, by)), again: true };
    if (typeof command !== 'string' || !command.trim()) throw fail(400, 'No command was given.');
    const cwd = this.inside(folder); fs.mkdirSync(cwd, { recursive: true }); const limit = Math.min(Math.max(Number(seconds) || 120, 1), 4 * 3600);
    // Twelve places, and four more only for what its own time limit ends within a minute, so that a short look gets through while the others wait in a line.
    const quick = !may && limit <= 60; const busy = [...this.jobs.values()].filter(j => j.state === 'running'); if (busy.length >= 16 || !quick && busy.filter(j => !j.quick).length >= 12) throw fail(429, quick ? 'Sixteen commands are already running there.' : 'Twelve commands are already running there. Four more places are kept for short ones that may take 60 seconds at most.'); const id = `j${++this.seq}-${this.boot}`;
    if (name) try { this.took(name, id); } catch (e) { e.message = 'It was not started. ' + e.message; throw e; } const j = { id, command, folder: cwd, by, started: Date.now(), state: 'running', quick, waiting: !!may, out: '', cpu: [], gpu: [], memory: 0 }; this.jobs.set(j.id, j); j.done = new Promise(r => { j.finish = r; }); let t;
    const end = j.end = (state, exit) => { if (j.state !== 'running') return; j.state = state; j.waiting = false; j.exit = exit; j.ended = Date.now(); clearTimeout(t); j.finish(); this.changed(); this.forget(); };
    const begin = () => {
    if (j.state !== 'running') return; j.waiting = false; j.started = Date.now(); try { const p = j.p = WIN ? spawn(POWERSHELL, ['-NoProfile', '-NonInteractive', '-ExecutionPolicy', 'Bypass', '-Command', `[Console]::OutputEncoding=[Text.Encoding]::UTF8; $ProgressPreference='SilentlyContinue'\n${command}\nif ($null -ne $LASTEXITCODE) { exit $LASTEXITCODE }`], { cwd, env: cleanEnv(), windowsHide: true, stdio: ['ignore', 'pipe', 'pipe'] })
      : spawn(MAC ? '/bin/zsh' : '/bin/sh', ['-lc', command], { cwd, env: cleanEnv(), detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
    p.on('error', e => { j.out += e.message; end('failed', -1); }); for (const s of [p.stdout, p.stderr]) { s.setEncoding('utf8'); s.on('data', d => { j.out = (j.out + d).slice(-200000); }); }
    t = setTimeout(() => this.stop(j.id, 'time is up'), limit * 1000); p.on('exit', code => setTimeout(() => end(j.why || 'done', code), 150)); } catch (e) { j.out += e.message; end('failed', -1); j.p?.kill(); } this.measure(); this.changed(); // one that cannot even be started ends at once and gives its place back
    };
    if (may) Promise.resolve(may(j)).then(ok => ok ? begin() : end('not allowed by the person at that computer', null), () => end('not allowed by the person at that computer', null)); else begin(); this.changed(); return this.job(j.id);
  }
  // The last sixty results stay, by the time they ended. Older ones go once they were handed over; one that nobody has read yet stays longer, and one that somebody waits for always.
  forget() { [...this.jobs.values()].filter(j => j.state !== 'running').sort((a, b) => b.ended - a.ended).forEach((j, n) => { if (!j.waiters && (n >= 240 || n >= 60 && j.read)) this.jobs.delete(j.id); }); }
  // Processor, memory and (NVIDIA) graphics use of the whole computer while something runs.
  async measure() {
    if (this.measuring) return; this.measuring = true; const cpu = () => os.cpus().reduce((a, c) => { const t = Object.values(c.times).reduce((x, y) => x + y); return [a[0] + t - c.times.idle, a[1] + t]; }, [0, 0]); let was = cpu();
    while (this.running().length) {
      await sleep(1000); const now = cpu(); const use = Math.round(100 * (now[0] - was[0]) / Math.max(1, now[1] - was[1])); was = now; const used = (os.totalmem() - await free()) / 2 ** 30; let g = null; if (MAC) { const v = macGpu((await ask('/usr/sbin/ioreg', ['-r', '-d', '1', '-c', 'IOAccelerator'], 4000)).out); if (v !== null) g = [v]; }
      else if (this.nvidia !== false) { const r = await ask('nvidia-smi', ['--query-gpu=utilization.gpu,memory.used', '--format=csv,noheader,nounits'], 4000); this.nvidia = r.ok; if (r.ok) g = r.out.split('\n')[0].split(',').map(Number); }
      for (const j of this.jobs.values()) if (j.state === 'running') { j.cpu.push(use); if (j.cpu.length > 14400) j.cpu.shift(); j.memory = Math.max(j.memory, used); if (g) { j.gpu.push(g[0]); if (j.gpu.length > 14400) j.gpu.shift(); if (g[1]) j.video = Math.max(j.video || 0, g[1] / 1024); } }
    }
    this.measuring = false;
  }
  job(id) {
    const j = this.jobs.get(id); if (!j) throw fail(404, 'There is no such command.'); const avg = l => l.length ? Math.round(l.reduce((a, b) => a + b) / l.length) : null, top = l => l.length ? Math.max(...l) : null;
    return { id, command: j.command, state: j.state, waiting: j.waiting, exit: j.exit, seconds: Math.round(((j.ended || Date.now()) - j.started) / 100) / 10, out: j.out, use: { cpu: avg(j.cpu), cpuTop: top(j.cpu), memoryGB: Math.round(j.memory * 10) / 10, gpu: avg(j.gpu), gpuTop: top(j.gpu), videoGB: j.video ? Math.round(j.video * 10) / 10 : null } };
  }
  async wait(id, ms, gone) { // gone: the one who asked hung up
    const j = this.jobs.get(id); let left = false; gone?.then(() => { left = true; });
    if (j?.state === 'running') { let t; j.waiters = (j.waiters || 0) + 1; try { await Promise.race([j.done, new Promise(r => { t = setTimeout(r, Math.min(ms || 0, 600000)); }), ...(gone ? [gone] : [])]); } finally { j.waiters--; clearTimeout(t); } }
    const r = this.job(id); if (j.state !== 'running' && !left) j.read = true; return r;
  }
  stop(id, why = 'stopped') {
    const j = this.jobs.get(id); if (!j || j.state !== 'running') return; j.why = why; if (!j.p) return j.end(why, null);
    if (WIN) execFile(path.join(process.env.SystemRoot || 'C:\\Windows', 'System32', 'taskkill.exe'), ['/T', '/F', '/PID', String(j.p.pid)], { windowsHide: true }, () => {}); else { try { process.kill(-j.p.pid, 'SIGTERM'); } catch { /* ended */ } setTimeout(() => { if (j.state === 'running') try { process.kill(-j.p.pid, 'SIGKILL'); } catch { /* ended */ } }, 3000).unref(); }
  }
  stopAll() { for (const j of this.running()) this.stop(j.id); }
  async list(rel, skip) { // skip: leaves out what is made again on each computer (team.cjs)
    // every file under a folder, with size and time, so that only what changed is copied
    const top = this.inside(rel); const out = []; if (!fs.existsSync(top)) return out; if (fs.statSync(top).isFile()) { const s = fs.statSync(top); return [{ path: '', size: s.size, time: Math.round(s.mtimeMs) }]; }
    const rest = breaks(); const todo = ['']; while (todo.length) { const d = todo.pop(); for (const e of await fs.promises.readdir(path.join(top, d), { withFileTypes: true }).catch(e => { if (d && e.code === 'ENOENT') return []; throw e; })) { if (skip?.has(e.name) || e.name === PARTS) continue; await rest(); const p = d ? d + '/' + e.name : e.name; if (e.isDirectory()) todo.push(p); else if (e.isFile() && !e.name.endsWith('.uniroof-part')) { const s = fs.statSync(path.join(top, p), { throwIfNoEntry: false }); if (!s) continue; /* deleted meanwhile */ out.push({ path: p, size: s.size, time: Math.round(s.mtimeMs) }); if (out.length > 200000) throw fail(413, 'That folder has more than 200,000 files.'); } } }
    return out;
  }
  // The screen as fast as this system hands out pictures; only used where Uniroof itself does not run.
  async picture() {
    if (!MAC) return this.screen(); const f = path.join(os.tmpdir(), `uniroof-${crypto.randomUUID()}.jpg`);
    try { await ask('/usr/sbin/screencapture', ['-x', '-C', '-m', '-t', 'jpg', f]); await ask('/usr/bin/sips', ['-Z', '1920', '-s', 'formatOptions', '65', f]); return fs.readFileSync(f); } finally { fs.rmSync(f, { force: true }); }
  }
  async screen() {
    const f = path.join(os.tmpdir(), `uniroof-${crypto.randomUUID()}.png`); let r;
    try {
      if (WIN) r = await ps(SCREEN(f));
      else if (MAC) {
        const ok = await ask('/usr/bin/osascript', ['-l', 'JavaScript', '-e', 'ObjC.import("CoreGraphics"); $.CGPreflightScreenCaptureAccess() || $.CGRequestScreenCaptureAccess()']);
        if (ok.out === 'false') throw fail(403, 'This Mac does not allow pictures of its screen yet. On the Mac: System Settings, Privacy & Security, Screen & System Audio Recording, turn on the app that runs this (usually Terminal), then start it again.');
        r = await ask('/usr/sbin/screencapture', ['-x', '-t', 'png', f]); if (r.ok) await ask('/usr/bin/sips', ['-Z', '1920', f]);
      } else r = await ask('/bin/sh', ['-c', `gnome-screenshot -f '${f}' || grim '${f}' || scrot '${f}' || import -window root '${f}'`]);
      if (!fs.existsSync(f)) throw fail(500, 'No picture could be taken. The computer may be locked or its screen off. ' + r.err.slice(-200)); return fs.readFileSync(f);
    } finally { fs.rmSync(f, { force: true }); }
  }
}

// --- the screen without Uniroof: one picture after another, and on a Mac its mouse and keys -----------------------------
const MACKEYS = Object.fromEntries('KeyA KeyS KeyD KeyF KeyH KeyG KeyZ KeyX KeyC KeyV IntlBackslash KeyB KeyQ KeyW KeyE KeyR KeyY KeyT Digit1 Digit2 Digit3 Digit4 Digit6 Digit5 Equal Digit9 Digit7 Minus Digit8 Digit0 BracketRight KeyO KeyU BracketLeft KeyI KeyP Enter KeyL KeyJ Quote KeyK Semicolon Backslash Comma Slash KeyN KeyM Period Tab Space Backquote Backspace - Escape MetaRight MetaLeft ShiftLeft CapsLock AltLeft ControlLeft ShiftRight AltRight ControlRight'.split(' ').map((k, i) => [k, i]));
Object.assign(MACKEYS, { NumpadDecimal: 65, NumpadMultiply: 67, NumpadAdd: 69, NumpadDivide: 75, NumpadEnter: 76, NumpadSubtract: 78, Numpad0: 82, Numpad1: 83, Numpad2: 84, Numpad3: 85, Numpad4: 86, Numpad5: 87, Numpad6: 88, Numpad7: 89, Numpad8: 91, Numpad9: 92, F5: 96, F6: 97, F7: 98, F3: 99, F8: 100, F9: 101, F11: 103, F10: 109, F12: 111, Home: 115, PageUp: 116, Delete: 117, F4: 118, End: 119, F2: 120, PageDown: 121, F1: 122, ArrowLeft: 123, ArrowRight: 124, ArrowDown: 125, ArrowUp: 126 });
const HANDS = `ObjC.import('CoreGraphics'); ObjC.import('Foundation'); ObjC.import('ApplicationServices'); ObjC.import('stdio');
let ok = true; try { ObjC.bindFunction('AXIsProcessTrusted', ['bool', []]); ok = $.AXIsProcessTrusted(); } catch (e) {} if (!ok) { $.puts('untrusted'); $.fflush(null); }
const b = $.CGDisplayBounds($.CGMainDisplayID()); const input = $.NSFileHandle.fileHandleWithStandardInput; let rest = '', down = {}, at = $.CGPointMake(0, 0), flags = 0; const post = e => $.CGEventPost(0, e);
const one = m => {
  if (m.at) at = $.CGPointMake(m.at[0], m.at[1]); else if (m.x !== undefined) at = $.CGPointMake(b.origin.x + m.x * b.size.width, b.origin.y + m.y * b.size.height);
  if (m.m === 'move') { const h = down[0] ? 0 : down[2] ? 2 : down[1] ? 1 : -1; post($.CGEventCreateMouseEvent(null, h === 0 ? 6 : h === 2 ? 7 : h === 1 ? 27 : 5, at, h === 2 ? 1 : h === 1 ? 2 : 0)); }
  else if (m.m === 'down' || m.m === 'up') { const d = m.m === 'down'; down[m.b] = d; const e = $.CGEventCreateMouseEvent(null, m.b === 0 ? (d ? 1 : 2) : m.b === 2 ? (d ? 3 : 4) : (d ? 25 : 26), at, m.b === 2 ? 1 : m.b === 1 ? 2 : 0); $.CGEventSetIntegerValueField(e, 1, m.n || 1); if (flags) $.CGEventSetFlags(e, flags); post(e); }
  else if (m.m === 'wheel') post($.CGEventCreateScrollWheelEvent2(null, 0, 2, Math.round(-m.dy), Math.round(-m.dx), 0));
  else if (m.k) { flags = m.flags; const e = $.CGEventCreateKeyboardEvent(null, m.key, m.k === 'down'); $.CGEventSetFlags(e, flags); post(e); }
};
for (;;) { const d = input.availableData; if (Number(d.length) === 0) break; rest += ObjC.unwrap($.NSString.alloc.initWithDataEncoding(d, 4)); const l = rest.split('\\n'); rest = l.pop(); for (const s of l) try { one(JSON.parse(s)); } catch (e) {} }`;
class MacHands {
  constructor(note, area) { this.area = area; this.held = new Map(); this.buttons = new Set(); const p = this.p = spawn('/usr/bin/osascript', ['-l', 'JavaScript', '-e', HANDS], { stdio: ['pipe', 'pipe', 'ignore'] }); p.on('error', () => {}); p.stdin.on('error', () => {}); p.stdout.on('data', d => { if (/untrusted/.test(d)) note('This Mac does not let others use its mouse and keys yet. On the Mac: System Settings, Privacy & Security, Accessibility, turn on ' + (process.versions.electron ? 'Uniroof' : 'the app that runs this (usually Terminal)') + ', then connect again.'); }); }
  tell(m) { this.p.stdin.write(JSON.stringify(m) + '\n'); }
  get flags() { const h = k => this.held.has(k + 'Left') || this.held.has(k + 'Right'); return (h('Shift') ? 0x20000 : 0) | (h('Control') ? 0x40000 : 0) | (h('Alt') ? 0x80000 : 0) | (h('Meta') ? 0x100000 : 0); }
  // area: the shown screen in points, when it is not simply the first one
  spot(x, y) { const c = v => Math.min(1, Math.max(0, v)); const a = this.area?.(); return a ? { at: [a.x + c(x) * (a.width - 1), a.y + c(y) * (a.height - 1)] } : { x: c(x), y: c(y) }; }
  do(m) {
    if (m.release) { for (const c of [...this.held.keys()]) this.do({ k: 'up', code: c }); for (const b of [...this.buttons]) this.do({ m: 'up', b }); return; } const num = v => Number.isFinite(v) ? v : 0;
    if (['move', 'down', 'up', 'wheel'].includes(m.m)) { if (m.m === 'down') this.buttons.add(m.b); if (m.m === 'up') this.buttons.delete(m.b); this.tell({ m: m.m, b: [0, 1, 2].includes(m.b) ? m.b : 0, n: num(m.n), dx: num(m.dx), dy: num(m.dy), ...(m.x === undefined ? {} : this.spot(num(m.x), num(m.y))) }); }
    else if (m.k && Object.hasOwn(MACKEYS, m.code)) { if (m.k === 'down') this.held.set(m.code, 1); else this.held.delete(m.code); this.tell({ k: m.k === 'down' ? 'down' : 'up', key: MACKEYS[m.code], flags: this.flags }); }
  }
  stop() { this.do({ release: true }); this.p.stdin.end(); setTimeout(() => this.p.kill(), 1000).unref(); }
}
async function pictures({ pipe, may, host }) {
  await host.worker.screen(); let sent = 0, last = '', wake = () => {}; const hands = MAC && may.screen === 'use' ? new MacHands(text => pipe.say({ note: text })) : null; pipe.on('close', () => { hands?.stop(); wake(); });
  pipe.say({ hello: { name: os.hostname().replace(/\.local$/, ''), screens: [], control: !!hands } }); pipe.on('message', m => { if (m.ack) { sent = Math.max(0, sent - 1); wake(); } else hands?.do(m); });
  while (pipe.open) { if (sent > 1) { await new Promise(r => { wake = r; setTimeout(r, 2000); }); continue; } const b = await host.worker.picture(); const h = hash(b); if (h === last) { await sleep(150); continue; } last = h; sent++; pipe.bytes(b); }
}

// --- the side that is used -----------------------------------------------------------------------------------------
class Host {
  constructor(dir, { root = path.join(os.homedir(), 'Uniroof Shared'), told = () => {}, answered = () => {}, hooks = {}, first = 'ask' } = {}) { // hooks: what only Uniroof itself can do (chats, screen, media, attach)
    this.hooks = hooks; this.answered = answered; this.first = first; this.views = new Set(); this.asking = new Map(); this.paused = new Set();
    this.dir = dir; this.me = identity(dir); this.file = path.join(dir, 'guests.json'); try { this.guests = JSON.parse(fs.readFileSync(this.file, 'utf8')); } catch { this.guests = []; } this.worker = new Worker(root, path.join(dir, 'started.txt')); this.parts = new Map(); this.told = told; this.worker.changed = () => told({ type: 'jobs' });
  }
  save() { fs.writeFileSync(this.file, JSON.stringify(this.guests, null, 1), { mode: 0o600 }); }
  offer() { this.code = { text: newCode(), until: Date.now() + 600000, tries: 5 }; return this.code.text; }
  get open() { return this.code && this.code.until > Date.now() && this.code.tries > 0 ? this.code : null; }
  cut(id) { this.hooks.end?.(id); for (const j of this.worker.running()) if (j.by === id) this.worker.stop(j.id); for (const v of [...this.views]) if (v.guest === id) v.pipe.close(); for (const s of this.sockets || []) if (s.guest === id) s.destroy(); }
  remove(id) { this.guests = this.guests.filter(g => g.id !== id); this.paused.delete(id); this.save(); this.cut(id); this.told({ type: 'guests' }); }
  // A changed level counts at once: what is open is closed, and comes back with the new one. Commands go on unless they are no longer allowed.
  set(id, l) { const g = this.guests.find(g => g.id === id); if (!g) return; const was = level(g.may); g.may = level(l); if (g.may.chats !== 'full') delete g.approve; this.save(); if (!reach(g.may, 'chats', was.chats)) this.hooks.end?.(id); for (const s of this.sockets || []) if (s.guest === id && s.copying) s.destroy(); if (was.run !== 'off' && g.may.run === 'off') for (const j of this.worker.running()) if (j.by === id) this.worker.stop(j.id); for (const v of [...this.views]) if (v.guest === id) v.pipe.close(); this.told({ type: 'guests' }); }
  // Stop: everything others do here ends, and nobody comes back until the user says so (or starts Uniroof again).
  // Whether the project managers on that computer may answer approvals here. Only the window of this computer sets it; it is no part of a level, and gone as soon as its chats may do less than everything.
  approve(id, on) { const g = this.guests.find(g => g.id === id); if (!g) return; if (on && level(g.may).chats !== 'full') throw fail(403, 'First let its chats do everything here.'); if (on) g.approve = true; else delete g.approve; this.save(); this.told({ type: 'guests' }); }
  approves(id) { const g = this.guests.find(g => g.id === id); return !!g && g.approve === true && !this.paused.has(id) && level(g.may).chats === 'full'; }
  halt() { const l = this.guests.map(g => g.id); for (const id of l) this.paused.add(id); this.worker.stopAll(); for (const id of l) this.cut(id); this.told({ type: 'guests' }); return l; }
  // Single pictures of the screen count as looking for ten seconds, so that the sign and Stop are there.
  peek(g) { let v = [...this.views].find(v => v.peek && v.guest === g.id); if (!v) { v = { guest: g.id, name: g.name, kind: 'screen', peek: true, pipe: { close: () => { clearTimeout(v.t); this.views.delete(v); this.told({ type: 'views' }); } } }; this.views.add(v); this.told({ type: 'views' }); } clearTimeout(v.t); v.t = setTimeout(v.pipe.close, 10000); v.t.unref?.(); }
  resume(id) { this.paused.delete(id); this.told({ type: 'guests' }); }
  // A command waits for a yes at this computer, at most ten minutes.
  ask(guest, j) { return new Promise(done => { const end = (yes, who) => { if (!this.asking.delete(j.id)) return; clearTimeout(t); this.answered({ computer: guest.name, tool: 'command of a paired computer', command: j.command, answer: yes ? 'allow' : 'deny', via: 'unknown', ...who }); done(yes); this.told({ type: 'jobs' }); }; const t = setTimeout(end, 600000, false, { via: 'timeout, ten minutes' }); t.unref?.(); this.asking.set(j.id, { id: j.id, name: guest.name, guest: guest.id, command: visible(j.command), folder: j.folder, end }); j.done.then(() => end(false, { via: 'the command was stopped before' })); this.told({ type: 'ask', id: j.id, name: guest.name, command: visible(j.command), folder: j.folder }); }); }
  answer(job, yes, who) { this.asking.get(job)?.end(!!yes, who); }
  async start(port = PORT) {
    this.sweep(); this.tidying = setInterval(() => this.tidy(), T.keep / 6); this.tidying.unref?.(); const sockets = this.sockets = new Set(); this.server = https.createServer({ key: this.me.key, cert: this.me.cert, requestCert: true, rejectUnauthorized: false, minVersion: 'TLSv1.3' }, (q, r) => this.handle(q, r).catch(e => { if (!r.headersSent) { r.writeHead(e.status || 500, { 'content-type': 'application/json' }); r.end(JSON.stringify({ error: e.message })); } else r.destroy(); }));
    this.server.on('connection', s => { if (!/^(::ffff:)?(127\.|10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.|169\.254\.)/.test(s.remoteAddress || '')) s.destroy(); }); this.server.on('secureConnection', s => { alive(s); sockets.add(s); s.on('close', () => sockets.delete(s)); }); this.server.on('tlsClientError', () => {}); this.server.requestTimeout = 0;
    await new Promise((ok, bad) => { this.server.once('error', bad); this.server.listen(port, '0.0.0.0', ok); }); this.port = this.server.address().port;
    // Answers "who is there?" on the home network. Only a name is told; without pairing it opens nothing.
    this.finder = dgram.createSocket({ type: 'udp4', reuseAddr: true }); this.finder.on('error', () => {}); this.finder.on('message', (m, from) => { if (String(m) === 'uniroof?') this.finder.send(JSON.stringify({ uniroof: VERSION, name: os.hostname().replace(/\.local$/, ''), port: this.port, id: this.me.id, open: !!this.open }), from.port, from.address, () => {}); }); this.finder.bind(FIND); return this.port;
  }
  stop() { clearInterval(this.tidying); for (const g of this.guests) this.hooks.end?.(g.id); for (const v of [...this.views]) if (v.peek) v.pipe.close(); this.worker.stopAll(); this.server?.close(); for (const s of this.sockets || []) s.destroy(); this.sweep(); try { this.finder?.close(); } catch { /* closed */ } this.server = null; }
  async body(q, max = 1e6) { const l = []; let n = 0; for await (const b of q) { n += b.length; if (n > max) throw fail(413, 'Too much was sent.'); l.push(b); } try { return JSON.parse(Buffer.concat(l).toString() || '{}'); } catch { throw fail(400, 'That was not understood.'); } }
  async handle(q, r) {
    const cert = q.socket.getPeerCertificate(); if (!cert?.raw) throw fail(403, 'Not paired.'); const id = hash(cert.raw); const u = new URL(q.url, 'https://x'); const say = v => { r.writeHead(200, { 'content-type': 'application/json' }); r.end(JSON.stringify(v ?? {})); };
    if (q.method === 'POST' && u.pathname === '/pair') {
      const b = await this.body(q, 4000); const c = this.open; if (!c) throw fail(403, 'The code has run out. Look for a new one on that computer.'); if (this.pairing) throw fail(429, 'Another pairing is being checked. Try again.');
      this.pairing = true; c.tries--; try { if (!same(b.proof, await prove(c.text, 'guest', id, this.me.id))) throw fail(403, c.tries ? 'That is not the code shown on that computer.' : 'Too many wrong codes. Look for a new one on that computer.'); const proof = await prove(c.text, 'host', id, this.me.id); this.code = null;
        this.guests = [...this.guests.filter(g => g.id !== id), { id, name: String(b.name || 'A computer').replace(/[^\p{L}\p{N} ._-]/gu, '').slice(0, 40), since: Date.now(), may: level(this.first) }]; this.save(); say({ proof, name: (await this.worker.info()).name }); this.told({ type: 'paired', id, name: this.guests.at(-1).name }); } finally { this.pairing = false; if (!this.open) this.told({ type: 'code' }); } return;
    }
    let guest, may; const now = () => { guest = this.guests.find(g => g.id === id); if (!guest) throw fail(403, 'Not paired with that computer any more.'); q.socket.guest = id; if (this.paused.has(id)) throw fail(403, 'Someone at that computer stopped the connection. They can allow it again there, under Usage, Computers.'); may = level(guest.may); }; now(); // asked again after every wait: the level may have changed meanwhile
    q.socket.copying = ['/file', '/attach', '/media'].includes(u.pathname); const can = (what, need) => { if (!reach(may, what, need)) throw fail(403, `${REFUSED[what]} ${need === 'read' || need === 'see' ? 'seen' : need === 'write' ? 'changed' : 'used'} from here. That is decided on that computer.`); }; const w = this.worker;
    if (q.method === 'POST') {
      const b = ['/file', '/attach'].includes(u.pathname) || u.pathname.startsWith('/live/') ? null : await this.body(q); now();
      switch (u.pathname) {
        case '/info': return say({ ...(await w.info()), may, can: { chats: !!this.hooks.chats, screen: true, control: !!this.hooks.control, keys: true }, running: w.running().map(j => ({ ...j, by: this.guests.find(g => g.id === j.by)?.name })) });
        case '/run': { can('run', 'ask'); const j = w.run(b, id, may.run === 'on' ? null : j => this.ask(guest, j)); if (!j.waiting && !j.again) this.told({ type: 'run', name: guest.name, command: b.command }); return say(j); }
        case '/job': { const j = await w.wait(w.which(b, id), b.wait, new Promise(done => r.once('close', done))); now(); return say(j); }
        case '/stop': { // a start that is still on its way is not taken any more
          const name = w.keyed(id, b.key); if (name && b.id === undefined) try { if (!w.entry(name)) { w.took(name, 'stopped'); return say({}); } } catch (e) { w.keys.set(name, { at: Date.now(), id: 'stopped' }); throw e; } return say(w.stop(w.which(b, id))); }
        case '/part': { can('files', 'write'); const get = () => this.parts.get(`${id} ${b.id}`); let p = get(); if (p?.busy) { await patient(r, p, p.cut()); p = get(); } now(); can('files', 'write'); return say({ have: p?.have || 0, sha256: p?.sha256 }); }
        case '/list': { can('files', 'read'); const l = await w.list(b.path, b.skip ? require('./team.cjs').SKIP : null); now(); can('files', 'read'); return say(l); }
        case '/live/chats': case '/live/screen': case '/live/team': return this.join(q, r, guest, may, can, u.pathname.slice(6));
        case '/attach': { can('chats', 'use'); if (!this.hooks.attach) throw fail(404, 'There are no chats on that computer.'); const to = this.hooks.attach(u.searchParams.get('name')); await this.keep(q, to, 200e6); now(); can('chats', 'use'); return say({ path: to }); }
        case '/bye': say({}); return this.remove(id);
        case '/file': {
          can('files', 'write'); const to = w.inside(u.searchParams.get('path')); if (u.searchParams.has('id')) return say({ sha256: await this.take(q, r, id, to, u.searchParams, () => { now(); can('files', 'write'); w.inside(u.searchParams.get('path')); }) }); const part = to + '.uniroof-part'; fs.mkdirSync(path.dirname(to), { recursive: true }); const h = crypto.createHash('sha256'); const out = fs.createWriteStream(part);
          try { await new Promise((ok, bad) => { q.on('data', d => h.update(d)); q.on('error', bad); q.on('aborted', () => bad(fail(400, 'The copy was cut off.'))); out.on('error', bad); out.on('finish', ok); q.pipe(out); }); now(); can('files', 'write'); const was = u.searchParams.get('was'); if (was) { const s = fs.existsSync(to) && fs.statSync(to); if ((s ? `${s.size},${Math.round(s.mtimeMs)}` : 'none') !== was) throw fail(409, 'That file was changed there in the meantime.'); } if (!WIN && program(part)) fs.chmodSync(part, 0o755); fs.renameSync(part, to); } catch (e) { out.destroy(); fs.rmSync(part, { force: true }); throw e; }
          const t = Number(u.searchParams.get('time')); if (t) fs.utimesSync(to, new Date(t), new Date(t)); return say({ sha256: h.digest('hex') });
        }
      }
    }
    if (q.method === 'GET' && u.pathname === '/screen') { can('screen', 'see'); const b = await w.screen(); now(); can('screen', 'see'); this.peek(guest); this.told({ type: 'screen', name: guest.name }); r.writeHead(200, { 'content-type': 'image/png' }); return r.end(b); }
    if (q.method === 'GET' && u.pathname === '/file') { can('files', 'read'); const f = w.inside(u.searchParams.get('path')); if (!fs.existsSync(f) || !fs.statSync(f).isFile()) throw fail(404, 'There is no such file.');
      const sums = u.searchParams.has('sum'), fd = sums ? fs.openSync(f, 'r') : null; try { // one opened file from the check to the last byte: another one that gets its name meanwhile is not mixed in
      const s = sums ? fs.fstatSync(fd) : fs.statSync(f); const as = `${s.size},${Math.round(s.mtimeMs)}`; const from = u.searchParams.get('as') === as ? Math.min(Math.max(Math.floor(Number(u.searchParams.get('from'))) || 0, 0), s.size) : 0; // goes on where a copy stopped, if it is still the same file
      if (sums) { // the sum of the whole file comes after it, so that the other side can check it before it replaces anything
        const p = { over: () => r.destroyed }; const h = await patient(r, p, sum(f, from, p, fd)); if (r.destroyed) return; let n = from; r.writeHead(200, { 'content-type': 'application/octet-stream', 'x-size': s.size, 'x-from': from, 'x-as': as, trailer: 'x-sha256' }); r.flushHeaders(); // first what the other side has already
        const file = from < s.size && fs.createReadStream(f, { ...opened(fd), start: from, end: s.size - 1 }); try { if (file) for await (const d of file) { if (r.destroyed) return; h.update(d); n += d.length; if (!r.write(d)) await new Promise(ok => { const go = () => { r.off('drain', go); r.off('close', go); ok(); }; r.on('drain', go); r.on('close', go); if (r.destroyed) go(); }); } } catch { return r.destroy(); } finally { if (file) await gone(file); }
        if (n !== s.size || !unchanged(fd, s)) return r.destroy(); r.addTrailers({ 'x-sha256': h.digest('hex') }); return r.end();
      }
      r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': s.size - from, 'x-from': from, 'x-as': as }); return from === s.size ? r.end() : fs.createReadStream(f, { start: from, end: s.size - 1 }).on('error', () => r.destroy()).pipe(r); } finally { if (sums) fs.closeSync(fd); } }
    if (q.method === 'GET' && u.pathname === '/media') { can('chats', 'read'); const f = this.hooks.media?.(may, u.searchParams.get('path'), u.searchParams.get('chat')); if (!f || !fs.existsSync(f)) throw fail(404, 'There is no such picture.');
      if (u.searchParams.has('from')) { const { size } = fs.statSync(f); const from = Math.floor(Number(u.searchParams.get('from'))), n = Math.min(Math.floor(Number(u.searchParams.get('most'))), size - from, 8e6); if (!(from >= 0 && n > 0)) throw fail(416, 'The film has no such part.'); r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': n, 'x-size': size }); return fs.createReadStream(f, { start: from, end: from + n - 1 }).on('error', () => r.destroy()).pipe(r); }
      r.writeHead(200, { 'content-type': 'application/octet-stream', 'content-length': fs.statSync(f).size }); return fs.createReadStream(f).on('error', () => r.destroy()).pipe(r); }
    throw fail(404, 'That is not something this version can do.');
  }
  // A file that may come in pieces: when the line breaks, what arrived stays an hour for the rest. It gets its place only when it is whole.
  async take(q, r, guest, to, o, may) {
    const id = o.get('id'), size = Number(o.get('size')), from = Number(o.get('from')) || 0; if (!/^[0-9a-f]{32}$/.test(id) || !(size >= 0)) throw fail(400, 'That was not understood.');
    const key = `${guest} ${id}`; let p = this.parts.get(key); if (p?.busy) { await patient(r, p, p.cut()); p = this.parts.get(key); } if (p?.sha256) { q.resume(); return p.sha256; } may(); // the request before this one may have finished it
    if (!p) { p = { have: 0, file: path.join(this.worker.inside(PARTS), hash(key).slice(0, 32)) }; this.parts.set(key, p); } if (from !== p.have) throw fail(416, 'The copy has to go on from another place.');
    const drop = () => { this.parts.delete(key); this.clear(p.file); }; p.at = Date.now(); let done; p.busy = new Promise(r => { done = r; }); const { busy } = p; p.cut = () => { q.destroy(); return busy; };
    try {
      fs.mkdirSync(path.dirname(p.file), { recursive: true }); const out = fs.createWriteStream(null, { fd: fs.openSync(p.file, from ? 'r+' : 'w'), start: from });
      await new Promise((ok, bad) => { q.on('data', d => { p.have += d.length; if (!out.write(d)) { q.pause(); out.once('drain', () => q.resume()); } }); for (const e of ['end', 'close', 'error']) q.on(e, () => out.end()); out.on('error', bad); out.on('close', ok); });
      if (!q.complete) throw fail(400, 'The copy was cut off.'); if (p.have !== size) throw fail(400, 'The file changed while it was copied.');
      const sha256 = (await patient(r, p, sum(p.file, undefined, p))).digest('hex'); if (q.trailers['x-sha256'] !== sha256) throw fail(422, 'The file did not arrive whole, so the one that was there stays.'); // what the sender read, against what is on the disk here
      may(); const was = o.get('was'); if (was) { const s = fs.existsSync(to) && fs.statSync(to); if ((s ? `${s.size},${Math.round(s.mtimeMs)}` : 'none') !== was) throw fail(409, 'That file was changed there in the meantime.'); }
      if (!WIN && program(p.file)) fs.chmodSync(p.file, 0o755); fs.mkdirSync(path.dirname(to), { recursive: true }); try { fs.renameSync(p.file, to); } catch (e) { if (e.code !== 'EXDEV') throw e; const near = to + '.uniroof-part'; try { fs.copyFileSync(p.file, near); fs.renameSync(near, to); } catch (e) { fs.rmSync(near, { force: true }); throw e; } } const t = Number(o.get('time')); if (t) fs.utimesSync(to, new Date(t), new Date(t)); this.clear(p.file);
      this.parts.set(key, { have: size, sha256, at: Date.now() }); return sha256; // enough to answer the sender again, should it miss the first answer
    } catch (e) { if (q.complete || e.code) drop(); throw e; } finally { p.busy = p.cut = null; p.at = Date.now(); done(); }
  }
  clear(file) { try { fs.rmSync(file, { force: true }); fs.rmdirSync(path.dirname(file)); } catch { /* others are still on their way */ } }
  tidy() { for (const [k, p] of this.parts) if (!p.busy && Date.now() - p.at > T.keep) { this.parts.delete(k); if (p.file) this.clear(p.file); } }
  sweep() { this.parts.clear(); try { fs.rmSync(this.worker.inside(PARTS), { recursive: true, force: true }); } catch { /* the next start clears it */ } }
  async keep(q, to, max) { let n = 0; const s = new Transform({ transform(d, _, next) { n += d.length; next(n > max ? fail(413, 'That file is too large.') : null, d); } }); try { await require('node:stream/promises').pipeline(q, s, fs.createWriteStream(to)); } catch (e) { fs.rmSync(to, { force: true }); throw e; } }
  // Chats or the screen, for as long as the other side keeps its window open.
  join(q, r, guest, may, can, kind) {
    const team = kind === 'team'; can(kind === 'screen' ? kind : 'chats', kind === 'screen' ? 'see' : team ? 'use' : 'read'); const hook = kind !== 'screen' ? this.hooks.chats : this.hooks.screen || pictures; if (!hook) throw fail(404, 'Only commands, files and the screen can be used there: its chats need Uniroof itself.');
    if ([...this.views].filter(v => v.guest === guest.id && !v.peek && v.kind !== 'team').length >= 6) throw fail(429, 'Too many windows are open on that computer already.'); if (team) for (const v of [...this.views]) if (v.guest === guest.id && v.kind === 'team') v.pipe.close(); // the newest one counts
    q.socket.setNoDelay(true); r.writeHead(200, { 'content-type': 'application/octet-stream' }); r.flushHeaders();
    const pipe = new Pipe(q, r, kind === 'screen' && may.screen === 'use' ? 45e6 : 8e6); const v = { guest: guest.id, name: guest.name, kind: kind === 'screen' && may.screen === 'use' ? 'control' : kind, pipe }; this.views.add(v); pipe.on('close', () => { this.views.delete(v); this.told({ type: 'views' }); }); this.told({ type: 'views', name: guest.name, opened: team ? undefined : v.kind });
    Promise.resolve(hook({ pipe, guest, may, host: this, team })).catch(e => { pipe.say({ error: e.message }); setTimeout(() => pipe.close(), 300); });
  }
}

// --- the side that uses it -----------------------------------------------------------------------------------------
const shut = () => Object.assign(new Error('The connection to that computer was closed.'), { code: 'closed' });
class Remote {
  // Three kinds of connections, so that none waits for another: short questions, waiting for a job (one each), and files.
  constructor(me, { address, port = PORT, id }) { Object.assign(this, { me, address, port, id }); [this.agent, this.waits, this.bulk] = [8, Infinity, 4].map(maxSockets => new https.Agent({ keepAlive: true, keepAliveMsecs: T.alive, maxSockets, maxCachedSessions: 0 })); }
  // Does something that may be repeated until an answer comes, through gaps in the line. Every real answer ends it, also a no. over: whether to give up,
  // by the time spent waiting (not by the clock, because the computer may have slept); moved: how far a copy is.
  // Without over it is a call somebody waits for: a minute, and the last try is at its end.
  async steady(fn, { over, moved } = {}) {
    const call = !over; over ||= w => w >= T.call; let waited = 0, n = 0, was = moved?.();
    for (;;) {
      if (this.closed) throw shut(); const at = Date.now();
      try { const r = await fn(); if (n) { this.down = false; this.back?.(); } return r; }
      catch (e) {
        if (!broken(e) || this.closed) throw e; if (moved && moved() !== was) { was = moved(); waited = n = 0; } waited += Math.min(Date.now() - at, 60000);
        if (over(waited)) throw e; const pause = Math.min(call ? T.call - waited : T.most, T.most, T.first * 1.6 ** n++); this.down = true; if (['away', 'other'].includes(e.code) && await this.lost?.()) continue; // it has another address now
        waited += pause; await sleep(pause);
      }
    }
  }
  // Nothing is sent before the other side's certificate has been checked against the paired one.
  request(method, url, body, { stream, agent = this.agent, ms = T.answer, leave, sha256 } = {}) { // leave: called right before the request goes out; false or an error holds it back. sha256: gives the sum of the stream when all of it was read
    return new Promise((ok, bad) => {
      if (this.closed) return bad(shut());
      const data = body === undefined || stream ? null : JSON.stringify(body); const q = https.request({ host: this.address, port: this.port, method, path: url, agent, key: this.me.key, cert: this.me.cert, rejectUnauthorized: false, minVersion: 'TLSv1.3', headers: data ? { 'content-type': 'application/json', 'content-length': Buffer.byteLength(data) } : {} });
      let sent = false, slow; q.on('close', () => clearTimeout(slow));
      const go = s => { sent = true; const raw = s.getPeerCertificate()?.raw; const id = raw && hash(raw); if (this.id && id !== this.id || !id) { s.destroy(); bad(Object.assign(new Error('Another computer answered at that address, so nothing was sent.'), { code: 'other' })); return; } this.seen = id; let no = this.closed && shut(); if (!no) try { if (leave?.() === false) no = Object.assign(new Error('Stopped.'), { code: 'held' }); } catch (e) { no = e; } if (no) { q.destroy(); bad(no); return; } if (stream?.errored) return q.destroy(stream.errored); if (stream) { if (sha256) { q.setHeader('trailer', 'x-sha256'); stream.on('end', () => q.addTrailers({ 'x-sha256': sha256() })); } q.flushHeaders(); stream.on('error', e => q.destroy(e)).pipe(q); } else q.end(data || undefined); };
      q.on('socket', s => { alive(s); slow = setTimeout(() => { if (!sent) q.destroy(Object.assign(new Error('x'), { code: 'ETIMEDOUT' })); }, T.reach); if (s.encrypted && !s.connecting && s.getPeerCertificate()?.raw) go(s); else s.once('secureConnect', () => go(s)); });
      q.setTimeout(ms, () => q.destroy(Object.assign(new Error('That computer does not answer.'), { code: 'slow' })));
      q.on('error', e => bad(/ECONNREFUSED|EHOSTUNREACH|ENETUNREACH|ETIMEDOUT|ENOTFOUND|EHOSTDOWN/.test(e.code) ? Object.assign(new Error('That computer cannot be reached. Is it on, on the same network, and is Uniroof’s side running there?'), { code: 'away' }) : e));
      q.on('response', r => { if (r.statusCode === 200 && !/json/.test(r.headers['content-type'])) return ok(r); const l = []; r.on('data', d => l.push(d)); r.on('error', bad); r.on('end', () => { let v; try { v = JSON.parse(Buffer.concat(l)); } catch { return bad(Object.assign(new Error('That computer gave an unreadable answer.'), { code: 'cut' })); } if (r.statusCode === 200) ok(v); else bad(Object.assign(new Error(v.error || 'It did not work.'), { status: r.statusCode })); }); });
    });
  }
  post(p, b = {}, o) { return this.request('POST', p, b, o); }
  async pair(code, name) {
    await this.request('POST', '/info', {}, { ms: 8000 }).catch(e => { if (e.status !== 403) throw e; }); const id = this.seen; this.id = id; // from here on only this certificate is accepted
    const r = await this.post('/pair', { name, proof: await prove(code, 'guest', this.me.id, id) }); if (!same(r.proof, await prove(code, 'host', this.me.id, id))) throw new Error('That computer did not know the code itself, so it was not paired.'); return { id, name: r.name, address: this.address, port: this.port };
  }
  async screen() { const l = []; for await (const b of await this.request('GET', '/screen')) l.push(b); return Buffer.concat(l); }
  // Copies go on where they stopped. An older version on the other side cannot do that: there the file starts again from the beginning.
  async send(from, to, was, on = () => true) { // was: how the file there has to look still, as size,time or none; on: whether it is still wanted
    let id, as, have = 0, tried = false; const once = () => this.steady(async () => { const fd = fs.openSync(from, 'r'); try { // read as it was opened, also when another file gets its name meanwhile
      const s = fs.fstatSync(fd); const time = Math.round(s.mtimeMs); if (as !== `${s.size},${time}`) { as = `${s.size},${time}`; id = crypto.randomBytes(16).toString('hex'); have = 0; }
      if (tried) {
        const p = await this.post('/part', { id }).catch(e => { if (e.status !== 404) throw e; }); have = p?.have || 0;
        if (!p) { const [f] = await this.post('/list', { path: to }); if (f?.path === '' && f.size === s.size && Math.abs(f.time - time) <= 2000 && `${f.size},${f.time}` !== was) return; } // it had arrived, only the answer was lost
      }
      const h = await sum(from, have, undefined, fd); let n = have, sha256; const all = () => sha256 ??= h.digest('hex'); // what is there already is only read here, for the check at the end
      const file = have < s.size ? fs.createReadStream(from, { ...opened(fd), start: have, end: s.size - 1 }) : new PassThrough().end(); const f = new Transform({ transform(d, _, next) { h.update(d); n += d.length; next(null, d); }, flush(next) { next(unchanged(fd, s) ? null : Object.assign(new Error('The file changed while it was copied.'), { status: 422 })); } }); f.on('error', () => {}); file.on('error', e => f.destroy(e)).pipe(f);
      try { const r = await this.request('POST', `/file?path=${encodeURIComponent(to)}&time=${time}&id=${id}&size=${s.size}&from=${have}${was ? '&was=' + was : ''}`, undefined, { stream: f, ms: T.still, agent: this.bulk, sha256: all, leave: () => { tried = true; } }); if (n === s.size && r.sha256 !== all()) throw new Error(`${to} did not arrive whole. The older Uniroof there had already put it in its place, so copy it again.`); }
      catch (e) { if (e.status === 416) e = Object.assign(new Error(e.message), { code: 'cut' }); throw e; } finally { f.destroy(); await gone(file); }
    } finally { fs.closeSync(fd); } }, { over: w => !on() || w > (tried ? T.copy : T.meet), moved: () => have });
    try { await once(); } catch (e) { if (e.status !== 422) throw e; if (!on()) throw e; as = undefined; await once().catch(e => { throw e.status === 422 ? new Error(`${to} did not arrive whole, twice. The file that was there stays.`) : e; }); } // the other side found a difference: once more from the beginning
  }
  // check: whether this place may be written to, asked again before each step.
  async fetch(from, to, time, still, on = () => true, check = () => {}) {
    check(); fs.mkdirSync(path.dirname(to), { recursive: true }); check(); const part = to + '.uniroof-part'; let as = '', have = 0, met = false, own = false; // own: the part was made by this copy
    const once = () => this.steady(async () => {
      check(); const s = own && fs.lstatSync(part, { throwIfNoEntry: false }); if (own && !s?.isFile()) { own = false; as = ''; have = 0; }
      const r = await this.request('GET', `/file?path=${encodeURIComponent(from)}&sum=1${as ? `&from=${have}&as=${as}` : ''}`, undefined, { ms: T.still, agent: this.bulk }); met = true; const at = Number(r.headers['x-from']) || 0; as = r.headers['x-as'] || ''; const size = r.headers['x-size'] === undefined ? at + Number(r.headers['content-length']) : Number(r.headers['x-size']);
      check(); if (!at) fs.rmSync(part, { force: true }); const out = fs.createWriteStream(part, { flags: at ? 'r+' : 'wx', start: at }); out.once('open', () => { own = true; }); const closed = new Promise(y => out.once('close', y)); try { await require('node:stream/promises').pipeline(r, out); } finally { await closed; have = own && as && fs.existsSync(part) ? fs.statSync(part).size : 0; }
      if (fs.statSync(part).size !== size || r.headers['x-size'] !== undefined && r.trailers['x-sha256'] !== (await sum(part)).digest('hex')) throw Object.assign(new Error(`${from} did not arrive whole. Nothing was changed here.`), { code: 'bad' }); // an older version sends no sum
    }, { over: w => !on() || w > (met ? T.copy : T.meet), moved: () => have });
    try {
      try { await once(); } catch (e) { if (e.code !== 'bad' || !on()) throw e; as = ''; have = 0; await once(); } // damaged on the way: once more from the beginning
      if (still && !still()) throw Object.assign(new Error('It was changed here in the meantime.'), { code: 'moved' }); check(); fs.renameSync(part, to); own = false; if (time) fs.utimesSync(to, new Date(time), new Date(time));
    } catch (e) { if (own) fs.rmSync(part, { force: true }); throw e; }
  }
  // An open connection both ways: chats (their messages and events) or the screen (pictures, mouse and keys).
  async live(kind) { const up = new PassThrough(); const r = await this.request('POST', '/live/' + kind, undefined, { stream: up, agent: false, ms: 30000 }); return new Pipe(r, up, 256e6); }
  close() { this.closed = true; for (const a of [this.agent, this.waits, this.bulk]) a.destroy(); }
}
// Addresses on the home network; tunnels of VPN programs are left out.
const addresses = () => Object.entries(os.networkInterfaces()).flatMap(([n, l]) => l.filter(a => a.family === 'IPv4' && !a.internal && /^(10\.|192\.168\.|172\.(1[6-9]|2\d|3[01])\.)/.test(a.address) && a.netmask !== '255.255.255.255' && !/nord|vpn|tun|tap|wsl|vethernet|docker|virtualbox|vmware/i.test(n)));
function find(ms = 1500) { // computers that answer on the home network
  return new Promise(done => {
    const s = dgram.createSocket('udp4'); const got = new Map(); s.on('error', () => {}); s.on('message', (m, from) => { try { const x = JSON.parse(m); if (x.uniroof && /^[0-9a-f]{64}$/.test(x.id) && Number.isInteger(x.port)) { const was = got.get(x.id); const all = was?.all || []; if (!all.some(a => a.address === from.address && a.port === x.port)) all.push({ address: from.address, port: x.port }); got.set(x.id, { id: x.id, name: String(x.name).slice(0, 40), ...all[0], open: !!x.open, all }); } } catch { /* not ours */ } });
    s.bind(0, () => { s.setBroadcast(true); const to = new Set(['127.0.0.1', ...addresses().map(a => { const m = a.netmask.split('.'); return a.address.split('.').map((x, i) => x & m[i] | ~m[i] & 255).join('.'); })]); const say = () => { for (const a of to) s.send('uniroof?', FIND, a, () => {}); }; say(); setTimeout(say, ms / 3); });
    setTimeout(() => { s.close(); done([...got.values()]); }, ms);
  });
}
module.exports = { LEVELS, RANGE, visible, MACKEYS, HANDS, MacHands, level, reach, Pipe, macFree, macGpu, Host, Remote, Worker, identity, find, addresses, PORT, T, broken, fail, whole, breaks };

// --- alone, on a computer without Uniroof --------------------------------------------------------------------------
if (require.main === module) (async () => {
  const dir = process.env.UNIROOF_DATA || path.join(os.homedir(), '.uniroof-computer'); const rl = process.stdin.isTTY ? require('node:readline/promises').createInterface({ input: process.stdin, output: process.stdout }) : null; const line = (...a) => console.log(new Date().toLocaleTimeString(), ...a);
  const show = () => console.log(`\n  Code: ${host.offer().replace(/(.{4})/, '$1-')}   (works once, for ten minutes)\n  In Uniroof on the other computer: Usage, Computers, choose this computer and type the code.\n`);
  const arg = process.argv.indexOf('--level'); let first = arg > 0 ? process.argv[arg + 1] : null; if (arg > 0 && !['watch', 'ask', 'full'].includes(first)) throw new Error('--level is watch, ask or full.');
  const SAY = { watch: 'It can look at the shared folder and the screen, and change nothing.', ask: 'It can use the shared folder and see the screen. Each command is shown here first and waits for your yes.', full: `It can do everything here: run commands without asking, use the shared folder, and see${MAC ? ' and control' : ''} the screen.` };
  let asking = Promise.resolve(); const allow = e => { asking = asking.then(async () => { const j = host.asking.get(e.id); if (!j) return; console.log(`\n  ${e.name} wants to run, in ${visible(e.folder)}:\n\n    ${e.command.replace(/\n/g, '\n    ')}\n`); if (!rl) return line('Nobody can answer here, so it is not run. Start with --level full to allow commands without asking.'), host.answer(e.id, false); const stop = new AbortController(); host.worker.jobs.get(e.id)?.done.then(() => stop.abort()); const a = await rl.question('  Allow it? (y/n) ', { signal: stop.signal }).catch(() => ''); host.answer(e.id, /^\s*y/i.test(a)); }); };
  const host = new Host(dir, { first: first || 'ask', told: e => { if (e.type === 'paired') line(`Paired with ${e.name}. ${SAY[host.first]}`); if (e.type === 'ask') allow(e); if (e.type === 'views' && e.opened) line(`${e.name} ${e.opened === 'control' ? 'uses the screen, mouse and keys' : 'watches the screen'}.`); if (e.type === 'run') line(`${e.name}: ${visible(e.command).replace(/\s+/g, ' ').slice(0, 300)}`); if (e.type === 'screen') line(`${e.name} took a picture of the screen.`); if (e.type === 'code' && !host.guests.length) show(); } });
  if (process.argv.includes('--forget')) { host.guests = []; host.save(); console.log('All paired computers are forgotten.'); }
  if (first) { for (const g of host.guests) g.may = level(first); host.save(); } else if (rl && !host.guests.length) { const a = await rl.question(`\nWhat may the other computer do here?\n  1  Only look at the shared folder and the screen\n  2  Run commands too, but each one waits for your yes here\n  3  Everything, without asking${MAC ? ', mouse and keys included' : ''}\nType 1, 2 or 3 (Enter means 2): `); host.first = { 1: 'watch', 3: 'full' }[a.trim()] || 'ask'; }
  await host.start(Number(process.env.UNIROOF_PORT) || PORT); console.log(`\nThis computer can be used from Uniroof while this window is open. Close it or press Ctrl+C to stop.\n  Address: ${addresses().map(a => a.address).join(' or ') || 'no home network found'}\n  Shared folder: ${host.worker.root}`);
  if (host.guests.length) console.log(`  Paired with: ${host.guests.map(g => g.name).join(', ')}   (add --pair for another, --level watch, ask or full to change what they may do, --forget to remove all)`); if (!host.guests.length || process.argv.includes('--pair')) { show(); setInterval(() => { if (host.code && !host.open) show(); }, 5000); }
  if (MAC) spawn('/usr/bin/caffeinate', ['-i', '-w', String(process.pid)], { stdio: 'ignore' }).on('error', () => {}); // stays awake while this runs
  rl?.on('SIGINT', () => bye()); const bye = () => { host.stop(); setTimeout(() => process.exit(0), 400); }; for (const s of ['SIGINT', 'SIGTERM', 'SIGHUP']) process.on(s, bye);
})().catch(e => { console.error(e.code === 'EADDRINUSE' ? 'It is already running on this computer.' : e.message); process.exit(1); });
