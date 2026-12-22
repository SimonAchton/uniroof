'use strict';
// Pictures that come as data (a screenshot from a tool, a picture in an earlier chat) are kept once each, named after their content, so the conversation can show them.
const fs = require('node:fs'); const path = require('node:path'); const { createHash } = require('node:crypto');
const EXT = { 'image/png': '.png', 'image/jpeg': '.jpg', 'image/gif': '.gif', 'image/webp': '.webp' }; const IS = /\.(png|jpe?g|gif|webp)$/i;
const box = { dir: null, IS };
function store(data, ext) {
  if (!box.dir || !data?.length || data.length > 30e6) return null; const p = path.join(box.dir, createHash('sha1').update(data).digest('hex').slice(0, 24) + ext);
  try { if (!fs.existsSync(p)) { fs.mkdirSync(box.dir, { recursive: true }); fs.writeFileSync(p, data); } return p; } catch { return null; }
}
box.keep = (base64, type) => EXT[type] && typeof base64 === 'string' ? store(Buffer.from(base64, 'base64'), EXT[type]) : null;
// A picture the system may clear away, such as one pasted into another app: a copy is kept.
box.keepFile = p => { try { return IS.test(p) && path.isAbsolute(p) && !/^[\\/]{2}/.test(p) ? store(fs.readFileSync(p), path.extname(p).toLowerCase()) : null; } catch { return null; } };
// The pictures in what a tool gave back, in the forms the agents use.
box.within = content => (Array.isArray(content) ? content : []).map(b => b?.type === 'image' ? b.source ? box.keep(b.source.data, b.source.media_type) : box.keep(b.data, b.mimeType) : null).filter(Boolean);
module.exports = box;
