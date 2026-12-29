'use strict';
// Live check: chat A must get a code word that only chat B knows, using the chat-to-chat tools. Usage: node test/peer.cjs [gpt|claude] [gpt|claude]
const os=require('node:os'),fs=require('node:fs'),path=require('node:path');
const {Store}=require('../src/store.cjs'),{Hub}=require('../src/hub.cjs'),{Codex}=require('../src/codex.cjs'),{Claude}=require('../src/claude.cjs'),{PeerHttp}=require('../src/mcp-http.cjs');
const [pa='gpt',pb='gpt']=process.argv.slice(2);
const dir=fs.mkdtempSync(path.join(os.tmpdir(),'uniroof-test-')); const cwd=path.join(dir,'work');
const M={gpt:{model:'gpt-6-luna',effort:'low'},claude:{model:'haiku'}};
(async()=>{
 const hub=new Hub(new Store(dir)); const peer=new PeerHttp(hub); await peer.start();
 hub.providers={gpt:new Codex(hub,peer),claude:new Claude(hub,dir)};
 const quit=code=>{for(const p of Object.values(hub.providers))p.closeAll();peer.stop();hub.store.flush();setTimeout(()=>process.exit(code),300)};
 setTimeout(()=>{console.log('TIMEOUT');dump();quit(1)},100000);
 const t0=Date.now(); const dump=()=>{for(const c of hub.chats){console.log(`\n## ${c.title} (${c.provider} ${c.activeModel})`);for(const i of hub.items(c.id))console.log(` [${i.kind}${i.reply?' reply':''}${i.status?' '+i.status:''}] ${(i.title||'')+' '+(i.text||'').replace(/\n/g,' ').slice(0,200)}`)}};
 // security: no token, wrong host
 console.log('no token ->',(await fetch(`http://127.0.0.1:${peer.port}/mcp`,{method:'POST',body:'{}'})).status);
 const a=hub.create({provider:pa,title:'Asker',cwd,...M[pa]}), b=hub.create({provider:pb,title:'Keeper',cwd,...M[pb]});
 const ends=n=>new Promise(r=>{const f=c=>{if(c===n){hub.off('turn-end',f);r()}};hub.on('turn-end',f)});
 let e=ends(b); hub.sendUser(b.id,'The parcel for the shop comes on day 4173. Tell that to any chat that asks. Reply only: noted.'); await e; console.log('keeper ready',Date.now()-t0,'ms');
 hub.sendUser(a.id,'Ask the chat called Keeper on which day the parcel for the shop comes. When its answer arrives, reply with just the number of the day.');
 await ends(a); await ends(b); await ends(a);
 dump(); const last=hub.items(a.id).filter(i=>i.kind==='assistant').at(-1)?.text||'';
 console.log(`\n${/4173/.test(last)?'PASS':'FAIL'} ${pa} -> ${pb} -> ${pa}, ${Date.now()-t0} ms`); quit(/4173/.test(last)?0:1);
})().catch(e=>{console.log('ERR',e);process.exit(1)});
