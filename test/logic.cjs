'use strict';
// Checks hub and router rules with stand-in AIs: no sign-in, no usage. Usage: node test/logic.cjs
const fs=require('node:fs'),os=require('node:os'),path=require('node:path'),assert=require('node:assert');
const {Store}=require('../src/store.cjs'),{Hub}=require('../src/hub.cjs'),{Router}=require('../src/router.cjs'),{peerTools}=require('../src/peer-tools.cjs');
const wait=ms=>new Promise(r=>setTimeout(r,ms)); let n=0; const ok=(name,c)=>{assert(c,name);n++;};
function setup(label={kind:'quick',level:1,title:'A title'},fail={}) {
  const hub=new Hub(new Store(fs.mkdtempSync(path.join(os.tmpdir(),'switchboard-test-')))); const log=[]; const st={label};
  const ai=p=>({ status:async()=>({signedIn:fail.out!==p}), close:async()=>{}, stop:async()=>{}, configure(){}, models:async()=>p==='claude'?['haiku','sonnet','opus','fable'].map(id=>({id,name:id,efforts:[]})):['gpt-6-luna','gpt-5.6-luna','gpt-6.2-sol','gpt-6-sol','gpt-6.1-terra','gpt-6.3-astra'].map(id=>({id,name:id,efforts:['low','medium','high','xhigh','max']})),
    quick:async(i,t,s)=>s.properties.chat?{...st.label,chat:st.to||'new'}:st.label,
    turn:async(c,job)=>{log.push({p,chat:c.id,run:job.run,text:job.text}); if(st.limit===p){st.limit=null;throw Object.assign(new Error('limit'),{code:'limit'});} c.session||=p+'-'+c.id; await wait(st.slow||5); const a=(st.say||'answer')+' '+log.length; hub.put(c.id,{kind:'assistant',text:a}); hub.answer(c.id,a);} });
  hub.providers={claude:ai('claude'),gpt:ai('gpt')}; hub.router=new Router(hub); const idle=async()=>{do await wait(15); while(hub.list().some(c=>c.busy||c.queued));}; return {hub,log,st,idle};
}
const L=(kind,level)=>({kind,level,title:'T'});
(async()=>{
  { const {hub,log,st,idle}=setup(L('writing',2)); const c=hub.create({cwd:'x'}); hub.sendUser(c.id,'write a note'); await idle(); ok('writing goes to Claude Sonnet',log[0].p==='claude'&&log[0].run.model==='sonnet'); ok('title from label',c.title==='T');
    st.label=L('review',3); hub.sendUser(c.id,'review this code'); await idle(); ok('hard review moves to GPT Astra',log[1].p==='gpt'&&log[1].run.model==='gpt-6.3-astra'); ok('conversation carried over',log[1].text.includes('write a note')&&log[1].text.includes('answer 1')&&log[1].text.endsWith('review this code'));
    st.label=L('quick',1); hub.sendUser(c.id,'what is 2+2'); await idle(); ok('simple follow-up drops to newest Luna, same AI',log[2].run.model==='gpt-6-luna'&&!log[2].text.includes('carried'));
    st.label=L('coding',4); hub.sendUser(c.id,'yes, go on'.slice(0,3)); await idle(); ok('"yes" keeps the choice',log[3].run.model==='gpt-6-luna');
    hub.again(c.id); await idle(); ok('again is one step stronger',log[4].run.model==='gpt-6.2-sol');
    hub.update(c.id,{ai:'claude',model:'opus',effort:'max'}); hub.sendUser(c.id,'hi'); await idle(); ok('manual choice wins',log[5].p==='claude'&&log[5].run.model==='opus'&&log[5].run.effort==='max'); ok('back to first session, only the missed part carried',c.session==='claude-'+c.id&&!log[5].text.includes('write a note')&&log[5].text.includes('review this code'));
    ok('final answers marked',hub.items(c.id).filter(i=>i.final).length===6); }
  { const {hub,log,st,idle}=setup(L('coding',2)); st.limit='claude'; const c=hub.create({cwd:'x'}); hub.sendUser(c.id,'fix it'); await idle(); ok('usage limit falls over to GPT',log.length===2&&log[1].p==='gpt'&&!hub.items(c.id).some(i=>i.kind==='error'));
    const d=hub.create({cwd:'x'}); hub.sendUser(d.id,'fix that'); await idle(); ok('limited AI is skipped afterwards',log[2].p==='gpt'); const e=hub.create({cwd:'x',ai:'claude'}); st.limit='claude'; hub.sendUser(e.id,'x'); await idle(); ok('a Claude-only chat reports the limit',hub.items(e.id).some(i=>i.code==='limit')); }
  { const {hub,log,idle}=setup(L('writing',2),{out:'claude'}); const c=hub.create({cwd:'x'}); hub.sendUser(c.id,'write'); await idle(); ok('only GPT signed in',log[0].p==='gpt'&&log[0].run.model==='gpt-6.1-terra'); }
  { const {hub,st,idle}=setup(L('coding',1)); hub.router.usage.claude={windows:[{id:'five_hour',used:90,resetsAt:Date.now()+9e6}]}; const c=hub.create({cwd:'x'}); hub.sendUser(c.id,'fix'); await idle(); ok('nearly used-up AI is passed over',c.provider==='gpt'); }
  { const {hub,log,st,idle}=setup(L('coding',2)); const p=hub.createProject({name:'P',cwd:'x'}); await hub.sendProject(p.id,'build a login page'); await idle(); const a=hub.members(p.id)[0]; ok('new project chat made',hub.members(p.id).length===1&&a.title==='T');
    st.to=a.id; await hub.sendProject(p.id,'make its button blue'); await idle(); ok('second message reaches the same chat',hub.members(p.id).length===1); const f=hub.feed(p.id); ok('feed in order',f.map(i=>i.kind).join()==='user,assistant,user,assistant'&&f[0].dispatched);
    const m=hub.setManager(p.id,true); ok('manager made once',m.role==='manager'&&hub.setManager(p.id,true).id===m.id); st.to=m.id; st.slow=60; await hub.sendProject(p.id,'plan it'); await wait(20); const T=Object.fromEntries(peerTools(hub,m.id).map(t=>[t.name,t])); ok('ordinary chats cannot start chats',!peerTools(hub,a.id).some(t=>t.name==='start_chat'));
    const before=log.length; await T.start_helper.run({title:'One',task:'do 1'}); await T.start_helper.run({title:'Two',task:'do 2'}); await T.start_chat.run({title:'Area',message:'do 3'}); await idle(); const mine=log.slice(before).filter(l=>l.chat===m.id); ok('all three answers came back, read together',mine.map(l=>l.text).join().match(/answered your message/g).length===3&&mine.length<3); ok('helpers belong to the manager',hub.chats.filter(c=>c.parent===m.id).length===2);
    const h=hub.chats.find(c=>c.parent); ok('helpers cannot start helpers',!peerTools(hub,h.id).some(t=>t.name==='start_helper')); await hub.remove(m.id); ok('helpers removed with the manager',!hub.chats.some(c=>c.parent)); hub.removeProject(p.id); ok('chats survive the project',hub.chats.includes(hub.chat(a.id))&&!a.projectId); }
  console.log(n+' checks passed'); process.exit(0);
})().catch(e=>{console.log('FAILED:',e.message,e.code==='ERR_ASSERTION'?'':e.stack);process.exit(1);});
