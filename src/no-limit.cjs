'use strict';
// "No limit for": the user lets the chats of a project send each other messages without the usual limit, for a time or until they turn it off. Part of the Hub.
// Only the window switches it on or longer (main.cjs, setPeerOpen): no tool of a chat and no call of another computer does. What the computers of a project tell each
// other about it goes over the line they have for the project. An older version does not know peerOpen and keeps its usual limit.
// peerOpen: { at: when it was last changed, the newest counts, since: when it began, until: a fixed time or 0, off, n: messages here, others: { computer: n } }
const HOUR = 3600e3, MOST = 720, DAY = 24 * HOUR; const whole = n => Number.isInteger(n) && n >= 0;
const sound = o => !!o && typeof o === 'object' && whole(o.at) && whole(o.since) && whole(o.until) && o.since <= o.at && o.at < Date.now() + DAY && (!o.until || o.until - o.at <= MOST * HOUR + 60e3);

module.exports = {
  // What holds now, or null. The time is looked at every time, so that sleep or a restart does not make it longer.
  openNow(p) { const o = p?.peerOpen; if (!sound(o) || o.off) return null; if (o.until && o.until <= Date.now()) { this.putOpen(p, { ...o, off: true }); return null; } return o; },
  // Began or ended: the usual count starts at zero, so that work does not stop dead at that moment.
  putOpen(p, o) {
    const was = p.peerOpen; const same = was?.since === o.since; p.peerOpen = { at: o.at, since: o.since, until: o.until, ...(o.off ? { off: true } : {}), ...(o.from ? { from: o.from } : {}), n: same && was.n || 0, others: same && was.others || {} };
    if (!same || !!was.off !== !!o.off) { const own = this.ownPeers(p); if (own) { own.n = 0; own.away.clear(); } this.peerCount = 0; } this.armOpen(); this.saveProject(p); return p;
  },
  armOpen() { // the end shows in the window too when nobody sends anything
    clearTimeout(this.openTimer); const next = Math.min(...this.projects.map(p => p.peerOpen).filter(o => sound(o) && !o.off && o.until).map(o => o.until)); if (next === Infinity) return;
    this.openTimer = setTimeout(() => { for (const p of this.projects) this.openNow(p); this.armOpen(); }, Math.min(Math.max(next - Date.now(), 0) + 50, HOUR)); this.openTimer.unref?.();
  },
  // hours: for how long from now, 0 until it is turned off, null to end it.
  setPeerOpen(id, hours) {
    const p = this.project(id); const now = this.openNow(p); const at = Math.max(Date.now(), (p.peerOpen?.at || 0) + 1);
    if (hours === null) { if (!now) return p; this.putOpen(p, { at, since: now.since, until: now.until, off: true }); }
    else { if (typeof hours !== 'number' || !(hours === 0 || hours >= 0.25 && hours <= MOST)) throw new Error(`The time is between a quarter of an hour and ${MOST} hours.`); this.putOpen(p, { at, since: now ? now.since : at, until: hours ? Math.round(at + hours * HOUR) : 0 }); }
    const { n } = p.peerOpen; this.emit('event', { type: 'peers', project: id, open: { ...this.tellOpen(p), n } }); return p;
  },
  // The project whose chat made this one, for a chat outside any project. Those from before this was written down are known by their first message.
  madeBy(c) {
    if (c.projectId) return null; if (c.madeIn !== undefined) return c.madeIn; c.madeIn = null; const i = this.items(c.id)[0]; const src = i?.kind === 'peer' && !i.reply && i.fromId && Math.abs(i.at - c.createdAt) < 10000 && this.chats.find(x => x.id === i.fromId);
    c.madeIn = src && (src.projectId || src !== c && this.madeBy(src)) || null; this.store.save(); return c.madeIn;
  },
  openFor(c) { if (!this.projects.some(p => p.peerOpen && !p.peerOpen.off)) return null; const id = c.projectId || this.madeBy(c); const p = id && this.projects.find(p => p.id === id); return p && this.openNow(p) ? p : null; },
  countOpen(p) { p.peerOpen.n++; this.store.save(); if (!this.openTold) { this.openTold = setTimeout(() => { this.openTold = null; for (const p of this.projects) if (this.openNow(p)) this.emit('event', { type: 'project', project: p }); }, 1500); this.openTold.unref?.(); } },
  // For the other computer: what holds here, and how many messages it does not know of itself.
  tellOpen(p, id) { this.openNow(p); const o = p.peerOpen; if (!sound(o)) return undefined; let n = o.n; for (const [k, v] of Object.entries(o.others)) if (k !== id) n += v; return { at: o.at, since: o.since, until: o.until, off: !!o.off, n }; },
  // What another computer of the project says. True when it was news.
  hearOpen(p, o, id) {
    if (!sound(o)) return false; let news = false; if (o.at > (p.peerOpen?.at || 0)) { news = true; const over = !!o.off || !!o.until && o.until <= Date.now(); if (over && !this.openNow(p)) p.peerOpen = { at: o.at, since: o.since, until: o.until, off: true, n: 0, others: {} }; else this.putOpen(p, { at: o.at, since: o.since, until: o.until, off: over, from: id }); }
    if (p.peerOpen?.since === o.since && whole(o.n) && p.peerOpen.others[id] !== o.n) { p.peerOpen.others[id] = o.n; this.saveProject(p); } return news;
  },
};
