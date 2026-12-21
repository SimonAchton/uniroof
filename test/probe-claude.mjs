import { query } from '@anthropic-ai/claude-agent-sdk';
const t=Date.now();
const env={...process.env}; for(const k of Object.keys(env)) if(/^(CLAUDE|ANTHROPIC)/.test(k)) delete env[k];
const q=query({prompt:'Reply with exactly: hello from claude',options:{env,cwd:process.cwd(),maxTurns:1,persistSession:false,includePartialMessages:true,settingSources:[],tools:[],stderr:s=>console.log('stderr',s.slice(0,300))}});
const seen={};
for await(const m of q){const k=m.type+(m.subtype?'/'+m.subtype:'');seen[k]=(seen[k]||0)+1;
 if(m.type==='system'&&m.subtype==='init')console.log('init',m.model,'auth:',m.apiKeySource,'v',m.claude_code_version);
 if(m.type==='result')console.log('result',m.subtype,m.is_error,JSON.stringify(m.result??m.errors),Date.now()-t,'ms');}
console.log(seen);
