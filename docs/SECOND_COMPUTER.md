# Help from a second computer

For a coding agent (Claude Code, Codex or a chat in Uniroof) on another computer in the same network as the first one, where Uniroof is developed. Read this file to the end, then start.

**Goal:** everything Uniroof does between computers was only tested with two copies on one computer. Try it between two real ones, fix what breaks, and report.

## Rules

- This repo is public. Never commit names, e-mail addresses, network addresses, computer names, pairing codes, chat texts, screenshots of private things or anything from the app's data folder (`~/.uniroof`, older `~/.switchboard`).
- Signing in, typing pairing codes, turning on "Let other computers use this one", choosing the level and answering system questions (firewall, screen recording, accessibility) are for the person at the computer. Ask, and wait.
- Work only on the branch `second-computer`. Do not push to `master`. Ask the person before the first push.
- Do not install other programs without asking. Stop only programs you started.

## 1. Set up

Needs Git and Node.js 22 or newer. Do not copy `node_modules` from another computer.

```
git clone https://github.com/SimonAchton/uniroof.git
cd uniroof
git switch -c second-computer
npm install
npm start
```

If the folder is there already: `git fetch`, `git switch master`, `git pull`, then `git switch -C second-computer`, only if that branch has no work of its own.

Then ask the person to sign in to Claude, GPT or both: Usage, at the bottom left of the window. "Get Claude" is not needed when the app runs from the code.

Before you change anything, run the checks that need no window. Each one says at the end whether it passed:

```
node test/logic.cjs
node test/app.cjs
node test/team.cjs
node test/approve.cjs
node test/computers.cjs
node test/levels.cjs
```

On a computer that is very busy, time limits can run out. Repeat such a check alone before you call it a fault.

Then take over the window tests, which are slow on the first computer. They need both sign-ins, open real windows for a while, and some send short real messages to Claude and GPT, so ask the person first. On Windows, run them in Git Bash. A few at a time, with a results folder outside the repo:

```
bash test/all.sh ../uniroof-results look project files boardui
bash test/all.sh ../uniroof-results chat cards tools agents
bash test/all.sh ../uniroof-results team teamui remote lan
bash test/all.sh ../uniroof-results appui accounts switch peer
```

Without names it runs all of them at once, which is a lot for most computers. `UNIROOF_TEST_SLOW=3` in front gives every test three times as long. Each result is in `<name>.txt` in that folder. Use only the test names and the results in a report, not the contents of the folder.

## 2. Pair

1. On this computer the person opens Usage, Computers, and turns on "Let other computers use this one". A code appears.
2. On the first computer the person opens Usage, Computers, presses Pair and types the code.
3. If this computer is not found: both must be in the same network, and on Windows it should be set as private. The app listens on TCP port 47616 and is found over UDP port 47615. The person may have to allow it in the firewall. Pair can also take the address by hand.
4. Start with the level "Ask here first". Full control only if the person wants it, and only on computers they own.

## 3. Try this, in this order

Use a throwaway project folder with a few small files, not real work. Note for each point: works, does not work, or not tried, and how long it took if it felt slow.

| | Try | Expected |
|---|---|---|
| 1 | Pair, close Uniroof on one side, open it again | Connected again by itself, no new code |
| 2 | First computer: Usage, Computers, **Chats** | The chats of this computer in a window of their own; a message sent there is answered with this computer's sign-in |
| 3 | First computer: **Screen**, at each level | Picture is smooth; mouse and keys only with full control; right place with two screens or with display scaling |
| 3b | While controlling: copy text, formatted text and a picture on each computer and paste on the other. Turn **Clipboard** off and try again. At "Look only" there is no Clipboard button | Pastes both ways within about a second; nothing crosses when it is off |
| 4 | Stop on this computer, then Allow again | Everything ends at once and stays out until allowed |
| 5 | First computer: project menu, **Computers…**, add this one, write what each is for ("3D models" there, "animation" here) | Shows Connected |
| 6 | Ask the project manager for two pieces of work, one of each kind | Each goes to the computer that fits; the files it needs arrive here; the result appears in the project folder there |
| 7 | Change the same file on both computers during a task | Neither version is lost: the other one is saved beside it, with the computer's name, and the manager says so |
| 8 | A large file (over 1 GB) and a folder with many small files | Arrives whole, and the window stays usable |
| 9 | Unplug the network or put this computer to sleep during a task, then come back | The task goes on or is reported as stopped; nothing is done twice |
| 10 | Work here at the level "Ask here first" | The question is shown on both; only this computer can say yes |
| 11 | Here, ask a chat to set up a project and to change the appearance | Done. Deleting a chat or giving more access asks first |
| 12 | The same between two systems, if they differ (Windows and Mac) | File names, line ends and folders arrive as they were |

## 4. Fix and report

- Where to look: `src/computer.cjs` (the connection and what others may do here), `src/computers.cjs` (pairing), `src/remote-chats.cjs` (chats for another computer), `src/far.cjs` (its windows), `src/team.cjs` and `ui/team.js` (a project on several computers), `src/app-tools.cjs` (chats that run the app).
- Find the cause before you change something. Make the smallest fix, add a check to the test that fits, and run the checks of step 1 again.
- One commit for each fix, saying what went wrong and why the fix is right.
- Write the result of step 3 to `docs/SECOND_COMPUTER_RESULTS.md` on the branch: the table with works / does not work / not tried, the two systems (such as "Windows 11" and "macOS 26"), and open faults with the steps to repeat them. Nothing private in it.
- When the person agrees: `git push -u origin second-computer`. The first computer fetches the branch, checks it and merges it.
