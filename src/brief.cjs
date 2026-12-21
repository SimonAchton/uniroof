'use strict';
// A project's brief: four short files in its folder that every chat in the project reads and keeps current.
const fs = require('node:fs'); const path = require('node:path');
const DIR = 'project-brief';
const FILES = {
  'PLAN.md': n => `# ${n}: plan\n\nWhat this project is for and how it gets there. The user and the project manager keep it current.\n\n## Goal\n\n\n## Plan\n\n`,
  'PROGRESS.md': () => `# Progress\n\nOne line per piece of work. Tick the box when the piece is done and checked: \`- [x]\`.\n\n- [ ] Write the goal and the plan in PLAN.md\n`,
  'TODO.md': () => `# To do\n\nOpen questions and small jobs that are not part of the plan yet.\n\n`,
  'MEMORY.md': () => `# Memory\n\nDecisions and facts every chat in this project should know. One short line each, newest last, with the date.\n\n`,
};
const where = cwd => path.join(cwd, DIR);
function add(cwd, name) {
  const d = where(cwd); fs.mkdirSync(d, { recursive: true });
  for (const [f, make] of Object.entries(FILES)) { try { fs.writeFileSync(path.join(d, f), make(name), { flag: 'wx' }); } catch (e) { if (e.code !== 'EEXIST') throw e; } }
  return d;
}
function state(cwd) {
  const d = where(cwd); if (!fs.existsSync(d)) return null; let text = ''; try { text = fs.readFileSync(path.join(d, 'PROGRESS.md'), 'utf8'); } catch { /* removed by hand */ }
  const boxes = text.match(/^\s*[-*] \[[ xX]\]/gm) || []; return { dir: d, total: boxes.length, done: boxes.filter(b => /x/i.test(b)).length };
}
const guide = (name, dir, manager) => `\n\nThis chat belongs to the Uniroof project "${name}". Its brief is in ${dir}: PLAN.md (goal and plan), PROGRESS.md (a checklist), TODO.md (open questions and small jobs) and MEMORY.md (decisions and facts to keep).
- Read the brief before you start work in this project.
- When you finish a piece of work and have checked it, tick its box in PROGRESS.md (- [x]). Add decisions and facts that later work needs to MEMORY.md, one short dated line each.
- Do not rewrite PLAN.md unless the user asks for it.` + (manager ? `
- You keep the brief current: update PLAN.md when the user changes direction, add a PROGRESS.md line for each piece you hand out, and keep TODO.md tidy.` : '');
module.exports = { add, state, guide, DIR };
