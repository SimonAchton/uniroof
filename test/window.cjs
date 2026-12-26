'use strict';
// Opens the real window with throwaway data. Used by ui-chat.cjs and ui-project.cjs. Run: electron test/ui-chat.cjs <shots folder>
const path=require('node:path'),fs=require('node:fs'),os=require('node:os'); const out=path.resolve(process.argv.at(-1)); fs.mkdirSync(out,{recursive:true});
const slow=+process.env.UNIROOF_TEST_SLOW||1; // on a computer that is busy with other things: how many times longer a test may take
module.exports=(name,run,limit=100000,seed)=>{
  const dir=(fs.mkdirSync(path.join(__dirname,'..','dist'),{recursive:true}),fs.mkdtempSync(path.join(__dirname,'..','dist','test-'))); process.env.UNIROOF_DATA=path.join(dir,'data'); fs.mkdirSync(path.join(dir,'docs')); const {app,BrowserWindow,nativeTheme}=require('electron'); app.setPath('documents',path.join(dir,'docs')); app.commandLine.appendSwitch('disable-features','CalculateNativeWinOcclusion'); app.commandLine.appendSwitch('disable-backgrounding-occluded-windows');
  // Somebody may be working at this computer: the windows of a test come up behind, take no focus, and real clicks and keys go past them. UNIROOF_TEST_TOUCH=1: as usual.
  if(!process.env.UNIROOF_TEST_TOUCH)app.on('browser-window-created',(_,w)=>{w.setIgnoreMouseEvents(true);w.setFocusable(false);w.show=()=>w.showInactive();w.focus=()=>{};w.moveTop=()=>{}});
  const file=path.join(out,name+'.txt'); fs.writeFileSync(file,''); const log=(...a)=>fs.appendFileSync(file,a.join(' ')+'\n'); const wait=ms=>new Promise(r=>setTimeout(r,ms)); let bad=0;
  const quit=()=>{log(bad?`FAILED ${bad}`:'ALL PASSED');fs.writeFileSync(path.join(out,name+'.dir'),dir);app.quit();setTimeout(()=>app.exit(bad?1:0),1500)}; setTimeout(()=>{bad++;log('TIMEOUT');quit()},limit*slow); process.on('uncaughtException',e=>{bad++;log('main process error',e.stack)}); // otherwise a window waits for a click
  seed?.(process.env.UNIROOF_DATA); require('../src/main.cjs');
  app.whenReady().then(async()=>{let w;while(!(w=BrowserWindow.getAllWindows()[0])||w.webContents.isLoading())await wait(100);
    w.webContents.on('console-message',e=>{if(e.level==='error'){bad++;log('page error',e.message,e.sourceId,e.lineNumber)}});
    const js=c=>w.webContents.executeJavaScript(`(async()=>{${c}})()`);
    const t={w,dir,log,wait,js,nativeTheme,check:(n,v)=>{if(!v)bad++;log(v?'ok  ':'FAIL',n)},shot:async n=>{await wait(700);for(let k=0;;k++)try{fs.writeFileSync(path.join(out,n+'.png'),(await w.webContents.capturePage()).toPNG());break}catch(e){if(k>5){bad++;log('no picture',n,e.message);break}await wait(400)}},
      until:async(c,ms=45000)=>{const s=Date.now();while(Date.now()-s<ms*slow){if(await js('return '+c))return true;await wait(150)}log('   not reached:',c);return false},
      say:text=>js(`input.value=${JSON.stringify(text)}; input.dispatchEvent(new Event('input')); send()`), press:text=>js(`const b=[...document.querySelectorAll('button')].find(b=>(b.textContent.trim()||b.ariaLabel||'').startsWith(${JSON.stringify(text)})||(b.ariaLabel||'').startsWith(${JSON.stringify(text)})); if(!b) throw new Error('no button ${text}'); b.click()`)};
    await t.until('S.status.gpt?.signedIn!==undefined && S.status.claude?.signedIn!==undefined && S.models.gpt'); await run(t); quit();
  }).catch(e=>{bad++;log('ERROR',e.stack);quit()});
};
