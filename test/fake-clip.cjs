'use strict';
// A clipboard of its own for a copy of Uniroof under test, and no mouse or keys, so that the real ones stay alone.
const b = { c: 1, v: {}, count: () => b.c, formats: () => [b.v.text && 'text/plain', b.v.html && 'text/html', b.v.png && 'image/png'].filter(Boolean), has: () => false, text: () => b.v.text || '', html: () => b.v.html || '', png: () => b.v.png || '', write: v => { b.c++; b.v = v; } };
module.exports = () => { require('../src/clip.cjs').board = () => b; require('../src/input.cjs').Hands.prototype.do = () => {}; require('../src/computer.cjs').MacHands.prototype.do = () => {}; };
module.exports.use = m => { if (m.copy) b.write(m.copy); return b.v; };
