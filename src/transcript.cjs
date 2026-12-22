'use strict';
// Reads a whole Claude conversation from the file Claude Code keeps. The Agent SDK only gives back what the AI still sees, so everything before
// the last time the conversation was shortened would be missing. Files can be over a gigabyte: they are read line by line and only the words are kept.
const fs = require('node:fs'); const path = require('node:path'); const readline = require('node:readline');

function find(root, id) {
  if (!/^[\w-]+$/.test(id)) return null; let best = null;
  let dirs = []; try { dirs = fs.readdirSync(root); } catch { return null; }
  for (const d of dirs) { const f = path.join(root, d, id + '.jsonl'); try { const t = fs.statSync(f).mtimeMs; if (!best || t > best.t) best = { f, t }; } catch { /* not in this folder */ } }
  return best?.f || null;
}
// -> [{ uuid, type: 'user' | 'assistant' | 'shortened', content }], the line of the conversation that is still in use, oldest first.
async function read(file) {
  const nodes = new Map(); const rows = []; let n = 0, leaf = null, last = null;
  for await (const line of readline.createInterface({ input: fs.createReadStream(file, { highWaterMark: 1 << 20 }), crlfDelay: Infinity })) {
    n++; if (!line.includes('"uuid"')) continue; let m; try { m = JSON.parse(line); } catch { continue; } if (!m.uuid || m.isSidechain || nodes.has(m.uuid)) continue;
    const node = { n, uuid: m.uuid, up: m.parentUuid || m.logicalParentUuid || null, before: last, cut: m.subtype === 'compact_boundary' }; nodes.set(m.uuid, node);
    const waited = m.type === 'attachment' && m.attachment?.type === 'queued_command' && m.attachment.origin?.kind === 'human'; // written while Claude was working
    if (node.cut) rows.push({ n, uuid: m.uuid, type: 'shortened' });
    else if (waited) rows.push({ n, uuid: m.uuid, type: 'user', content: m.attachment.prompt });
    else if (m.type === 'user' || m.type === 'assistant') {
      leaf = node; if (m.isMeta || m.isCompactSummary) { last = node; continue; }
      const c = m.message?.content; const content = Array.isArray(c) ? c.filter(b => ['text', 'image', 'tool_use'].includes(b.type)) : c; if (content?.length) rows.push({ n, uuid: m.uuid, type: m.type, content, part: m.message?.id });
    }
    last = node;
  }
  // From the newest message back to the first. Where the chain is broken, it goes on with the line before.
  const used = new Set(); for (let x = leaf; x; ) { used.add(x.uuid); const up = nodes.get(x.up); x = up && up.n < x.n ? up : x.cut || x.up ? x.before : null; }
  const parts = new Set(rows.filter(r => r.part && used.has(r.uuid)).map(r => r.part)); // one answer is spread over several lines
  return rows.filter(r => used.has(r.uuid) || parts.has(r.part));
}
module.exports = { find, read };
