<h1 align="center">ydaa</h1>

<p align="center"><strong>Yes, and don't ask again.</strong></p>

<p align="center">A Claude Code plugin that answers permission prompts for you, the way you would have answered them yourself.</p>

<p align="center">
  <a href="https://github.com/rmyndharis/ydaa/actions/workflows/ci.yml"><img src="https://github.com/rmyndharis/ydaa/actions/workflows/ci.yml/badge.svg?branch=main" alt="CI"></a>
  <a href="CHANGELOG.md"><img src="https://img.shields.io/badge/dynamic/json?url=https%3A%2F%2Fraw.githubusercontent.com%2Frmyndharis%2Fydaa%2Fmain%2F.claude-plugin%2Fplugin.json&query=%24.version&prefix=v&label=version&color=blue" alt="Version"></a>
  <img src="https://img.shields.io/badge/Claude_Code-plugin-D97757?logo=claude&logoColor=white" alt="Claude Code plugin">
  <img src="https://img.shields.io/badge/dependencies-0-brightgreen" alt="Zero dependencies">
  <img src="https://img.shields.io/badge/license-MIT-111111" alt="MIT">
  <img src="https://img.shields.io/github/stars/rmyndharis/ydaa?style=social" alt="GitHub Stars">
  <a href="https://github.com/sponsors/rmyndharis"><img src="https://img.shields.io/badge/GitHub_Sponsors-support-EA4AAA?logo=githubsponsors&logoColor=white" alt="GitHub Sponsors"></a>
</p>

