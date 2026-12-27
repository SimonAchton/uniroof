# How Uniroof picks a model (researched 21 Dec 2026, updated the same evening for Opus 5.6)

## Update: Opus 5.6 and Sonnet 5.6 (released 21 Dec 2026)
The app asks for "opus" and "sonnet", which the bundled Claude program (0.3.354) now maps to Opus 5.6 and Sonnet 5.6. Changes, from Anthropic's launch post (https://www.anthropic.com/claude-opus-5-6-and-sonnet-5-6; maker's own runs at highest effort, no independent check yet):
- Coding level 4 now goes to Claude: FrontierCode 2.0 57.6% vs Astra 44.1%, Terminal-Bench 4.1 73.0% vs 67.3%.
- Apps and automation now go to Claude: AutomationBench 1.5 63.0% vs Astra 45.0%. (The older independent figure, 82.4% vs 64.7%, compared Astra with Opus 5.5.)
- Maths and science: no clear winner any more (Terminal-Bench-Science 79.3% vs 78.9%), so the one with more usage left gets it.
- Fable 5.2 is no longer used: Opus 5.6 scores higher on every shared row (for example AA Intelligence Index 65 vs 62, Harvey LAB 2219 vs 2132) at half the price. Hardest research and planning use Opus at xhigh.
- Unchanged for lack of new figures: code review and visual design (GPT).
- Opus 5.6's reasoning only carries over within the account that produced it, so switching account mid-chat loses earlier reasoning (the conversation itself stays).
- Anthropic raised paid-plan usage limits up to 2x from 21 Dec to 3 Jan.

The tables below are the original research; where they disagree with this update, the update wins.

The code is `src/router.cjs`. Change the tables there when new models or comparisons come out.

1. The smallest model (GPT Luna, or Claude Haiku when only Claude is signed in) labels each message: a kind of work and a difficulty from 1 to 4. It takes about 3 seconds. If neither is reachable, simple word rules are used.
2. The kind decides which AI is ahead. The difficulty decides model and effort.
3. An AI that is close to its usage limit is passed over when the other is available.
4. In a running chat, the AI only changes for hard work where the gap is large. Very long chats keep their model unless the work gets harder, because switching means re-reading the whole conversation.
5. "Yes", "go on" and answers from other chats keep the previous choice.

## Which AI

| Work | Goes to | Why |
|---|---|---|
| Writing, research, planning | Claude | Opus 5.5 leads on knowledge work (AA-Briefcase 1789 vs 1750) and factual accuracy (AA-Omniscience 48 vs 43) |
| Coding, levels 1 to 3 | Claude | Nearly level on coding (FrontierCode 46.9% vs 48.4%), at a lower cost per task ($8.06 vs $12.22) |
| Coding, level 4 | GPT | Astra leads on long terminal work (66.2% vs 59.1%) |
| Code review | GPT | Astra found 144 of 245 known bugs, Opus 73 (Kodus, which sells a competing product) |
| Maths and science | GPT | HLE-Diamond 73.9% vs 67.9%, Terminal-Bench-Science 82.9% vs 59.0% |
| Apps and automation | GPT | AutomationBench 82.4% vs 64.7% |
| Visual design | GPT | OpenAI's own positioning plus one small test. Weak evidence |
| Quick questions, data | Whichever has more usage left | No clear winner |

The figures compare GPT-6.3 Astra with Claude Opus 5.5 at maximum effort. No independent comparison of the smaller models was found, so those follow each maker's own advice.

## Which model and effort

| Level | Claude | GPT |
|---|---|---|
| 1 trivial | Haiku, low | Luna, low |
| 2 ordinary | Sonnet, medium | Sol, medium (Terra for writing, visual, apps) |
| 3 hard | Opus, medium | Sol, high (Astra for writing, visual, science, review, apps) |
| 4 hardest | Opus, high (Fable for research and planning) | Astra, high |

Exact values per kind of work are in `TABLE`.

## A project that takes no older GPT model (27 Dec 2026)
A project can set the oldest GPT version its chats and helpers get by themselves, in its brief: `project-brief/MODELS.json` with `{ "gptFrom": "6.3" }`. The code is `src/gpt-from.cjs`.

- Everything below that version is left out. If the family in the table has none left, Sol is taken, else Astra, with the effort of the table, so small work stays cheap. A newer Sol is used as soon as OpenAI lists it.
- It also counts for very long chats, for shortening a chat, for Codex's built-in helper agents and for a chat without a model of its own.
- If no model is new enough, a chat that is not tied to GPT goes to Claude; otherwise it says so. It never falls back to an older one. The same goes for a file with a mistake in it.
- A model the user has chosen for a chat stays. The small model that labels messages is outside every project and stays too.
- The file is read for each message and goes along to paired computers with the next piece of work. Projects without it notice nothing.

## Sources
- https://platform.claude.com/docs/en/about-claude/models/choosing-a-model
- https://platform.claude.com/docs/en/build-with-claude/effort
- https://learn.chatgpt.com/docs/models
- https://learn.chatgpt.com/codex/model-selection
- https://learn.chatgpt.com/codex/pricing
- https://learn.chatgpt.com/codex/agent-configuration/subagents
- https://artificialanalysis.ai/models/comparisons/gpt-6-3-astra-vs-claude-opus-5-5
- https://kodus.io/en/gpt-astra-vs-claude/
- https://overchat.ai/ai-hub/gpt-6-3-astra-vs-claude-opus-5-5
