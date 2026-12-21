'use strict';
// Other coding agents, reached through the Agent Client Protocol (ACP): one open standard that Gemini CLI, Antigravity, GitHub Copilot,
// Qwen Code, Goose, OpenCode, Cursor and many more speak. Each runs as the user installed it, with the user's own sign-in.
// The launch commands are the ones each maker documents (and the ACP registry lists), checked 21 Dec 2026.
const fs = require('node:fs'); const path = require('node:path'); 
const KNOWN = [
  { id: 'gemini', name: 'Gemini', cmd: 'gemini', args: ['--acp'], install: 'npm install -g @google/gemini-cli', note: 'Google’s Gemini CLI. Since June 2026 it needs a paid Gemini API key or a Code Assist licence; with a Google account, use Antigravity.' },
  { id: 'agy', name: 'Antigravity', cmd: 'agy', args: ['acp'], install: 'Install Antigravity CLI from antigravity.google', note: 'Google’s Antigravity CLI, signed in with a Google account. Has the Gemini 4 models.', login: ['acp', '--login'] },
  { id: 'copilot', name: 'GitHub Copilot', cmd: 'copilot', args: ['--acp', '--stdio'], install: 'npm install -g @github/copilot', note: 'GitHub Copilot CLI, with your Copilot plan.' },
  { id: 'qwen', name: 'Qwen Code', cmd: 'qwen', args: ['--acp'], install: 'npm install -g @qwen-code/qwen-code', note: 'Alibaba’s Qwen Code.' },
  { id: 'cursor', name: 'Cursor', cmd: 'cursor-agent', args: ['acp'], install: 'Install the Cursor CLI from cursor.com/cli', note: 'Cursor’s agent, with your Cursor plan.' },
  { id: 'opencode', name: 'OpenCode', cmd: 'opencode', args: ['acp'], install: 'Install OpenCode from opencode.ai', note: 'Open source; works with many model providers.' },
  { id: 'goose', name: 'Goose', cmd: 'goose', args: ['acp'], install: 'Install Goose from block.github.io/goose', note: 'Open source, from Block; works with many model providers.' },
  { id: 'cline', name: 'Cline', cmd: 'cline', args: ['--acp'], install: 'npm install -g cline', note: 'Cline’s command-line agent.' },
  { id: 'auggie', name: 'Augment', cmd: 'auggie', args: ['--acp'], install: 'npm install -g @augmentcode/auggie', note: 'Augment Code’s agent.' },
  { id: 'kimi', name: 'Kimi', cmd: 'kimi', args: ['acp'], install: 'Install Kimi CLI from moonshot.ai', note: 'Moonshot’s Kimi.' },
  { id: 'vibe', name: 'Mistral Vibe', cmd: 'vibe-acp', args: [], install: 'Install Mistral Vibe from mistral.ai', note: 'Mistral’s coding agent.' },
];
const RESERVED = ['claude', 'gpt', 'any'];

// Splits a command line the way a shell would: spaces separate, quotes group.
function split(line) { const out = []; String(line).replace(/"([^"]*)"|'([^']*)'|(\S+)/g, (_, a, b, c) => { out.push(a ?? b ?? c); return ''; }); return out; }
// The program's full path, or null when it is not installed. Windows finds .exe, .cmd and .bat on the PATH; elsewhere a program is a file that may be run.
function locate(cmd) {
  if (!cmd) return null; if (path.isAbsolute(cmd)) return fs.existsSync(cmd) ? cmd : null;
  // Looked up in the PATH here rather than with where.exe: eleven programs to start would hold up the window.
  const dirs = (process.env.PATH || process.env.Path || '').split(path.delimiter).filter(Boolean); const win = process.platform === 'win32'; const exts = !win || /\.\w+$/.test(cmd) ? [''] : ['.exe', '.cmd', '.bat', ''];
  for (const ext of exts) for (const d of dirs) { const f = path.join(d.replace(/^"|"$/g, ''), cmd + ext); try { if (fs.statSync(f).isFile()) { if (!win) fs.accessSync(f, fs.constants.X_OK); return f; } } catch { /* not here */ } }
  return null;
}
// The agents the user can choose from: the known ones plus their own, each with where it was found.
function catalogue(settings) {
  const s = settings.agents ||= { on: [], custom: [] };
  const own = s.custom.map(c => { const [cmd, ...args] = split(c.command); return { id: c.id, name: c.name, cmd, args, custom: true, command: c.command, note: 'Added by you.' }; });
  return [...KNOWN, ...own].map(a => ({ ...a, path: locate(a.cmd), on: s.on.includes(a.id) }));
}
module.exports = { KNOWN, RESERVED, catalogue, locate, split };
