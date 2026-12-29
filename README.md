# Uniroof

A desktop app for Windows, macOS and Linux that puts Claude, GPT and other coding agents in one window.

- All your chats in one list, whichever AI they use. Chats can message each other.
- Each message goes to the model that fits it best, or costs least: quick questions to small models, hard work to the strongest ones. See [docs/MODEL_ROUTING.md](docs/MODEL_ROUTING.md).
- Projects: a group view of several chats, with an optional project manager chat that hands out the work.
- You can bring in chats you already have in Claude Code and Codex, with their whole history and pictures, also what came before they were compacted.
- Ask a project's chat to import the other active chats of that project. A coordinator chat you already have can become the project manager.
- Chats can run the app for you: ask one to set up a project, sort or create chats, or change models, access, accounts and settings. It asks you before it deletes something or gives a chat more access. Signing in stays with you.
- Chats can link to each other, and a project manager shows which of its chats wait for you.
- Pictures show in the conversation: yours, the ones an AI makes or looks at, and screenshots from its tools. Films (mp4, webm) that lie in the folders of a chat play right in its message. Links open folders, pictures, films, sound, text and PDF on this computer, and show every other file in its folder.
- A warning before you change the model in the middle of a chat, because the new one has to read the conversation again.
- Select text in a chat or file to quote it, comment on it, or ask about it in a new chat or a branch.
- Pin chats and projects, sort chats into groups, and drag them where they belong.
- Five access modes: ask first, edit files, auto (a second AI check looks at risky steps), plan only, and bypass permissions. Set the mode for one chat or a whole project. Give a chat or a whole project access to more folders.
- Search inside every chat, including the ones in Claude Code and Codex, and branch a new chat from any reply.
- Review changes piece by piece: keep one, undo another.
- An overview for each project: goal, milestones with the day they were reached or are expected, to-dos, rules, latest decisions and which chats are working. It is kept in a few short files that you and every chat read and update, outside git unless you say otherwise.
- A map of the project, so that chats go straight to the right file. A small model can write the first version, and lines that point to files that no longer exist are marked.
- Blocks: files and folders no chat in a project may change or read, and commands none may run, in every access mode. A program that a chat starts can get around the first check. Such a change is found after the answer, and you can put the file back.
- Separate git copies, so chats do not write over each other. Setup and cleanup commands come only from the app's own settings, and removing work that exists nowhere else asks twice.
- Several accounts per AI. Switch the whole app to another one while chats are working: each finishes its answer and goes on with the new account. A chat or project can also have its own.
- Usage for both subscriptions, a context meter for each chat, and a count of running agents.
- What each project used: tokens by kind of work (coding, 3D modelling, communication and more), by chat and by model, with an estimate of what they would cost through the API. It is counted on your computer from the answers that come in anyway, so it uses no tokens.
- A browser pane, a terminal and a file view, in light and dark.
- Other coding agents as chats: Gemini, Antigravity, GitHub Copilot, Cursor, Qwen, Goose, OpenCode and any other agent that speaks the [Agent Client Protocol](https://agentclientprotocol.com). Turn them on under the model menu, "Coding agents…".

Claude and GPT run through their makers' own programs, signed in with your own accounts: Claude through the Claude Agent SDK, GPT through `codex app-server`. The app never reads or stores passwords or tokens.

## Download

Take the zip from [Releases](https://github.com/SimonAchton/uniroof/releases), unzip it anywhere and start `Uniroof.exe`. Windows warns about an unknown publisher the first time, because the app is not signed: choose More info, then Run anyway.

- GPT needs the OpenAI Codex app installed and signed in.
- Claude runs in Anthropic's own program, which is not in the zip. The app downloads it from Anthropic's npm page when you press Get Claude, and checks that it is the published file. You sign in inside that program, with your Claude subscription or an Anthropic API account.

**New versions:** from 0.3.0 on, Uniroof tells you at the bottom of the chat list when a new version is out. Press Update, then Restart. It waits until no chat is working, keeps your chats, and goes back to the old version by itself if the new one does not start. The old version and a copy of your data stay beside the new ones for three days. For this it asks GitHub for the latest release a few times a day and sends nothing about you; you can turn that off under Usage. On a Mac or Linux the notice opens the download page.

What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

Uniroof is not made or endorsed by Anthropic or OpenAI.

## Use your other computers

Chats can run commands, copy files, take screen pictures and test a game on several of your computers at once, over your own network. Nothing goes through the internet.

On the other computer:

- **With Uniroof:** open Usage, Computers, and turn on "Let other computers use this one".
- **Without Uniroof, on anything with Node.js:** run this in a terminal and leave it open:

  ```
  curl -fsSL https://raw.githubusercontent.com/SimonAchton/uniroof/master/src/computer.cjs -o uniroof-computer.cjs
  node uniroof-computer.cjs
  ```

  On a Mac, choose Allow if it asks about incoming connections. Screen pictures also need Screen Recording switched on for the terminal in System Settings.

It shows a code. On the computer you work from, open Usage, Computers, press Pair and type the code. Then ask a chat, for example: "Copy the build to my Mac and test it on both computers for two minutes."

One project can also run on several computers. Open the project's menu, Computers…, add the paired one and write what each is for, such as "3D models" here and "animation" there. The project manager starts chats on the computer that fits. The files a task needs are copied there, and changed files come back.

Chats that work together may send each other 60 messages before they wait for you. For a project that should go on longer, open its menu, Messages without you…, and set another number. It holds for that project only, and for its chats on all its computers together. While you are away, the same window can lift the limit for 4, 8, 12 or 24 hours, a time of your own, or until you turn it off. Chats cannot change either. Every message uses up your plan.

To have an agent on the other computer set it up and test it with you, give it [docs/SECOND_COMPUTER.md](docs/SECOND_COMPUTER.md).

On the computer that is used, you choose for each paired computer what it may do there:

| Level | Chats | Files | Commands | Screen |
| --- | --- | --- | --- | --- |
| Look only | read | read | no | see |
| Chats only | use, always asking there | read | no | no |
| Ask here first (the start) | use, always asking there | read and write | each one waits for a yes there | see |
| Full control | everything, bypass permissions included | read and write | yes | see and control |

Or set each part yourself under Custom.

From the computer you work on, a paired computer that runs Uniroof gets two buttons under Usage, Computers:

- **Chats** opens that computer's chats in a window of their own. They keep running there, with its files and its sign-ins.
- **Screen** shows its screen, and with full control you use its mouse and keyboard. While you control it, both share one clipboard: text and pictures copied on one can be pasted on the other. **Clipboard** in that window turns this off. What was copied there before is not sent, and neither is what a password manager marks as private. Copied files are not shared.

The terminal version has no Chats and no shared clipboard, and its Screen is slower: single pictures, one after another.

A Mac asks its owner before it shows its screen or lets another computer use the mouse and keys. Switch Uniroof on there under System Settings, Privacy & Security, in Screen & System Audio Recording and in Accessibility. After you build a new copy, macOS may ask again. On Linux, others can see the screen but not use it.

Good to know before you pair:

- With full control, the other computer can do anything the signed-in person can. Pair only computers you control. Copied files stay inside one shared folder; commands are not limited to it.
- A locked screen, Windows' own permission prompts and programs running as administrator cannot be controlled.
- A weak network is fine. A command starts once, keeps running there when the line breaks, and its result arrives when it ends; a copy goes on where it stopped, and is checked before it replaces an older file. While a command runs, one connection stays open and quiet. If Uniroof here crashes or the computer restarts, it picks up the running commands at its next start, and never starts one again by itself; when you close it, they are stopped, unless you switch on “Commands go on when Uniroof closes” in the Computers window. Results that are here already, or come later, are read after the next start. A test on several computers is always ended.
- Chats ask before they use another computer, unless you choose otherwise or the chat has full access.
- The computer being used shows who is using it, with a Stop button (in a terminal, press Ctrl+C). Stop ends everything other computers started here, commands, chat turns and terminals, and keeps all of them out until you press Allow again. Remove a computer at any time from either side.
- The connection is encrypted, and each computer recognises the other by its own key.

## After a crash

If the computer or Uniroof stops unexpectedly, the work goes on by itself once Uniroof runs again: the project manager is told which chats were cut off, and a chat without one is told itself. A file `project-brief/RESTART.md` in the project folder, if there is one, says how. After three times within an hour nobody is told and the window asks you. Closing Uniroof yourself wakes nobody. The switch is in Usage, After a crash. For this after a restart, Uniroof has to be started with Windows and the computer has to sign in by itself.

## Run it from the code

Needs Node.js. Claude comes with the npm packages. For the GPT side, install OpenAI's own program once and sign in:

- Windows and macOS: the ChatGPT/Codex desktop app. On a Mac without it, a `codex` on your PATH is used.
- Linux: `npm install -g @openai/codex`

On Linux, npm compiles the terminal part, which needs Python, `make` and a C++ compiler (`build-essential` on Debian and Ubuntu).

```
npm install
npm start
```

For another coding agent, install its own program and sign in to it once; the app finds it on your PATH. Gemini CLI now serves paid API keys and Code Assist only; with a Google account use Antigravity CLI (`agy`).

`node build.cjs` makes the program for the computer it runs on. Each system builds its own. That copy contains Anthropic's program and is for your own use. `node build.cjs out <new folder>` puts it in a folder of its own, to try it beside the one in use. On Windows, `node build.cjs share` makes the zip that may be passed on.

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

## Planned

See [docs/ROADMAP.md](docs/ROADMAP.md).

## Licence

[MIT](LICENSE). The icons in `ui/icons.js` come from [Lucide](https://lucide.dev) under [their own licence](ui/icons-LICENSE.txt). The Claude and Codex programs the app runs are not part of this repo and have their makers' terms.
