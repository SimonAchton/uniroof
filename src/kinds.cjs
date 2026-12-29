'use strict';
// What kind of work a step of an AI was, judged by the tools it used. A step takes the first kind that fits; without one it belongs to what was done before it.
// The usual kinds suit any project. The user can change the words and file types of a project, add kinds and give a chat a fixed one.
// words: whole words in a command, a path or, for program files, in what is written. types: file types. tools and only belong to the usual kinds and are not shown.
const CODE = ['cs', 'c', 'cc', 'cpp', 'h', 'hpp', 'cjs', 'js', 'mjs', 'jsx', 'ts', 'tsx', 'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'php', 'lua', 'vue', 'svelte', 'sql', 'shader', 'hlsl', 'glsl', 'cginc', 'compute', 'ps1', 'sh', 'bat', 'css', 'scss', 'html', 'csproj', 'sln'];
const PICS = ['png', 'jpg', 'jpeg', 'webp', 'gif', 'bmp', 'tga', 'exr'];
const USUAL = [
  { id: 'talk', name: 'Communication', words: [], types: [], tools: /^mcp__uniroof__(send_message|read_chat|list_chats|start_|app_|computer_(list|check)|answer)|^(SendMessage|spawnAgent|sendInput)$|^mcp__.*(slack|gmail|mail|teams|discord)/i },
  { id: 'pictures', name: 'Pictures', words: [], types: [], tools: /^(imageView|imageGeneration)$|^mcp__uniroof__(computer_screen|browser_screenshot)$/, look: true }, // look: also a picture that is read
  { id: 'model', name: '3D modelling', words: ['blender', 'bpy', 'bmesh', 'maya', 'houdini', 'cinema4d', 'zbrush'], types: ['blend', 'glb', 'gltf', 'fbx', 'obj', 'usd', 'usdz', 'stl'] },
  { id: 'test', name: 'Building and testing', words: ['npm test', 'npm run', 'npm install', 'npm ci', 'yarn test', 'yarn build', 'pnpm test', 'pnpm run', 'dotnet test', 'dotnet build', 'dotnet publish', 'pytest', 'unittest', 'jest', 'vitest', 'mocha', 'playwright', 'cypress', 'cargo test', 'cargo build', 'go test', 'go build', 'gradle', 'gradlew', 'mvn', 'msbuild', 'cmake', 'ctest', 'ninja', 'xcodebuild', 'docker build', 'tsc', 'runTests', 'batchmode', 'RunUAT', 'UnrealBuildTool'], types: [], only: 'commands', run: /(?:^|[;&|(]\s*)make(?:\s|$)|(?:^|[;&|(]\s*|\b(?:node|electron\S*|python3?|bash|sh|powershell|pwsh)\s[^\n;|&<]*?)["']?(?:[^\s"';|&<]*\/)?(?:tests?\/[\w.-]+|[\w.-]*(?:test|build)[\w.-]*)\.(?:[cm]?[jt]s|py|sh|ps1|exe|bat|cmd)\b/im },
  { id: 'code', name: 'Coding', words: ['git', 'eslint', 'prettier'], types: CODE, tools: /^(Grep|Glob)$/ },
  { id: 'film', name: 'Film and sound', words: ['ffmpeg', 'ffprobe', 'whisper'], types: ['mp4', 'mov', 'mkv', 'webm', 'wav', 'mp3', 'ogg', 'flac'] },
  { id: 'notes', name: 'Notes and planning', words: [], types: ['md', 'docx', 'pdf', 'xlsx'], tools: /^(TodoWrite|Task(Create|Update|List|Get)|Skill|ToolSearch|WebSearch|WebFetch|webSearch|update_plan|EnterPlanMode|ExitPlanMode)$/ },
];
const FIXED = [{ id: 'restart', name: 'Restart after shortening' }, { id: 'none', name: 'Not assigned' }]; // never by a rule
const NAMES = Object.fromEntries([...USUAL, ...FIXED].map(k => [k.id, k.name])); const PASSING = new Set(['talk', 'pictures', 'restart']); // what comes after them goes on with the work before

const esc = s => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'); const list = (l, most) => [...new Set((Array.isArray(l) ? l : []).map(x => String(x).replace(/\s+/g, ' ').trim().slice(0, 60)).filter(Boolean))].slice(0, most);
const plain = k => ({ id: k.id, name: k.name, words: k.words, types: k.types });
// What the user, or the home of a project on another computer, gives as the kinds: checked, or null for the usual ones.
function tidy(l) {
  if (!Array.isArray(l)) return null; const seen = new Set(); const out = l.slice(0, 40).map((k, i) => { const known = USUAL.find(u => u.id === k?.id); const id = known ? k.id : /^own-[\w-]{1,20}$/.test(k?.id) ? k.id : `own-${Date.now().toString(36)}${i}`; if (seen.has(id)) return null; seen.add(id);
    return { id, name: String(k?.name || '').replace(/\s+/g, ' ').trim().slice(0, 40) || known?.name || 'New kind', words: list(k?.words, 80), types: list(k?.types, 60).map(t => t.replace(/^\*?\./, '').toLowerCase()).filter(t => /^[\w+-]{1,12}$/.test(t)) }; }).filter(Boolean);
  return JSON.stringify(out) === JSON.stringify(USUAL.map(plain)) ? null : out;
}
function rules(own) { // ready to use; the user's own kinds come first in their list
  return (own || USUAL).map(k => { const u = USUAL.find(u => u.id === k.id); return { id: k.id, tools: u?.tools, look: u?.look, only: u?.only, run: u?.run,
    words: k.words.length ? new RegExp(`(?<![a-z0-9])(?:${k.words.map(w => esc(w).replace(/ /g, '\\s+')).join('|')})(?![a-z0-9])`, 'i') : null, types: k.types.length ? new RegExp(`\\.(?:${k.types.map(esc).join('|')})(?![a-z0-9])`, 'i') : null }; });
}
const cut = (s, n = 20000) => typeof s === 'string' ? s.slice(0, n) : ''; const program = new RegExp(`\\.(?:${CODE.join('|')})$`, 'i'), picture = new RegExp(`\\.(?:${PICS.join('|')})$`, 'i');
// One use of a tool -> what the rules look at.
function use(name, i = {}) {
  if (/^(Bash|PowerShell|exec|shell|commandExecution|local_shell_call|exec_command)$/.test(name)) return { name, command: true, text: cut(Array.isArray(i.command) ? i.command.join(' ') : i.command || i.cmd || i.text) };
  const file = cut(i.file_path || i.notebook_path || i.path, 1000); if (name === 'Read' && picture.test(file)) return { name, pic: true, text: '' };
  if (name === 'fileChange') return { name, text: (i.changes || []).map(c => c.path + (program.test(c.path) ? '\n' + cut(c.diff) : '')).join('\n') };
  if (/^(Edit|MultiEdit|Write|NotebookEdit)$/.test(name)) return { name, text: file + (program.test(file) ? '\n' + cut(i.content || i.new_string || i.new_source) : ''), file };
  if (/^(Read|Glob|Grep)$/.test(name)) return { name, text: [file, i.glob, name === 'Glob' ? i.pattern : ''].filter(Boolean).join('\n') };
  if (/^(Agent|Task)$/.test(name)) return { name, text: '' }; // what the helper does is counted by itself
  if (/^mcp__uniroof__computer_/.test(name)) return { name, command: true, text: cut(i.command || i.start || i.from) }; return { name, text: name.startsWith('mcp__') ? `${name.replace(/_/g, ' ')}\n${cut(JSON.stringify(i), 4000)}` : '' };
}
const fits = (r, u) => !!(r.tools?.test(u.name) || r.look && u.pic || (!r.only || u.command) && u.text && (r.words?.test(u.text) || (r.run && u.text.split('\n').some(l => r.run.test(l.slice(0, 500)))) || (u.file && r.id !== 'code' && r.types ? r.types.test(u.file) : r.types?.test(u.text))));
// before: { last, begun }: the work before this step, and whether another chat's message began this answer and nothing was done yet. uses: [{ name, input }]
function kind(rs, uses, before = {}) { if (!uses.length) return before.begun ? 'talk' : before.last || 'none'; const l = uses.map(u => use(u.name, u.input || {})); for (const r of rs) if (l.some(u => fits(r, u))) return r.id; return before.last || 'none'; }
module.exports = { USUAL: USUAL.map(plain), FIXED, NAMES, PASSING, tidy, rules, kind };
