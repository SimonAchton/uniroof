'use strict';
// Several sign-ins per AI. The sign-in the user already has is 'main' and stays in its normal folder. Every further one gets a folder of its own,
// as both makers intend (CLAUDE_CONFIG_DIR, CODEX_HOME), where the AI's own program keeps that sign-in. Chats, skills and settings are shared with
// main, so a chat can go on under another account. Which account is used is always the user's choice; nothing here switches at a limit.
const fs = require('node:fs'); const path = require('node:path'); const os = require('node:os'); const { randomUUID } = require('node:crypto');
const KIT = {
  claude: { home: () => path.join(os.homedir(), '.claude'), chats: ['projects'], share: ['skills', 'plugins', 'agents', 'commands', 'rules', 'output-styles', 'file-history'], copy: ['CLAUDE.md', 'settings.json'] },
  gpt: { home: () => path.join(os.homedir(), '.codex'), chats: ['sessions', 'archived_sessions'], share: ['skills', 'plugins', 'rules', 'prompts', 'memories', 'attachments', 'generated_images'], copy: ['config.toml', 'AGENTS.md', 'AGENTS.override.md'] },
};
const entry = f => { try { return fs.lstatSync(f); } catch { return null; } };

// Prepares an account's folder. Run before each start, so that changed settings and new skills arrive there too.
function prepare(p, dir) {
  const k = KIT[p]; const from = k.home(); fs.mkdirSync(dir, { recursive: true });
  for (const n of [...k.chats, ...k.share]) {
    const src = path.join(from, n); if (k.chats.includes(n)) fs.mkdirSync(src, { recursive: true });
    if (fs.existsSync(src) && !entry(path.join(dir, n))) fs.symlinkSync(src, path.join(dir, n), 'junction');
  }
  for (const n of k.copy) {
    const src = path.join(from, n); const to = path.join(dir, n);
    if (!fs.existsSync(src)) fs.rmSync(to, { force: true }); else if (!fs.existsSync(to) || !fs.readFileSync(src).equals(fs.readFileSync(to))) fs.copyFileSync(src, to);
  }
}
// Deletes an account's folder. The links to the shared folders go first, so that nothing behind them can be touched.
// keep: links that stay, because Codex remembers where a chat's file is by the path it was made under (the user's own Codex app reads that too).
function discard(dir, keep = []) {
  if (!entry(dir)) return; const all = fs.readdirSync(dir).filter(n => !keep.includes(n));
  for (const n of all) if (entry(path.join(dir, n))?.isSymbolicLink()) fs.unlinkSync(path.join(dir, n));
  for (const n of keep.length ? all : ['']) fs.rmSync(path.join(dir, n), { recursive: true, force: true, maxRetries: 8, retryDelay: 250 });
}

class Accounts {
  constructor(hub, p, folder, make) { this.hub = hub; this.p = p; this.folder = folder; this.make = make; this.open = new Map(); }
  get data() { return (this.hub.store.data.settings.accounts ||= {})[this.p] ||= { active: 'main', list: [{ id: 'main', name: '' }] }; }
  has(id) { return this.data.list.some(a => a.id === id); }
  get active() { return this.has(this.data.active) ? this.data.active : 'main'; }
  row(id) { const a = this.data.list.find(a => a.id === id); if (!a) throw new Error('That account no longer exists.'); return a; }
  get(id) {
    this.row(id); if (this.open.has(id)) return this.open.get(id);
    const dir = path.join(this.folder, id); const x = this.make(id === 'main' ? { id } : { id, dir, prepare: () => prepare(this.p, dir) }); this.open.set(id, x); return x;
  }
  // The chat's own account if it has one (a helper has that of its chat), then the project's, otherwise the one in use everywhere.
  accountFor(chat) {
    const own = chat?.pins?.[this.p] || chat?.parent && this.hub.chats.find(c => c.id === chat.parent)?.pins?.[this.p]; if (own && this.has(own)) return own;
    const pin = chat?.projectId && this.hub.projects.find(x => x.id === chat.projectId)?.accounts?.[this.p]; return pin && this.has(pin) ? pin : this.active;
  }
  of(chat) { return this.get(this.accountFor(chat)); }
  at(chat) { return this.open.get(chat.accounts?.[this.p] || 'main'); } // where the chat is open now
  async move(chat) {
    const to = this.accountFor(chat); const was = chat.accounts?.[this.p] || 'main';
    if (was !== to) { await this.open.get(was)?.close(chat, true); chat.accounts = { ...chat.accounts, [this.p]: to }; }
    return this.get(to);
  }

  // --- what the rest of the app uses, as if there were one account ---
  async turn(chat, job) { return (await this.move(chat)).turn(chat, job); }
  async compact(chat, job) { return (await this.move(chat)).compact(chat, job); }
  configure(chat, role) { this.at(chat)?.configure(chat, role); }
  async stop(chat) { await this.at(chat)?.stop(chat); }
  async close(chat, changing) { await this.at(chat)?.close(chat, changing); }
  closeAll() { for (const x of this.open.values()) x.closeAll(); }
  pids() { return [...this.open.values()].map(x => x.proc?.pid).filter(Boolean); }
  commands(chat) { return this.of(chat).commands(chat); }
  models(id = this.active) { return this.get(id).models(); }
  quick(...a) { return this.get(this.active).quick(...a); }
  status(id = this.active) { return this.get(id).status(); }
  refreshUsage(id = this.active) { return this.get(id).refreshUsage(); }
  history(n) { return this.get('main').history(n); } // shared by all accounts
  readHistory(h) { return this.get('main').readHistory(h); }
  changedAt(chat) { return this.get('main').changedAt(chat); }

