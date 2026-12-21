import {spawn} from 'node:child_process';import readline from 'node:readline';
const p=spawn(process.argv[2],['app-server'],{stdio:['pipe','pipe','pipe'],windowsHide:true});
p.stderr.on('data',d=>console.log('stderr',String(d).slice(0,200)));
let id=0;const w=new Map();const seen={};let done;const fin=new Promise(r=>done=r);
const call=(method,params)=>new Promise((r,j)=>{w.set(++id,{r,j});p.stdin.write(JSON.stringify({id,method,params})+'\n')});
readline.createInterface({input:p.stdout}).on('line',l=>{const m=JSON.parse(l);
 if(m.method&&m.id!==undefined){console.log('server request',m.method);return}
 if(m.id!==undefined){const x=w.get(m.id);m.error?x.j(new Error(JSON.stringify(m.error))):x.r(m.result);return}
 seen[m.method]=(seen[m.method]||0)+1;
 if(m.method==='item/completed'&&m.params.item.type==='agentMessage')console.log('answer:',m.params.item.text);
 if(m.method==='turn/completed'){console.log('turn',m.params.turn.status,JSON.stringify(m.params.turn.error));done()}});
setTimeout(()=>{console.log('TIMEOUT',seen);p.kill();process.exit(1)},80000);
try{
await call('initialize',{clientInfo:{name:'switchboard',title:'Switchboard',version:'0.1.0'},capabilities:{experimentalApi:true}});
p.stdin.write(JSON.stringify({method:'initialized'})+'\n');
const a=await call('account/read',{refreshToken:false});console.log('account',a.account?.type,a.account?.planType);
const ms=await call('model/list',{limit:20});console.log('models',ms.data.map(m=>m.id+(m.isDefault?'*':'')+'['+m.supportedReasoningEfforts.map(e=>e.reasoningEffort).join('/')+']').join(' '));
const th=await call('thread/start',{cwd:process.cwd(),ephemeral:true,sandbox:'read-only',approvalPolicy:'never'});console.log('thread ok, model',th.model);
await call('turn/start',{threadId:th.thread.id,input:[{type:'text',text:'Reply with exactly: hello from gpt',text_elements:[]}]});
await fin;console.log(seen);
}catch(e){console.log('ERR',e.message)}
p.kill();process.exit(0);
