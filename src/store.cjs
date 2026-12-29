'use strict';
// Chat list in chats.json, each transcript in chats/<id>.jsonl (one line per item version; the last line for an id wins).
const fs = require('node:fs'); const path = require('node:path');
const half = f => { let h; try { h = fs.openSync(f, 'r'); const { size } = fs.fstatSync(h), b = Buffer.alloc(1); return size > 0 && fs.readSync(h, b, 0, 1, size - 1) === 1 && b[0] !== 10; } catch { return false; } finally { if (h !== undefined) fs.closeSync(h); } };

class Store {
  constructor(dir) {
    this.begun = new Set(); this.dir = dir; this.chatDir = path.join(dir, 'chats'); this.file = path.join(dir, 'chats.json');
    fs.mkdirSync(this.chatDir, { recursive: true });
    this.data = { chats: [], settings: {} };
    if (fs.existsSync(this.file)) {
      try { this.data = { ...this.data, ...JSON.parse(fs.readFileSync(this.file, 'utf8')) }; }
      catch { fs.copyFileSync(this.file, this.file + '.damaged-' + Date.now()); } // never overwrite an unreadable list
    }
  }
  save() { clearTimeout(this.timer); this.timer = setTimeout(() => this.flush(), 200); }
  flush() {
    clearTimeout(this.timer);
    fs.writeFileSync(this.file + '.tmp', JSON.stringify(this.data, null, 1));
    fs.renameSync(this.file + '.tmp', this.file);
  }
  itemsFile(id) { return path.join(this.chatDir, id + '.jsonl'); }
  // A crash can leave half a line at the end; the first new one starts on a line of its own, or both would be lost.
  append(id, item) { const f = this.itemsFile(id); const cut = !this.begun.has(id) && half(f); fs.appendFileSync(f, (cut ? '\n' : '') + JSON.stringify(item) + '\n'); this.begun.add(id); }
  items(id) {
    const map = new Map();
    let raw = ''; try { raw = fs.readFileSync(this.itemsFile(id), 'utf8'); } catch { return []; }
    for (const line of raw.split('\n')) { if (!line) continue; try { const i = JSON.parse(line); if (i.moved) map.delete(i.id); map.set(i.id, i); } catch { /* cut-off last line */ } }
    return [...map.values()];
  }
  write(id, items) { const f = this.itemsFile(id); fs.writeFileSync(f + '.tmp', items.map(i => JSON.stringify(i) + '\n').join('')); fs.renameSync(f + '.tmp', f); }
  removeItems(id) { fs.rmSync(this.itemsFile(id), { force: true }); }
}
module.exports = { Store, half };
