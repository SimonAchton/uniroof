'use strict';
// Makes the program for this computer: node build.cjs -> dist/Uniroof-<system>-<processor>/ (Uniroof.exe, Uniroof.app or uniroof).
// Each system builds its own, because npm installs only the parts that fit the computer it runs on.
const path = require('node:path'); const fs = require('node:fs'); const { platform, arch } = process; const MAC = platform === 'darwin', WIN = platform === 'win32';
const claude = path.join(__dirname, 'node_modules', '@anthropic-ai', `claude-agent-sdk-${platform}-${arch}`); if (!fs.existsSync(claude)) { console.error(`The Claude program for ${platform} ${arch} is missing. Run npm install on this computer first.`); process.exit(1); }
require('./src/panes/terminal.cjs').ready();
const skip = [/^\/(dist|test|docs|schema|build\.cjs|tools-icons\.cjs)($|\/)/, /^\/\.git/, /\.pdb$/, /\.map$/, /^\/node_modules\/lucide-static\/(?!icons)/, /^\/node_modules\/node-pty\/(third_party|deps|src)/,
  // Terminal: ready-made parts for Windows and macOS, compiled by npm on Linux.
  WIN || MAC ? /^\/node_modules\/node-pty\/build/ : /^\/node_modules\/node-pty\/(prebuilds|build\/(?!Release($|\/(pty\.node)?$)))/, ...(WIN || MAC ? [new RegExp(`^/node_modules/node-pty/prebuilds/(?!${platform}-${arch})`)] : []),
  ...(WIN ? [] : [/^\/node_modules\/(koffi|@koromix)($|\/)/])]; // only asks Windows about the window
// What macOS shows when a chat first needs one of these.
const why = 'A chat needs this to work with files you asked it to use.';
const mac = { icon: path.join(__dirname, 'ui', 'icon.icns'), appBundleId: 'io.github.simonachton.uniroof', appCategoryType: 'public.app-category.developer-tools', darwinDarkModeSupport: true,
  extendInfo: { NSDocumentsFolderUsageDescription: why, NSDesktopFolderUsageDescription: why, NSDownloadsFolderUsageDescription: why, NSRemovableVolumesUsageDescription: why, NSNetworkVolumesUsageDescription: why, NSAppleEventsUsageDescription: 'A chat wants to control another app for you.' },
  // Signed for this computer only, unless UNIROOF_SIGN names a Developer ID certificate. The Claude program keeps its maker's signature.
  osxSign: { identity: process.env.UNIROOF_SIGN || '-', identityValidation: !!process.env.UNIROOF_SIGN, ignore: f => f.includes('claude-agent-sdk-'), optionsForFile: () => ({ hardenedRuntime: !!process.env.UNIROOF_SIGN }) } };
(async () => {
  const { packager } = await import('@electron/packager'); const t = Date.now();
  const [out] = await packager({ dir: __dirname, out: path.join(__dirname, 'dist'), name: 'Uniroof', platform, arch, overwrite: true, prune: true, asar: false, quiet: true, ignore: skip,
    ...(MAC ? mac : WIN ? { icon: path.join(__dirname, 'ui', 'icon.ico'), win32metadata: { CompanyName: 'Private', FileDescription: 'Uniroof', ProductName: 'Uniroof' } } : { executableName: 'uniroof' }) });
  console.log(out, Math.round((Date.now() - t) / 1000) + ' s');
})().catch(e => { console.error(e); process.exit(1); });
