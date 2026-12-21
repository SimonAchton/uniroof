# Uniroof

A Windows desktop app that puts Claude, GPT and other coding agents in one window.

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

## Download

Take the zip from [Releases](https://github.com/SimonAchton/uniroof/releases), unzip it anywhere and start `Uniroof.exe`. Windows warns about an unknown publisher the first time, because the app is not signed: choose More info, then Run anyway.

- GPT needs the OpenAI Codex app installed and signed in.
- Claude runs in Anthropic's own program, which is not in the zip. The app downloads it from Anthropic's npm page when you press Get Claude, and checks that it is the published file. You sign in inside that program, with your Claude subscription or an Anthropic API account.

Uniroof is not made or endorsed by Anthropic or OpenAI.

## Run it from the code

Needs Node.js, and the OpenAI Codex app installed for the GPT side (the app uses the `codex.exe` it installs). Claude comes with the npm packages.

```
npm install
npm start
```

For another coding agent, install its own program and sign in to it once; the app finds it on your PATH. Gemini CLI now serves paid API keys and Code Assist only; with a Google account use Antigravity CLI (`agy`).

Package it for Windows with `node build.cjs`. The app goes to `dist/Uniroof-win32-x64/`. That copy contains Anthropic's program and is for your own use; `node build.cjs share` makes the zip that may be passed on.

## Tests

`bash test/all.sh <output folder>` runs the logic, window and program tests side by side. Some tests send short real messages to both AIs.

## Licence

[MIT](LICENSE). The icons in `ui/icons.js` come from [Lucide](https://lucide.dev) under [their own licence](ui/icons-LICENSE.txt). The Claude and Codex programs the app runs are not part of this repo and have their makers' terms.
