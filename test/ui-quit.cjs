'use strict';
// Closing the app must not hang: two busy terminals, a page in the browser pane that a local server keeps open, and a GPT conversation.
const http=require('node:http');
require('./window.cjs')('quit'+(process.env.N||''),async t=>{ const {js,until,check}=t; const what=process.env.WHAT||'term web gpt';
  await js("await create()"); if(what.includes('term')){ await js("toggleTerm(true)"); check('terminal opens',await until("P.terms.size===1",15000)); await js(`const n=await api.call('termOpen',S.cur,80,24); await api.call('termWrite',n.id,'${process.platform==='win32'?'while($true){Get-Date}':'while true; do date; done'}\\r')`); }
  if(what.includes('web')){ const srv=http.createServer((q,r)=>{r.setHeader('content-type','text/html');r.end('<title>Shop</title><input id=n>')}); await new Promise(r=>srv.listen(0,'127.0.0.1',r)); await js(`setSide('browser'); await api.call('webGo',S.cur,'url','http://127.0.0.1:${srv.address().port}/')`); check('page opens',await until("P.web?.title==='Shop'",8000)); if(what.includes('close')) srv.close(); }
  if(what.includes('gpt')){ await js("await call('update',S.cur,{ai:'gpt',model:'gpt-6-luna',effort:'low'})"); await t.say('Reply with ok.'); check('answered',await until("S.items.some(i=>i.final)")); }
  await t.wait(1500); },45000);
