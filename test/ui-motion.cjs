'use strict';
// Motion: the working glow round the message box, the shimmering "working" line, rows gliding to new places, the dot pop, the fade between chats. Uses no AI.
require('./window.cjs')('motion',async t=>{ const {w,js,shot,check,nativeTheme}=t; w.setSize(1100,600); nativeTheme.themeSource='light';
  await js(`window.X={}; const mk=async(t,x)=>{const c=await call('create',{}); await call('update',c.id,{title:t}); X[c.id]=x; return c.id};
    window.A=await mk('Older chat',{provider:'claude',updatedAt:Date.now()-5e6}); window.B=await mk('Price list',{provider:'claude',busy:true,updatedAt:Date.now()-1e6}); window.C=await mk('Menu text',{provider:'gpt',updatedAt:Date.now()-2e6});
    await new Promise(r=>setTimeout(r,800)); for(const [id,x] of Object.entries(X)) S.chats.set(id,{...S.chats.get(id),...x}); await open(B); await new Promise(r=>setTimeout(r,700))`);
  check('glow while working',await js("window.fake=()=>{for(const [id,x] of Object.entries(X)) S.chats.set(id,{...S.chats.get(id),...x})}; fake(); drawBar(); drawLog(); const b=document.querySelector('.box'); return b.classList.contains('glow') && getComputedStyle(b,'::before').animationPlayState==='running'"));
  check('working line shimmers',await js("const s=document.querySelector('.typing .shine'); return !!s && getComputedStyle(s).animationName==='shine'"));
  await js('fake(); drawBar(); drawLog()'); await shot('m1-glow-light'); nativeTheme.themeSource='dark'; await new Promise(r=>setTimeout(r,400)); await js('fake(); drawBar(); drawLog()'); await shot('m2-glow-dark'); nativeTheme.themeSource='light';
  const moved=await js("fake(); drawList(); S.chats.set(A,{...S.chats.get(A),updatedAt:Date.now()}); drawList(); return [...document.querySelectorAll('#list [data-k]')].map(r=>r.getAnimations().length).join(',')"); t.log('   animations per row after a move:',moved);
  check('rows glide when the order changes',moved.split(',').filter(n=>n>0).length>=2);
  check('dot pops when a chat needs you',await js("fake(); drawList(); S.chats.set(C,{...S.chats.get(C),busy:true,waiting:true}); drawList(); return document.querySelector(`#list [data-k='${C}'] i.dot`).getAnimations().length>0"));
  check('no pop for a redraw without change',await js("await new Promise(r=>setTimeout(r,600)); fake(); S.chats.set(C,{...S.chats.get(C),busy:true,waiting:true}); drawList(); return document.querySelector(`#list [data-k='${C}'] i.dot`).getAnimations().length===0"));
  check('glow stops when it needs you',await js("fake(); S.chats.set(B,{...S.chats.get(B),waiting:true}); drawBar(); return !document.querySelector('.box').classList.contains('glow')"));
  check('switching chats fades in',await js("await open(C); return $('scroll').getAnimations().length>0"));
},60000);