> **Read [Before you turn it on](#before-you-turn-it-on) first.** While ydaa is on, Claude runs almost everything it asks to run without waiting for you. Your deny rules still stop it. The prompt no longer does.

## TL;DR

```text
/plugin install ydaa --marketplace rmyndharis/ydaa
/ydaa on
```

For the rest of the session, each permission prompt is answered "Yes, and don't ask again" when the prompt offers that option, and "Yes" when it does not. Questions Claude asks you, plan approval, dangerous removals such as `rm -rf ~` and calls that touch your Claude Code settings or hooks still wait for you. `/ydaa off` hands the prompts back, and `/ydaa stats` shows what ydaa has saved you so far.

ydaa answers in Manual and `acceptEdits` modes, and leaves prompts in `auto` and `plan` modes to you. Claude Code 2.1.283 and later start terminal and VS Code sessions in auto mode, so press `Shift+Tab` once to switch to Manual (the status bar reads `manual mode on`).

## The problem

In Manual mode, Claude Code asks before it edits a file, runs a shell command, or fetches a URL. On a long task those prompts are where the work stops: you come back after lunch to find Claude waiting on a dialog you would have approved in a second. By [Anthropic's own count](https://www.anthropic.com/engineering/claude-code-auto-mode), people approve 93% of these prompts. Most of the time you pick the same answer anyway: "Yes, and don't ask again".

The built-in ways around the prompt each give something up:

| Option | At a prompt | Saved for next time |
| --- | --- | --- |
| Manual mode (`default`) | Asks you, and waits | What you choose to save |
| `acceptEdits` mode | Accepts file edits and common file commands such as `mkdir` and `mv`; everything else still asks | Nothing |
| `auto` mode | A model classifier approves or denies | Nothing |
| `bypassPermissions` (`--dangerously-skip-permissions`) | Skips almost every prompt and safety check; deny rules still apply | Nothing |
| **ydaa** | Picks "Yes, and don't ask again", else "Yes" | What the prompt offered, until you close Claude Code |

ydaa sits between being asked every time and not being asked at all. It clicks the button you would have clicked, so what builds up is only what Claude Code itself offered: plain permission rules that `/permissions` lists, gone when you close Claude Code. Your deny rules keep working, it never changes your permission mode, and the prompts that need a person keep waiting for one.

## Install

ydaa needs Claude Code 2.1.323 or later, and is tested with Claude Code 2.1.323. Older releases do not check this: ydaa still loads there, but it can answer a dangerous removal that later releases leave to you. Run `claude update` first. The hooks-module API is in early access and can change between releases.

In a Claude Code session:

```text
/plugin install ydaa --marketplace rmyndharis/ydaa
```

Answer `y` to add the marketplace, then choose a scope (user scope is listed first; press Enter). Claude Code confirms with `Installed ydaa. Plugin is now active.`

From a shell:

```sh
claude plugin install ydaa --marketplace rmyndharis/ydaa
```

In the desktop app, click **+** next to the prompt box, then **Plugins**, **Add marketplace** with `rmyndharis/ydaa`, then **Add plugin**.

ydaa installs switched off. Nothing changes until you run `/ydaa on`.

## Update

```sh
claude plugin update ydaa
```

Then start a new session, or run `/reload-plugins` in an open one. Claude Code does not update plugins from a third-party marketplace by itself. To turn that on, open `/plugin`, go to the **Marketplaces** tab, select `ydaa`, and turn on auto-update.

## Usage

| Command | Effect |
| --- | --- |
| `/ydaa on` | Answer permission prompts for you, for the rest of this session |
| `/ydaa off` | Stop answering; prompts reach you again (what it allowed holds until you close Claude Code) |
| `/ydaa` | Show whether ydaa is on |
| `/ydaa stats` | Show how many prompts ydaa has answered, and the time that saved you |

While ydaa is on, the status line under the prompt reads `ydaa: auto-answering permission prompts`, or `ydaa: paused in auto mode (Shift+Tab for Manual)` in auto mode (and `ydaa: paused in plan mode` in plan mode). ydaa reads the mode from each prompt you send and each permission prompt in the main conversation, so the line reads `ydaa: on, except in auto or plan mode` until your first prompt, and catches up at your next prompt after you switch modes or approve a plan. What ydaa answers follows the mode each permission prompt reports, so a line that lags never changes an answer.

`/ydaa off` takes effect at once, even while Claude is in the middle of a turn: the status line clears right away, and the confirmation text follows when the turn ends.

### What ydaa saved you

```text
> /ydaa stats
ydaa has answered 1284 permission prompts for you.
That's about 43 min of reading and answering you didn't have to do (2 s a prompt), and 1284 stops Claude didn't have to make.
```

The count is kept across sessions. Time is estimated at 2 seconds a prompt, about what it takes to read one and pick an answer. That is the floor, not the full saving: a prompt that arrives while you are away holds Claude until you come back, and those waits are not counted.

## How it works

ydaa hooks the moment Claude Code is about to show a permission dialog (the `PermissionRequest` event). Your allow and deny rules have already been applied by then, so ydaa only ever sees calls that were going to ask you.

1. **Off, or in auto or plan mode:** the dialog shows as usual. ydaa only answers in Manual and `acceptEdits` modes, and stays out of `dontAsk`, `bypassPermissions` and any other mode.
2. **On:** ydaa answers in place of the dialog, and counts the answer for `/ydaa stats`.
   - When the dialog offers "Yes, and don't ask again" (a rule for this command or tool, or access to a folder), ydaa picks it. The grant holds until you close Claude Code, and nothing is written to your settings. It can cover less than the option reads: only that exact command for `python3`, `node` or `curl`, and not the next `touch` in a folder. Such a call prompts again, and ydaa answers it again.
   - When it offers no such option, ydaa answers a plain "Yes" for this one call.
   - An offer to change your permission mode, such as "switch to auto mode" or "allow all edits", is never taken.
3. **Always yours:** these prompts go to you whether ydaa is on or off. Your own hooks run for them, and `/ydaa stats` does not count them.
   - **Dialogs only a person may answer:** `AskUserQuestion` (a question Claude asks you), `ExitPlanMode` (approving a plan), `McpTaskShowQuestion` (a question from a background MCP task), Claude Code's offers to set up Claude in Chrome, save or publish a plugin, send work to a project or pick your role, finishing an MCP server's sign-in or saving a task's files, subscribing to an MCP server's events (`McpEvents`), and sending a message or a file to another session (`SendMessage`, `SendFile`).
   - **MCP tools Claude Code wants a person for:** the server marks the tool as needing one, your organization or an `ask` rule holds it, or Claude Code does not trust the server's name.
   - **Removals Claude Code will not clear:** an `rm` or `rmdir` (in PowerShell, a `Remove-Item` or an alias of it) that is dangerous, such as `rm -rf ~`, or that it cannot judge ahead of time, such as `rm -rf "$DIR"` or an `rm` in a loop. ydaa answers an ordinary `rm -rf dist`. The sign for these and for the MCP tools above is a prompt that offers nothing beyond this one call.
   - **What could switch off your guards:** a call that names a settings file (`settings.json`, `settings.local.json` or managed settings, so VS Code's `settings.json` too), the `.claude` folder itself, or a `hooks` folder in it or in an installed plugin, and a command that asks to run outside the sandbox.

Hooks from your organization's managed settings run before ydaa and can still refuse a call. `PermissionRequest` hooks in your own settings do not run for a prompt ydaa has answered. For one that sends a notification when Claude is waiting that is right, since nobody is waiting, but one that refuses calls is skipped as well. Put refusals in a `PreToolUse` hook or a deny rule: those come first and still win.

In some sessions (Projects, Cowork, or one hosted on another machine) Claude Code holds further prompts for a person, and a plugin is not told which. ydaa answers them like any other: the dialog can still wait for you, but your own `PermissionRequest` hooks do not run for it, and `/ydaa stats` counts it.

The whole plugin is under 150 lines in [`hooks/register.ts`](hooks/register.ts). It is kept short so you can read all of it before you turn it on.

## Before you turn it on

- **ydaa approves what Claude asks to do.** Shell commands, file edits, network requests and MCP tool calls that would have prompted you now run without you, apart from the few listed above as always yours. If Claude reads something hostile (a web page, an issue, a file in a dependency) and is steered by it, no prompt is left to stop it. Use ydaa in projects you trust, ideally inside a container or a throwaway VM.
- **Deny rules are your hard stops.** A call a deny rule refuses never reaches ydaa. Put what must never run without you in `~/.claude/settings.json`:

  ```json
  {
    "permissions": {
      "deny": ["Bash(git push:*)", "Bash(curl:*)", "Read(./.env)"]
    }
  }
  ```

  Deny rules match a call as it is written, so `Bash(git push:*)` does not catch every way to push. Treat them as a seatbelt, not a sandbox.
- **Turn on the sandbox too.** Deny rules and the prompts ydaa leaves to you both go by what a call says, and a script Claude writes and runs can remove files or rewrite your settings without saying so. Claude Code's [sandbox](https://code.claude.com/docs/en/sandboxing) (macOS, Linux and WSL2) has the operating system stop most of that: a sandboxed command cannot write outside the folders Claude works in, or to your settings and `.claude/hooks`. Add this to `~/.claude/settings.json`:

  ```json
  {
    "sandbox": {
      "enabled": true,
      "allowUnsandboxedCommands": false
    }
  }
  ```

  Keep the last setting: without it, a command ydaa has allowed before can leave the sandbox with no prompt. When a sandboxed command wants to reach a new host, that prompt comes to you, not to ydaa. The sandbox covers shell commands only, which is why a container or VM is still the stronger choice.
- **It stays out of auto and plan modes.** Auto mode replaces most prompts with a classifier, and the prompts it still shows are meant for you, such as the one after the classifier blocks 3 times in a row or 20 times in a session; plan mode prompts when a call tries to write or run before a plan is approved. ydaa leaves both alone (along with residual safety prompts in `bypassPermissions` mode). To have ydaa answer prompts, switch to Manual with `Shift+Tab`, or set `"defaultMode": "default"` under `permissions` in `~/.claude/settings.json` to start every session there.
- **The switch covers one session.** `/ydaa on` holds until you run `/ydaa off` or the session ends, as it does when you start over with `/clear`, switch with `/resume`, branch the conversation with `/branch`, or close it. Only you (or the host driving an SDK session) can turn ydaa on; calls from another plugin, a channel, a peer session or a scheduled trigger are refused. Whatever comes next (a new conversation in the same terminal, another terminal, or a reload of the plugin after an update) starts with ydaa off, and ydaa answers nothing there until you type `/ydaa on` in it. Compacting a long conversation does not end the session, so ydaa stays on through it.
- **What it allowed holds until you close Claude Code.** The rules and folders ydaa picked stay in force after `/ydaa off` and `/clear`, and in auto mode, where a command they cover skips the classifier. Review or remove them with `/permissions`, or close Claude Code: `claude --continue` picks the conversation up without them. ydaa 0.5.0 and earlier saved them to your settings, often the project's `.claude/settings.local.json`, where they stay until you remove them with `/permissions`.
- **Ask rules and confirmation prompts from hooks are answered too.** A shell command, file edit or fetch raises the same dialog when it matches an `ask` rule in your settings, when a plugin or settings hook asks you to confirm it (for example a `PreToolUse` hook that returns `ask`), when `blockReadsOutsideWorkingDirectories` holds it, or when Claude Code could not finish its own safety check. A plugin is not told why Claude Code asks, so ydaa answers it like any other. If a rule or hook exists to make you look at something, make it deny instead, or keep ydaa off.

## Uninstall

From a shell:

```sh
claude plugin uninstall ydaa
```

Permission rules that ydaa 0.5.0 and earlier saved are part of Claude Code's settings, not of the plugin, and stay until you remove them with `/permissions`. To pause ydaa without uninstalling it, `/ydaa off` is enough.

## Development

ydaa is one hooks module with no dependencies.

| Path | Purpose |
| --- | --- |
| `.claude-plugin/plugin.json` | Plugin manifest |
| `.claude-plugin/marketplace.json` | Makes this repository installable as a marketplace, from the latest release |
| `hooks/hooks.json` | Names the hooks module |
| `hooks/register.ts` | The plugin |
| `tests/ydaa.test.ts` | Tests, run by `claude plugin test` |

Load your working copy into a session, for that session only:

```sh
claude --plugin-dir .
```

Check the manifest and hooks, then run the tests:

```sh
claude plugin validate --strict .
claude plugin test .
```

## Contributing

Issues and pull requests are welcome. [CONTRIBUTING.md](CONTRIBUTING.md) covers how to report a problem, the commit and pull request conventions, and how a release is cut. What changed in each version is in [CHANGELOG.md](CHANGELOG.md).

Report a security problem privately, as [SECURITY.md](SECURITY.md) describes.

## Support

If ydaa saves you a few clicks a day, you can support its development through GitHub Sponsors.

<a href="https://github.com/sponsors/rmyndharis"><img src="https://img.shields.io/badge/Sponsor_on_GitHub-EA4AAA?style=for-the-badge&logo=githubsponsors&logoColor=white" alt="Sponsor on GitHub"></a>

## License

Released under the [MIT License](LICENSE).

Claude Code is a product of Anthropic. ydaa is an independent project and is not affiliated with or endorsed by Anthropic.

---

<p align="center">
  Made with ❤️ by <a href="https://github.com/rmyndharis">Yudhi Armyndharis</a> &amp; ydaa contributors
</p>
