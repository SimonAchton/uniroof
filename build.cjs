'use strict';
// Makes the Windows program: node build.cjs -> dist/Switchboard-win32-x64/Switchboard.exe
const path = require('node:path');
(async () => {
  const { packager } = await import('@electron/packager'); const t = Date.now();
  const [out] = await packager({ dir: __dirname, out: path.join(__dirname, 'dist'), name: 'Switchboard', platform: 'win32', arch: 'x64', icon: path.join(__dirname, 'ui', 'icon.ico'), overwrite: true, prune: true, asar: false, quiet: true,
    ignore: [/^\/(dist|test|docs|schema|build\.cjs|tools-icons\.cjs)($|\/)/, /^\/node_modules\/node-pty\/(prebuilds\/(darwin|win32-arm64)|third_party|deps|src|build)/, /\.pdb$/, /\.map$/, /^\/node_modules\/lucide-static\/(?!icons)/],
    win32metadata: { CompanyName: 'Private', FileDescription: 'Switchboard', ProductName: 'Switchboard' } });
  console.log(out, Math.round((Date.now() - t) / 1000) + ' s');
})().catch(e => { console.error(e); process.exit(1); });
