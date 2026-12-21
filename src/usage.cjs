'use strict';
// Turns both services' usage reports into one shape: { plan, windows: [{ id, name, used (0-100), resetsAt (ms), scoped }] }
const span = m => !m ? 'Limit' : m === 10080 ? 'Weekly limit' : m % 1440 === 0 ? `${m / 1440}-day limit` : m >= 60 ? `${Math.round(m / 60)}-hour limit` : `${m}-minute limit`;
function gpt(s, prev) { // updates may leave parts out; those keep their last value
  const old = id => prev?.windows.find(w => w.id === id); const win = (id, w) => w ? { id, name: span(w.windowDurationMins), used: w.usedPercent, resetsAt: (w.resetsAt || 0) * 1000 } : old(id);
  return { plan: s.planType || prev?.plan || '', windows: [win('primary', s.primary), win('secondary', s.secondary)].filter(Boolean) };
}
const CLAUDE = { five_hour: '5-hour limit', seven_day: 'Weekly limit', seven_day_opus: 'Weekly limit, Opus', seven_day_sonnet: 'Weekly limit, Sonnet' };
function claude(r) {
  const windows = Object.entries(CLAUDE).map(([id, name]) => ({ id, name, w: r.rate_limits?.[id] })).filter(x => x.w && x.w.utilization != null)
    .map(({ id, name, w }) => ({ id, name, used: w.utilization, resetsAt: w.resets_at ? Date.parse(w.resets_at) : 0, scoped: /_(opus|sonnet)$/.test(id) }));
  return { plan: r.subscription_type || '', windows };
}
function claudeEvent(i, prev) { // one window at a time, sent along with answers
  const id = i.rateLimitType; const u = prev || { plan: '', windows: [] }; if (!CLAUDE[id] || (i.utilization === undefined && i.status !== 'rejected')) return u;
  const w = { id, name: CLAUDE[id], used: i.status === 'rejected' ? 100 : i.utilization <= 1 ? i.utilization * 100 : i.utilization, resetsAt: (i.resetsAt || 0) * 1000, scoped: /_(opus|sonnet)$/.test(id) };
  return { ...u, windows: Object.keys(CLAUDE).map(k => k === id ? w : u.windows.find(x => x.id === k)).filter(Boolean) };
}
const now = w => w.resetsAt && w.resetsAt < Date.now() ? 0 : w.used; // a window that has reset since counts as empty
module.exports = { gpt, claude, claudeEvent, now };
