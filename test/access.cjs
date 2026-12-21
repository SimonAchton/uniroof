'use strict';
// Live check: a chat may write in an extra folder the user gave it, in the given access mode, without asking. Usage: node test/access.cjs gpt|claude auto|edit
const fs=require('node:fs'),path=require('node:path');
const {Store}=require('../src/store.cjs'),{Hub}=require('../src/hub.cjs'),{Codex}=require('../src/codex.cjs'),{Claude}=require('../src/claude.cjs'),{PeerHttp}=require('../src/mcp-http.cjs');
const [ai='gpt',mode='auto']=process.argv.slice(2); fs.mkdirSync(path.join(__dirname,'..','dist'),{recursive:true}); const dir=fs.mkdtempSync(path.join(__dirname,'..','dist','test-')); const cwd=path.join(dir,'work'),extra=path.join(dir,'pictures'); fs.mkdirSync(cwd); fs.mkdirSync(extra);
(async()=>{
  const hub=new Hub(new Store(path.join(dir,'data'))); const peer=new PeerHttp(hub); await peer.start(); hub.providers={gpt:new Codex(hub,peer),claude:new Claude(hub,dir)};
  const quit=code=>{for(const p of Object.values(hub.providers))p.closeAll();peer.stop();hub.store.flush();setTimeout(()=>{try{fs.rmSync(dir,{recursive:true,force:true})}catch{};process.exit(code)},900)}; const c=hub.create({provider:ai,mode,title:'Access',cwd,...(ai==='gpt'?{model:'gpt-6.1-terra',effort:'low'}:{model:'sonnet'})});
  const dump=()=>{for(const i of hub.items(c.id))console.log(` [${i.kind}${i.status?' '+i.status:''}] ${((i.title||'')+' '+(i.text||'')+' '+(i.detail||'')).replace(/\s+/g,' ').slice(0,260)}`)}; setTimeout(()=>{console.log('TIMEOUT');dump();quit(1)},110000);
  const turn=text=>new Promise(r=>{const f=x=>{if(x===c){hub.off('turn-end',f);r()}};hub.on('turn-end',f);hub.sendUser(c.id,text)});
  await turn('Create the file one.txt containing "one" in your working folder with your file tool. Then stop.'); hub.update(c.id,{dirs:[extra]}); // given in the middle of a conversation
  await turn(`Create the file two.txt containing "two" in ${extra}. Then stop.`); const has=f=>fs.existsSync(f); const good=has(path.join(cwd,'one.txt'))&&has(path.join(extra,'two.txt'))&&!hub.items(c.id).some(i=>i.kind==='ask'||i.kind==='error'); dump(); console.log(`${good?'PASS':'FAIL'} ${ai} ${mode}`); quit(good?0:1);
})().catch(e=>{console.log('ERR',e);process.exit(1)});
