'use strict';
// Chat list in chats.json, each transcript in chats/<id>.jsonl (one line per item version; the last line for an id wins).
const fs = require('node:fs'); const path = require('node:path');

class Store {
  constructor(dir) {
    this.dir = dir; this.chatDir = path.join(dir, 'chats'); this.file = path.join(dir, 'chats.json');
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
  append(id, item) { fs.appendFileSync(this.itemsFile(id), JSON.stringify(item) + '\n'); }
  items(id) {
    const map = new Map();
    let raw = ''; try { raw = fs.readFileSync(this.itemsFile(id), 'utf8'); } catch { return []; }
    for (const line of raw.split('\n')) { if (!line) continue; try { const i = JSON.parse(line); if (i.moved) map.delete(i.id); map.set(i.id, i); } catch { /* cut-off last line */ } }
    return [...map.values()];
  }
  write(id, items) { const f = this.itemsFile(id); fs.writeFileSync(f + '.tmp', items.map(i => JSON.stringify(i) + '\n').join('')); fs.renameSync(f + '.tmp', f); }
  removeItems(id) { fs.rmSync(this.itemsFile(id), { force: true }); }
}
module.exports = { Store };
