'use strict';
// For swap.ps1, run by the new Uniroof itself: small questions that need its own way of talking. Prints one word, never a key.
//   ask.cjs port <n>             up: something on this computer answers there with a certificate, as Uniroof does
//   ask.cjs computer <data> <name>   the version of Uniroof on a paired computer, with the pairing this computer has; nothing is written
const fs = require('node:fs'); const path = require('node:path'); const tls = require('node:tls'); const [what, a, b] = process.argv.slice(2);
const end = (s, code) => { fs.writeSync(1, s + '\n'); process.exit(code); }; setTimeout(() => end('no answer', 1), 20000);
if (what === 'port') { const s = tls.connect({ host: '127.0.0.1', port: Number(a), rejectUnauthorized: false }, () => end(s.getPeerCertificate()?.raw ? 'up' : 'no certificate', 0)); s.on('error', e => end('no answer: ' + (e.code || 'error'), 1)); }
else {
  const { Remote } = require('../src/computer.cjs'); const read = f => JSON.parse(fs.readFileSync(path.join(a, f), 'utf8'));
  (async () => { const c = (read('chats.json').settings.computers?.list || []).find(c => c.name.toLowerCase() === b.toLowerCase()); if (!c) return end('not paired', 2); const i = await new Remote(read('computers/key.json'), c).post('/info', {}, { ms: 15000 }); end(i.uniroof || 'an older version', 0); })().catch(e => end('no answer: ' + (e.code || e.status || 'error'), 1));
}
