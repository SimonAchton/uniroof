'use strict';
// Removes the GPT conversations that these checks started, so they do not fill up the Codex history. Only ones whose folder is a throwaway test folder.
const {Codex}=require('../src/codex.cjs'); const path=require('node:path'),os=require('node:os');
(async()=>{const g=new Codex({emit(){},items:()=>[]},null); const mine=[path.join(__dirname,'..','dist','test-'),path.join(os.tmpdir(),'switchboard-test-'),path.join(os.tmpdir(),'switchboard-ui-')].map(x=>x.toLowerCase()); const norm=x=>(x||'').replace(/^\\\\\?\\/,'').toLowerCase();
 const l=(await g.history(400)).filter(h=>mine.some(m=>norm(h.cwd).startsWith(m))); if(process.argv.includes('--list')) for(const h of l) console.log(h.cwd,'|',h.title.slice(0,60)); else for(const h of l) await g.call('thread/delete',{threadId:h.id}).catch(e=>console.log(e.message)); console.log(l.length,process.argv.includes('--list')?'found':'removed'); g.closeAll(); process.exit(0)})();
