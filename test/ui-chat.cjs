'use strict';
require('./window.cjs')('chat',async t=>{ const {js,until,shot,say,press,check,log,nativeTheme}=t;
  await shot('c1-start'); log('claude signed in:',await js('return S.status.claude.signedIn'),'| gpt:',await js('return S.status.gpt.signedIn'));
  await js("document.getElementById('newChat').click()"); check('new chat opens',await until("document.querySelector('textarea')"));
  await say('Give a short markdown sample: one heading, a two-item list, a tiny python function in a code block, and a 2x2 table. No tools.'); check('choosing shown',await until("chat().choosing",3000));
  check('answered',await until("!chat().busy && S.items.some(i=>i.final)")); await shot('c2-answer'); log('   used',await js('return JSON.stringify(chat().run)'),'title',await js('return chat().title'));
  check('no page fault in footer',await js("return !!document.querySelector('.acts span')?.textContent.includes('thinking')"));
  await say('Create a file hello.txt containing the word hi in this folder.'); check('asks permission',await until('chat().waiting')); await shot('c3-permission'); check('command shown plainly',await js("return !document.querySelector('.card pre')?.textContent.includes('powershell.exe')"));
  await press('Decline'); check('finished after decline',await until('!chat().busy')); await shot('c4-declined');
  await js("document.querySelector('.pick-model').click()"); await shot('c5-model-menu'); await js("hideMenu()");
  await press('Try a stronger model'); await until("chat().busy"); check('stronger model used',await until("!chat().busy && !chat().waiting",40000)||await js('return chat().waiting')); log('   used',await js('return JSON.stringify(chat().run)')); await js("if(chat().busy) call('stop',S.cur)"); check('stop works',await until('!chat().busy',8000));
  nativeTheme.themeSource='light'; await js("await call('update',S.cur,{ai:'claude',model:null})"); if(!await js('return S.status.claude.signedIn')){await say('Hello Claude'); check('Claude asks for sign-in',await until("document.querySelector('.card .error')")); await shot('c6-signin-light');}
},110000);
