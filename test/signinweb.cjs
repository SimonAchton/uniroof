'use strict';
// Signing in to Claude on macOS and Linux, tried on any system with a stand-in for Claude's program: the right kind of account, cancelling, and a sign-in that fails. node test/signinweb.cjs
Object.defineProperty(process, 'platform', { value: 'linux' });
const fs = require('node:fs'), path = require('node:path'); const { Claude } = require('../src/claude.cjs'); let bad = 0; const check = (n, ok, x = '') => { if (!ok) bad++; console.log(ok ? 'ok  ' : 'FAIL', n, ok ? '' : x); };
(async () => {
  const d = fs.mkdtempSync(path.join(__dirname, '..', 'dist', 'test-')); const back = process.cwd(); process.chdir(d);
  const program = { exe: process.execPath, check() {} }; const c = new Claude({ emit() {} }, d, { id: 't', dir: path.join(d, 'cfg') }, program); const as = js => fs.writeFileSync('auth', js); // node runs the file "auth" with: login --kind
  const go = way => c.signIn(null, way).then(() => 'in', e => e.message);
  as("require('fs').writeFileSync('got', process.argv.slice(2).join(' '))"); let r = await go(); check('a subscription by default', r === 'in' && fs.readFileSync('got', 'utf8') === 'login --claudeai', r);
  r = await go('console'); check('or an API account', r === 'in' && fs.readFileSync('got', 'utf8') === 'login --console', r);
  as('process.exit(1)'); r = await go(); check('a failed sign-in says so', r === 'Sign-in was not completed.', r);
  as('setTimeout(()=>{},60000)'); let p = go(); await new Promise(x => setTimeout(x, 500)); c.cancelSignIn(); r = await p; check('cancelling ends it', r === 'Sign-in was cancelled.', r); check('and leaves nothing to cancel', !c.login);
  p = go(); await new Promise(x => setTimeout(x, 300)); as('process.exit(0)'); const q = go(); r = [await p, await q].join(); check('a second start replaces the first', r === 'Sign-in was cancelled.,in' && !c.login, r);
  process.chdir(back); fs.rmSync(d, { recursive: true, force: true, maxRetries: 5, retryDelay: 200 }); console.log(bad ? 'FAILED ' + bad : 'ALL PASSED'); process.exit(bad ? 1 : 0);
})().catch(e => { console.log('FAIL', e.stack); process.exit(1); });
