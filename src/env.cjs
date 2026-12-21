'use strict';
const fs = require('node:fs');
// Both programs run with the user's own sign-in. Drop inherited Claude/Anthropic/OpenAI variables so that
// starting Switchboard from inside another agent, or having an API key set, never changes who pays for a chat.
function cleanEnv() {
  const env = { ...process.env };
  for (const k of Object.keys(env)) if (/^(CLAUDE|ANTHROPIC|OPENAI|CODEX|ELECTRON_)/i.test(k)) delete env[k];
  return env;
}
// What the AI gets for an attached file that is not a picture: small text files in full, so even the smallest model has read them; others as a path to open.
function attached(file) {
  try {
    if (fs.statSync(file).size <= 40000) { const t = fs.readFileSync(file); if (!t.includes(0) && Buffer.from(t.toString('utf8')).equals(t)) return `\n\nThe user attached the file ${file}. Its full contents:\n<attached_file>\n${t.toString('utf8')}\n</attached_file>`; }
  } catch { /* the AI's own tools will report what is wrong */ }
  return `\n\nThe user attached this file. Open it with your tools before answering: ${file}`;
}
module.exports = { attached, cleanEnv };
