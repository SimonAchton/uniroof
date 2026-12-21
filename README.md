# Uniroof

A desktop app for Windows, macOS and Linux that puts Claude, GPT and other coding agents in one window.

- All your chats in one list, whichever AI they use. Chats can message each other.
- Each message goes to the model that fits it best, or costs least: quick questions to small models, hard work to the strongest ones. See [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md).
- Projects: a group view of several chats, with an optional project manager chat that hands out the work.
- You can bring in chats you already have in Claude Code and Codex.
- Select text in a chat or file to quote it, comment on it, or ask about it in a new chat or a branch.
- Pin chats and projects, sort chats into groups, and drag them where they belong.
- Five access modes: ask first, edit files, auto (a second AI check looks at risky steps), plan only, and bypass permissions. Give a chat or a whole project access to more folders.
- Search inside every chat, including the ones in Claude Code and Codex, and branch a new chat from any reply.
- Review changes piece by piece: keep one, undo another.
- A project brief (plan, progress, to-dos, memory) that every chat in a project reads and updates.
- Separate git copies, so chats do not write over each other. Setup and cleanup commands come only from the app's own settings, and removing work that exists nowhere else asks twice.
- Usage for both subscriptions, several sign-ins per AI, a context meter for each chat, and a count of running agents.
- A browser pane, a terminal and a file view, in light and dark.
- Other coding agents as chats: Gemini, Antigravity, GitHub Copilot, Cursor, Qwen, Goose, OpenCode and any other agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com). Turn them on under the model menu, "Coding agents…".

Claude and GPT run through their makers' own programs, signed in with your own accounts: Claude through the Claude Agent SDK, GPT through `codex app-server`. The app never reads or stores passwords or tokens.

## Run it

Needs Node.js. Claude comes with the npm packages. For the GPT side, install OpenAI's own program once and sign in:

- Windows and macOS: the ChatGPT/Codex desktop app. On a Mac without it, a `codex` on your PATH is used.
- Linux: `npm install -g @openai/codex`

On Linux, npm compiles the terminal part, which needs Python, `make` and a C++ compiler (`build-essential` on Debian and Ubuntu).

```
npm install
npm start
```

For another coding agent, install its own program and sign in to it once; the app finds it on your PATH. Gemini CLI now serves paid API keys and Code Assist only; with a Google account use Antigravity CLI (`agy`).

`node build.cjs` makes the program for the computer it runs on. Each system builds its own.

| System | Result |
|---|---|
| Windows | `dist/Uniroof-win32-x64/Uniroof.exe` |
| macOS, Apple silicon | `dist/Uniroof-darwin-arm64/Uniroof.app` |
| macOS, Intel | `dist/Uniroof-darwin-x64/Uniroof.app` |
| Linux | `dist/Uniroof-linux-x64/uniroof` |

A Mac app built this way is signed for your own computer only. To give it to others, set `UNIROOF_SIGN` to the name of your Developer ID certificate, and have Apple notarise the result.

The Linux version has not been tried on a real Linux computer yet.

## Tests

`bash test/all.sh <output folder>` runs the logic, window and program tests side by side. Some tests send short real messages to both AIs.

## Licence

[MIT](LICENSE). The icons in `ui/icons.js` come from [Lucide](https://lucide.dev) under [their own licence](ui/icons-LICENSE.txt). The Claude and Codex programs the app runs are not part of this repo and have their makers' terms.
