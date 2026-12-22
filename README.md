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

## Use your other computers

Chats can run commands, copy files, take screen pictures and test a game on several of your computers at once, over your own network. Nothing goes through the internet.

On the other computer:

- **Windows with Uniroof:** open Usage, Computers, and turn on "Let other computers use this one".
- **A Mac, or anything with Node.js:** run this in a terminal and leave it open:

  ```
  curl -fsSL https://raw.githubusercontent.com/SimonAchton/uniroof/master/src/computer.cjs -o uniroof-computer.cjs
  node uniroof-computer.cjs
  ```

  On a Mac, choose Allow if it asks about incoming connections. Screen pictures also need Screen Recording switched on for the terminal in System Settings.

It shows a code. On the computer you work from, open Usage, Computers, press Pair and type the code. Then ask a chat, for example: "Copy the build to my Mac and test it on both computers for two minutes."

On the computer that is used, you choose for each paired computer what it may do there:

| Level | Chats | Files | Commands | Screen |
| --- | --- | --- | --- | --- |
| Look only | read | read | no | see |
| Chats only | use, always asking there | read | no | no |
| Ask here first (the start) | use, always asking there | read and write | each one waits for a yes there | see |
| Full control | everything, bypass permissions included | read and write | yes | see and control |

Or set each part yourself under Custom.

From the computer you work on, a paired Windows computer gets two buttons under Usage, Computers:

- **Chats** opens that computer's chats in a window of their own. They keep running there, with its files and its sign-ins.
- **Screen** shows its screen, and with full control you use its mouse and keyboard.

Both need Uniroof on the other computer. The terminal version for a Mac does commands, files, screen pictures and game tests.

Good to know before you pair:

- With full control, the other computer can do anything the signed-in person can. Pair only computers you control. Copied files stay inside one shared folder; commands are not limited to it.
- A locked screen, Windows' own permission prompts and programs running as administrator cannot be controlled.
- Chats ask before they use another computer, unless you choose otherwise or the chat has full access.
- The computer being used shows who is using it, with a Stop button (in a terminal, press Ctrl+C). Stop ends everything other computers started here, commands, chat turns and terminals, and keeps all of them out until you press Allow again. Remove a computer at any time from either side.
- The connection is encrypted, and each computer recognises the other by its own key.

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
