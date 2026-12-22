'use strict';
// Other coding agents (Gemini, Antigravity, Copilot, Cursor and any other that speaks ACP): turning them on, signing in, adding your own.
S.agents = [];
const isAgent = p => !!p && p !== 'claude' && p !== 'gpt';
function learnAgents(list) {
  S.agents = list; for (const a of list) NAMES[a.id] = a.name;
  for (const a of list) if (a.on && a.found && !S.models[a.id]?.length) api.call('models', a.id).then(m => { S.models[a.id] = m; if (chat()) drawBar(); }).catch(() => {});
}
// The model menu's part for agents: each one turned on, its own default first, then the models it offered last time.
function agentEntries(c, list, set) {
  return [...S.agents.filter(a => a.on || c.ai === a.id).flatMap(a => [{ head: a.name },
    { name: `${a.name}, its own choice`, note: a.found ? 'Uses the model set in the agent itself.' : `Not installed. ${a.install}`, on: c.ai === a.id && !c.model, run: () => set({ ai: a.id, model: null, effort: null }) },
    ...list(a.id).map(x => ({ name: x.name, note: x.note, on: c.ai === a.id && c.model === x.id, run: () => set({ ai: a.id, model: x.id, effort: null }) }))]),
  S.far ? null : { name: 'Coding agents…', note: 'Gemini, Copilot, Cursor and others', run: agentsCard }];
}
function agentsCard() {
  const list = el('div.agents'); const toggled = l => { learnAgents(l); draw(); if (chat()) drawBar(); };
  const row = a => el(`div.arow${a.found ? '' : '.missing'}`, {},
    el('div', {}, el('b', {}, a.name), el('small', {}, a.found ? a.note : `Not installed on this computer. ${a.install || ''}`), el('code', {}, a.command)),
    a.found && a.on ? el('button.btn', { onclick: async () => { try { await call('signIn', a.id); toast(`Signed in to ${a.name}.`); } catch { /* told */ } } }, 'Sign in') : null,
    a.custom ? el('button.btn', { onclick: async () => toggled(await call('removeAgent', a.id)) }, 'Remove') : null,
    el('label.switch', {}, el('input', { type: 'checkbox', checked: a.on, disabled: !a.found && !a.on, 'aria-label': `Use ${a.name}`, onchange: async e => { try { toggled(await call('setAgent', a.id, e.target.checked)); } catch { e.target.checked = !e.target.checked; } } })));
  const draw = () => list.replaceChildren(...[...S.agents].sort((a, b) => b.found - a.found).map(row));
  const name = el('input', { type: 'text', placeholder: 'Name', 'aria-label': 'Agent name' });
  const cmd = el('input', { type: 'text', placeholder: 'Command that starts it in ACP mode, e.g. myagent --acp', 'aria-label': 'Command that starts it in ACP mode' });
  const d = sheet(el('dialog.card.wide', {}, el('h3', {}, 'Coding agents'),
    el('p', {}, 'Any agent that speaks the Agent Client Protocol (ACP) works here, with its own sign-in and plan. The ones you turn on appear in the model menu. Automatic routing stays with Claude and GPT.'), list,
    el('form.addagent', { onsubmit: async e => { e.preventDefault(); try { toggled(await call('addAgent', name.value, cmd.value)); name.value = cmd.value = ''; } catch { /* told */ } } }, name, cmd, el('button.btn', { type: 'submit' }, 'Add')),
    el('div.go', {}, el('button.btn.main', { type: 'button', autofocus: true, onclick: () => d.close() }, 'Done'))));
  draw();
}
