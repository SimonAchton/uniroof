'use strict';
// Makes the program for this computer: node build.cjs -> dist/Uniroof-<system>-<processor>/ (Uniroof.exe, Uniroof.app or uniroof).
// To try a version without touching the one in use: node build.cjs out <folder> puts it there and nowhere else.
// Each system builds its own, because npm installs only the parts that fit the computer it runs on.
// For passing on, on Windows: node build.cjs share -> dist/share/Uniroof-<version>-windows-x64.zip. It leaves out Anthropic's files,
// which are not ours to give away; the app fetches them from Anthropic when asked (src/claude-program.cjs).
const path = require('node:path'); const fs = require('node:fs'); const { execFileSync } = require('node:child_process'); const { createHash } = require('node:crypto'); const git = (...a) => { try { return execFileSync('git', a, { cwd: __dirname, encoding: 'utf8' }).trim(); } catch { return ''; } }; const { platform, arch } = process; const MAC = platform === 'darwin', WIN = platform === 'win32';
const share = process.argv[2] === 'share'; const out = process.argv[2] === 'out' && path.resolve(__dirname, process.argv[3] || ''); if (out && (fs.existsSync(out) || !path.relative(path.join(__dirname, 'dist'), out).startsWith('..'))) { console.error('Name a new folder, not one that exists or lies in dist.'); process.exit(1); } const SDK = '@anthropic-ai/claude-agent-sdk'; if (share && !WIN) { console.error('A copy to pass on is made on Windows only. On a Mac that needs a Developer ID certificate and Apple’s check.'); process.exit(1); }
const claude = path.join(__dirname, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${platform}-${arch}`); if (!fs.existsSync(claude)) { console.error(`The Claude program for ${platform} ${arch} is missing. Run npm install on this computer first.`); process.exit(1); }
require('./src/panes/terminal.cjs').ready();
const skip = [/^\/(dist[^/]*|test|docs|schema|build\.cjs|tools-icons\.cjs)($|\/)/, /^\/\.git/, /\.pdb$/, /\.map$/, /^\/node_modules\/lucide-static\/(?!icons)/, /^\/node_modules\/node-pty\/(third_party|deps|src)/,
  // Terminal: ready-made parts for Windows and macOS, compiled by npm on Linux.
  WIN || MAC ? /^\/node_modules\/node-pty\/build/ : /^\/node_modules\/node-pty\/(prebuilds|build\/(?!Release($|\/(pty\.node)?$)))/, ...(WIN || MAC ? [new RegExp(`^/node_modules/node-pty/prebuilds/(?!${platform}-${arch})`)] : []),
  ...(WIN ? [] : [/^\/node_modules\/(koffi|@koromix)($|\/)/]), ...(share ? [/^\/node_modules\/@anthropic-ai\/claude-agent-sdk/, /^\/node_modules\/lucide-static/] : [])]; // koffi only talks to Windows
// What macOS shows when a chat first needs one of these.
const why = 'A chat needs this to work with files you asked it to use.';
const mac = { icon: path.join(__dirname, 'ui', 'icon.icns'), appBundleId: 'io.github.simonachton.uniroof', appCategoryType: 'public.app-category.developer-tools', darwinDarkModeSupport: true,
  extendInfo: { NSDocumentsFolderUsageDescription: why, NSDesktopFolderUsageDescription: why, NSDownloadsFolderUsageDescription: why, NSRemovableVolumesUsageDescription: why, NSNetworkVolumesUsageDescription: why, NSAppleEventsUsageDescription: 'A chat wants to control another app for you.', NSLocalNetworkUsageDescription: 'Uniroof finds and uses your other computers on this network.' },
  // Signed for this computer only, unless UNIROOF_SIGN names a Developer ID certificate. The Claude program keeps its maker's signature.
  osxSign: { identity: process.env.UNIROOF_SIGN || '-', identityValidation: !!process.env.UNIROOF_SIGN, ignore: f => f.includes('claude-agent-sdk-'), optionsForFile: () => ({ hardenedRuntime: !!process.env.UNIROOF_SIGN }) } };
// A new version is made beside the one in use and then takes its place, so a shortcut to it always opens the newest.
// While Uniroof is open its folder cannot be replaced: a small helper without a window waits and does it as soon as the app is closed.
const dist = path.join(__dirname, 'dist'), making = path.join(dist, '.making'), next = path.join(dist, '.next'), gone = path.join(dist, '.old');
function swap() { // true: done or nothing to do
  const name = fs.existsSync(next) && fs.readdirSync(next)[0]; if (!name) return true; const at = path.join(dist, name);
  try { fs.rmSync(gone, { recursive: true, force: true }); if (fs.existsSync(at)) fs.renameSync(at, gone); } catch { return false; }
  try { fs.renameSync(path.join(next, name), at); } catch { try { fs.renameSync(gone, at); } catch { /* the next try puts the new one there */ } return false; }
  try { fs.rmdirSync(next); fs.rmSync(gone, { recursive: true, force: true }); } catch { /* cleared by the next build */ } return true;
}
const LIST = 'files.sha256', build = [git('rev-parse', '--short=10', 'HEAD') || 'unknown', git('status', '--porcelain') && 'changed', new Date().toISOString().slice(0, 16).replace(/\D/g, '')].filter(Boolean).join('-'); // which version this is: also said to paired computers
if (process.argv[2] === 'swap') { const t = setInterval(() => { if (swap()) clearInterval(t); }, 1500); return; }
(async () => {
  const { packager } = await import('@electron/packager'); const t = Date.now(); const to = out || (share ? path.join(dist, 'share') : making); if (!share && !out) fs.rmSync(making, { recursive: true, force: true });
  const [made] = await packager({ dir: __dirname, out: to, name: 'Uniroof', platform, arch, overwrite: true, prune: true, asar: false, quiet: true, ignore: skip, afterCopy: [({ buildPath }) => fs.writeFileSync(path.join(buildPath, 'build.json'), JSON.stringify({ build }))],
    ...(MAC ? mac : WIN ? { icon: path.join(__dirname, 'ui', 'icon.ico'), win32metadata: { CompanyName: 'Uniroof', FileDescription: 'Uniroof', ProductName: 'Uniroof' } } : { executableName: 'uniroof' }) });
  const list = () => { // the list that swap/swap.ps1 checks the folder against before it takes the place of the one in use
    const all = fs.readdirSync(made, { recursive: true, withFileTypes: true }).filter(e => e.isFile()).map(e => path.relative(made, path.join(e.parentPath, e.name)).replaceAll('\\', '/')).sort(); const text = all.map(f => `${createHash('sha256').update(fs.readFileSync(path.join(made, f))).digest('hex')} ${f}\n`).join(''); fs.writeFileSync(path.join(made, LIST), text); console.log('version', build, '\nlist', createHash('sha256').update(text).digest('hex'));
  };
  if (WIN && out) list();
  if (share) {
    const lock = require('./package-lock.json').packages; const parts = [SDK, SDK + '-win32-x64'].map(name => { const p = lock['node_modules/' + name]; if (!/^https:\/\/registry\.npmjs\.org\/@anthropic-ai\//.test(p.resolved) || !/^sha512-/.test(p.integrity)) throw new Error('No official address for ' + name); return { name, version: p.version, url: p.resolved, integrity: p.integrity }; });
    fs.writeFileSync(path.join(made, 'resources', 'app', 'claude-program.json'), JSON.stringify({ version: parts[1].version, parts }, null, 2));
    for (const p of parts) fs.rmSync(path.join(made, 'resources', 'app', 'node_modules', p.name), { recursive: true, force: true }); // empty by now
    list(); const zip = path.join(to, `Uniroof-${require('./package.json').version}-windows-x64.zip`); fs.rmSync(zip, { force: true });
    execFileSync(path.join(process.env.SystemRoot, 'System32', 'tar.exe'), ['-a', '-cf', zip, '-C', to, path.basename(made)]);
    console.log(zip, Math.round(fs.statSync(zip).size / 1e6) + ' MB', 'sha256', createHash('sha256').update(fs.readFileSync(zip)).digest('hex'));
  }
  if (!share && !out) {
    fs.rmSync(next, { recursive: true, force: true }); fs.renameSync(making, next); const at = path.join(dist, path.basename(made));
    if (swap()) console.log(at, Math.round((Date.now() - t) / 1000) + ' s'); else { require('node:child_process').spawn(process.execPath, [__filename, 'swap'], { detached: true, stdio: 'ignore', windowsHide: true }).unref(); console.log(at, 'is in use. The new version takes its place as soon as Uniroof is closed.'); }
  } else console.log(made, Math.round((Date.now() - t) / 1000) + ' s');
})().catch(e => { console.error(e); process.exit(1); });
