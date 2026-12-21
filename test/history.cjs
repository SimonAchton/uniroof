'use strict';
// Read-only check: existing Claude and GPT chats can be listed and opened. Prints counts only, not contents.
const {Codex}=require('../src/codex.cjs'),{Claude}=require('../src/claude.cjs'); const os=require('node:os');
(async()=>{const hub={emit(){},items:()=>[]}; const g=new Codex(hub,null),c=new Claude(hub,os.tmpdir());
 for(const [n,p] of [['claude',c],['gpt',g]]){try{let t=Date.now();const l=await p.history(300);console.log(n,'chats:',l.length,(Date.now()-t)+'ms','folders:',new Set(l.map(x=>x.cwd)).size,'untitled:',l.filter(x=>x.title==='Untitled').length);
  for(const h of l.slice(0,3)){t=Date.now();const i=await p.readHistory(h);const k={};i.forEach(x=>k[x.kind]=(k[x.kind]||0)+1);console.log('  open:',JSON.stringify(k),(Date.now()-t)+'ms')}
  console.log('  status',JSON.stringify(await p.status()));}catch(e){console.log(n,'ERR',e.message)}}
 g.closeAll();process.exit(0)})();