  // --- managing them ---
  told() { this.hub.store.save(); this.hub.emit('event', { type: 'accounts', provider: this.p, list: this.list() }); }
  list() { return this.data.list.filter(a => !a.pending).map(a => ({ ...a, active: a.id === this.active, usage: this.open.get(a.id)?.usage || null })); }
  async look(id) { // sign-in and usage of one account; a GPT program started only for this is ended again
    const x = this.get(id); const s = await x.status(); if (s.signedIn) await x.refreshUsage().catch(() => {});
    if (id !== this.active && x.idle?.() && !this.hub.chats.some(c => c.provider === this.p && this.hub.state(c.id).busy && this.accountFor(c) === id)) x.closeAll(); return { ...s, usage: x.usage || null };
  }
  // all: also the chats and projects that have an account of their own. A chat that is working finishes its answer first and moves with its next message.
  // Returns the chats that had stopped at a limit or a lost sign-in and now have another account, so that the user can let them go on.
  use(id, all) {
    this.row(id); const stuck = this.hub.halted?.(this.p) || []; this.data.active = id;
    if (all) { for (const c of this.hub.chats) if (c.pins?.[this.p]) { delete c.pins[this.p]; this.hub.changed(c); } for (const j of this.hub.projects) if (j.accounts?.[this.p]) { delete j.accounts[this.p]; this.hub.saveProject(j); } }
    this.told(); return stuck.filter(x => { const c = this.hub.chat(x); return this.accountFor(c) !== (c.accounts?.[this.p] || 'main'); });
  }
  rename(id, name) { this.row(id).name = String(name).trim().slice(0, 40); this.told(); }
  async signIn(id, openUrl, way) { const x = this.get(id); await x.signIn(openUrl, way); return x.status(); }
  cancelSignIn() { for (const x of this.open.values()) x.cancelSignIn?.(); }
  // A new account is kept only once its sign-in is complete, and only when it is not one that is already here.
  async add(openUrl, way) {
    const id = randomUUID().slice(0, 8); this.data.list.push({ id, name: '', pending: true });
    try {
      const s = await this.signIn(id, openUrl, way); if (!s.signedIn) throw new Error('Sign-in was not completed.');
      for (const a of this.data.list) if (a.id !== id && !a.pending && s.email) {
        const o = await this.get(a.id).status(); if (o.signedIn && o.email === s.email && (o.org || '') === (s.org || '')) throw new Error(`That signed in ${s.email} again, which is already here. Switch to the other account in your browser first, then add it.`);
      }
      delete this.row(id).pending; this.data.active = id; this.told(); return s;
    } catch (e) { await this.forget(id); throw e; }
  }
  async remove(id) {
    if (id === 'main') throw new Error('The first account is shared with the other app on this computer. Sign out there.');
    this.row(id); if (this.hub.chats.some(c => (c.accounts?.[this.p] || 'main') === id && c.provider === this.p && this.hub.state(c.id).busy)) throw new Error('A chat is still working with this account. Stop it first.');
    await this.get(id).signOut().catch(() => {}); await this.forget(id);
  }
  async forget(id) {
    const keep = this.p === 'gpt' && !this.row(id).pending ? KIT.gpt.chats : []; const x = this.open.get(id); const gone = x?.gone?.(); x?.closeAll(); this.open.delete(id); await gone; this.data.list = this.data.list.filter(a => a.id !== id); if (this.data.active === id) this.data.active = 'main';
    for (const c of this.hub.chats) { if (c.accounts?.[this.p] === id) delete c.accounts[this.p]; if (c.pins?.[this.p] === id) { delete c.pins[this.p]; this.hub.changed(c); } }
    for (const j of this.hub.projects) if (j.accounts?.[this.p] === id) { delete j.accounts[this.p]; this.hub.saveProject(j); }
    const clear = left => { try { discard(path.join(this.folder, id), keep); } catch { if (left) setTimeout(clear, 5000, left - 1).unref?.(); } }; clear(6); // a file can still be in use for a moment; what is left after that goes at the next start
    this.told();
  }
  static tidy(folder, both) { // at the start: leftovers of a sign-in that was cut short, or of a removal that could not finish
    for (const x of Object.values(both)) x.data.list = x.data.list.filter(a => !a.pending);
    let l = []; try { l = fs.readdirSync(folder); } catch { return; }
    for (const n of l) if (/^[0-9a-f]{8}$/.test(n) && !Object.values(both).some(x => x.has(n))) try { discard(path.join(folder, n), KIT.gpt.chats); } catch { /* next time */ }
  }
}
module.exports = { Accounts, prepare, discard, KIT };
