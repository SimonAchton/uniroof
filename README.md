# Switchboard

A Windows desktop app that puts Claude and GPT in one window.

- All your chats in one list, whichever AI they use. Chats can message each other.
- Each message goes to the model that fits it best, or costs least: quick questions to small models, hard work to the strongest ones. See [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md).
- Projects: a group view of several chats, with an optional project manager chat that hands out the work.
- You can bring in chats you already have in Claude Code and Codex.
- Usage for both subscriptions, several sign-ins per AI, a context meter for each chat, and a count of running agents.
- A browser pane, a terminal and a file view, in light and dark.

Both AIs run through their makers' own programs, signed in with your own accounts: Claude through the Claude Agent SDK, GPT through `codex app-server`. The app never reads or stores passwords or tokens.

## Run it

Needs Node.js, and the OpenAI Codex app installed for the GPT side (the app uses the `codex.exe` it installs). Claude comes with the npm packages.

```
npm install
npm start
```

Package it for Windows with `node build.cjs`. The app goes to `dist/Switchboard-win32-x64/`.

## Tests

`bash test/all.sh <output folder>` runs the logic, window and program tests side by side. Some tests send short real messages to both AIs.
