'use strict';
// Makes the Windows program: node build.cjs -> dist/Uniroof-win32-x64/Uniroof.exe
// For passing on: node build.cjs share [console|claudeai|both] -> dist/share/Uniroof-<version>-windows-x64.zip. It leaves out Anthropic's files,
// which are not ours to give away; the app fetches them from Anthropic when asked (src/claude-program.cjs). The word says which Claude sign-ins it offers.
const path = require('node:path'); const fs = require('node:fs'); const { execFileSync } = require('node:child_process'); const { createHash } = require('node:crypto');
const share = process.argv[2] === 'share'; const way = process.argv[3] || 'console'; const SDK = '@anthropic-ai/claude-agent-sdk';
(async () => {
  if (share && !['console', 'claudeai', 'both'].includes(way)) throw new Error('Say console, claudeai or both.');
  const { packager } = await import('@electron/packager'); const t = Date.now(); const to = path.join(__dirname, 'dist', ...(share ? ['share'] : []));
  const [out] = await packager({ dir: __dirname, out: to, name: 'Uniroof', platform: 'win32', arch: 'x64', icon: path.join(__dirname, 'ui', 'icon.ico'), overwrite: true, prune: true, asar: false, quiet: true,
    ignore: [/^\/(dist|test|docs|schema|build\.cjs|tools-icons\.cjs)($|\/)/, /^\/node_modules\/node-pty\/(prebuilds\/(darwin|win32-arm64)|third_party|deps|src|build)/, /\.pdb$/, /\.map$/, /^\/node_modules\/lucide-static\/(?!icons)/, ...(share ? [/^\/node_modules\/@anthropic-ai\/claude-agent-sdk/, /^\/node_modules\/lucide-static/] : [])],
    win32metadata: { CompanyName: 'Uniroof', FileDescription: 'Uniroof', ProductName: 'Uniroof' } });
  if (share) {
    const lock = require('./package-lock.json').packages; const parts = [SDK, SDK + '-win32-x64'].map(name => { const p = lock['node_modules/' + name]; if (!/^https:\/\/registry\.npmjs\.org\/@anthropic-ai\//.test(p.resolved) || !/^sha512-/.test(p.integrity)) throw new Error('No official address for ' + name); return { name, version: p.version, url: p.resolved, integrity: p.integrity }; });
    fs.writeFileSync(path.join(out, 'resources', 'app', 'claude-program.json'), JSON.stringify({ version: parts[1].version, signIn: way === 'both' ? ['claudeai', 'console'] : [way], parts }, null, 2));
    for (const p of parts) fs.rmSync(path.join(out, 'resources', 'app', 'node_modules', p.name), { recursive: true, force: true }); // empty by now
    const zip = path.join(to, `Uniroof-${require('./package.json').version}-windows-x64.zip`); fs.rmSync(zip, { force: true });
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', to, path.basename(out)]);
    console.log(zip, Math.round(fs.statSync(zip).size / 1e6) + ' MB', 'sha256', createHash('sha256').update(fs.readFileSync(zip)).digest('hex'));
  }
  console.log(out, Math.round((Date.now() - t) / 1000) + ' s');
})().catch(e => { console.error(e); process.exit(1); });
