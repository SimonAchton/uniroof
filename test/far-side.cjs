'use strict';
// A second copy of Uniroof with its own data, steered by ui-remote.cjs: runs what it is told in its window and answers.
const path = require('node:path'), fs = require('node:fs'); const { app, BrowserWindow, nativeTheme } = require('electron'); app.setPath('documents', process.env.UNIROOF_DATA); app.commandLine.appendSwitch('disable-features', 'CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
process.on('uncaughtException', e => process.send({ bad: e.stack }));
if (process.env.UNIROOF_FAKE_CLIP) require('./fake-clip.cjs')(); nativeTheme.themeSource = 'light'; require('../src/main.cjs');
app.whenReady().then(async () => {
  let w; while (!(w = BrowserWindow.getAllWindows()[0]) || w.webContents.isLoading()) await new Promise(r => setTimeout(r, 100)); w.webContents.on('console-message', e => { if (e.level === 'error') process.send({ bad: e.message }); }); process.send({ ready: true });
  process.on('message', async m => { try { process.send({ id: m.id, value: m.close ? setTimeout(() => w.close(), 100) && true : m.shot ? fs.writeFileSync(m.shot, (await w.webContents.capturePage()).toPNG()) : m.clip ? require('./fake-clip.cjs').use(m.clip) : m.windows ? BrowserWindow.getAllWindows().filter(x => x.isVisible()).map(x => path.basename(x.webContents.getURL())) : await w.webContents.executeJavaScript(`(async()=>{${m.js}})()`) }); } catch (e) { process.send({ id: m.id, error: e.message }); } });
}); process.on('disconnect', () => app.exit(0));
