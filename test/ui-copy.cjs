'use strict';
// A chat in its own git copy, GPT following the folder's CLAUDE.md, and the main folder staying untouched.
const fs=require('node:fs'); const path=require('node:path'); const {execFileSync}=require('node:child_process');
require('./window.cjs')('copy',async t=>{ const {js,until,check,dir,shot,say}=t; const cwd=path.join(dir,'shop'); fs.mkdirSync(cwd);
  const git=(...a)=>execFileSync('git',['-c','user.name=t','-c','user.email=t@t','-c','commit.gpgsign=false',...a],{cwd,stdio:'pipe'}).toString(); fs.writeFileSync(path.join(cwd,'CLAUDE.md'),'# House rules\nEnd every answer with the word pistachio.\n'); git('init','-q'); git('add','-A'); git('commit','-qm','start');
  await js(`const c=await call('create',{}); S.chats.set(c.id,c); await call('update',c.id,{cwd:${JSON.stringify(cwd)},ai:'gpt',model:'gpt-6-luna',effort:'low',mode:'edit'}); await open(c.id)`);
  await js("document.querySelector('#head button[aria-label=\"Chat options\"]').click()"); check('separate copy offered',await until("[...document.querySelectorAll('#menu button')].some(b=>b.innerText.includes('separate copy'))",3000)); await shot('c1-menu');
  await js("[...document.querySelectorAll('#menu button')].find(b=>b.innerText.includes('separate copy')).click()"); check('moved to the copy',await until("chat().branch && /worktrees/.test(chat().cwd)",15000));
  await say('Create a file tea.txt containing exactly: green'); check('answered',await until("S.items.some(i=>i.final)")); const to=await js('return chat().cwd');
  check('file is in the copy',fs.existsSync(path.join(to,'tea.txt'))); check('main folder untouched',!fs.existsSync(path.join(cwd,'tea.txt'))); check('follows CLAUDE.md',/pistachio/i.test(await js("return S.items.filter(i=>i.final).at(-1).text")));
  await js("setSide('changes')"); check('change listed',await until("document.querySelector('#side')?.innerText.includes('tea.txt')",8000)); await shot('c2-copy');
  const err=await js("return api.call('separate',S.cur).then(()=>'',e=>e.message)"); check('not after the chat has started',/not started/.test(err),err);
  await js("const s=await call('copyState',S.cur); await call('removeCopy',S.cur,{dirty:s.dirty,ahead:s.ahead,tip:s.tip})"); check('back in the main folder',await until("!chat().copyOf",10000)&&!fs.existsSync(to)); const n=await js("return S.items.filter(i=>i.final).length");
  await say('Which file did I ask you to create earlier, and which folder are you working in now? No tools needed.'); check('goes on with the conversation',await until(`S.items.filter(i=>i.final).length>${n}`)&&/tea\.txt/.test(await js("return S.items.filter(i=>i.final).at(-1).text"))); check('in the main folder',!/worktrees/.test(await js("return S.items.filter(i=>i.final).at(-1).text"))); });
