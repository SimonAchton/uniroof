'use strict';
// The shared clipboard, with two made-up clipboards. The real one is not touched.
const { Clip } = require('../src/clip.cjs'); let n = 0, bad = 0; const ok = (name, v) => { n++; if (!v) { bad++; console.log('FAIL', name); } };
const fake = counts => { const b = { c: 1, v: {}, marks: [], copy(v, ...marks) { b.c++; b.v = v; b.marks = marks; }, count: () => counts ? b.c : null, formats: () => [b.v.text && 'text/plain', b.v.html && 'text/html', b.v.png && 'image/png'].filter(Boolean), has: f => b.marks.includes(f), text: () => b.v.text || '', html: () => b.v.html || '', png: () => b.v.png || '', write: v => b.copy(v) }; return b; };
for (const counts of [true, false]) {
  const here = fake(counts), there = fake(counts), notes = []; let sent = 0; let a, b; a = new Clip({ board: here, say: m => { sent++; b.take(m.clip); }, note: t => notes.push(t), ms: 1e6 }); b = new Clip({ board: there, say: m => { sent++; a.take(m.clip); }, note: t => notes.push(t), ms: 1e6 }); const both = () => { a.look(); b.look(); a.look(); b.look(); };
  there.copy({ text: 'old secret there' }); here.copy({ text: 'from here' }); b.set(true); ok('nothing older leaves the controlled one', sent === 0); a.set(true, 'before'); ok('what was copied here can be pasted there', there.v.text === 'from here'); both(); ok('and does not come back', sent === 1);
  there.copy({ text: 'rich', html: '<b>rich</b>' }); both(); ok('text with its looks comes here', here.v.text === 'rich' && here.v.html === '<b>rich</b>' && sent === 2);
  here.copy({ png: 'AAAA' }); both(); ok('pictures too', there.v.png === 'AAAA' && !there.v.text && sent === 3); there.copy({ text: 'cells', png: 'BBBB' }); both(); ok('text wins over its picture', here.v.text === 'cells' && !here.v.png);
  const k = sent; there.copy({ text: 'pass' }, 'ExcludeClipboardContentFromMonitorProcessing'); both(); here.copy({ text: 'pass' }, 'org.nspasteboard.ConcealedType'); both(); ok('passwords stay where they are', sent === k);
  here.copy({ text: 'x'.repeat(11e6) }); both(); ok('too large is said', sent === k && notes.some(t => /too large/.test(t))); here.copy({ text: 'small', html: 'y'.repeat(11e6) }); both(); ok('text goes even when its looks are too large', there.v.text === 'small' && !there.v.html);
  a.set(false); b.set(false); const j = sent; here.copy({ text: 'off here' }); there.copy({ text: 'off there' }); both(); b.take({ text: 'late' }); ok('off is off', sent === j && there.v.text === 'off there'); b.set(true); both(); ok('what was copied while off stays', sent === j);
  for (const x of [null, 5, {}, { text: 7 }, { png: {} }]) b.take(x); ok('nonsense is left out', there.v.text === 'off there'); a.set(false); b.set(false);
}
console.log(bad ? `FAILED ${bad}` : `${n} checks passed`); process.exitCode = bad ? 1 : 0;
