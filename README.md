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

> **Read [Before you turn it on](#before-you-turn-it-on) first.** While ydaa is on, Claude runs what it asks to run without waiting for you. Your deny rules still stop it. The prompt no longer does.

## TL;DR

```text
/plugin install ydaa --marketplace rmyndharis/ydaa
/ydaa on
```

For the rest of the session, each permission prompt is answered "Yes, and don't ask again" when the prompt offers that option, and "Yes" when it does not. Questions Claude asks you, plan approval and the other dialogs only a person may answer still wait for you. `/ydaa off` hands the prompts back, and `/ydaa stats` shows what ydaa has saved you so far.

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
| **ydaa** | Picks "Yes, and don't ask again", else "Yes" | What the prompt offered to save |

ydaa sits between being asked every time and not being asked at all. It clicks the button you would have clicked, so the rules that build up are the ones Claude Code itself offered: plain permission rules in your settings that you can read and remove. Your deny rules keep working, it never changes your permission mode, and the dialogs that need a person keep waiting for one.

## Install

ydaa needs Claude Code 2.1.323 or later, and is tested with Claude Code 2.1.323. Run `claude update` first. The hooks-module API is in early access and can change between releases.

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

Then start a new session, or run `/reload-plugins` in an open one. A session that had ydaa on keeps it on through the reload, except the one reload that replaces 0.6.0 or earlier: type `/ydaa on` again there. Claude Code does not update plugins from a third-party marketplace by itself. To turn that on, open `/plugin`, go to the **Marketplaces** tab, select `ydaa`, and turn on auto-update.

## Usage

| Command | Effect |
| --- | --- |
| `/ydaa on` | Answer permission prompts for you, for the rest of this session |
| `/ydaa off` | Stop answering; prompts reach you again (rules already saved stay) |
| `/ydaa` | Show whether ydaa is on |
| `/ydaa stats` | Show how many prompts ydaa has answered, and the time that saved you |

While ydaa is on, the status line under the prompt reads `ydaa: auto-answering permission prompts`, or `ydaa: paused in auto mode (Shift+Tab for Manual)` in auto mode (and `ydaa: paused in plan mode` in plan mode). ydaa reads the mode from each prompt you send and each permission prompt in the main conversation, so the line reads `ydaa: on, except in auto or plan mode` until your first prompt and again after a reload, and catches up at your next prompt after you switch modes or approve a plan. What ydaa answers follows the mode each permission prompt reports, so a line that lags never changes an answer.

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
   - When the dialog offers "Yes, and don't ask again" (a rule for this command or tool, or access to a folder), ydaa picks it. The grant is saved exactly where that option would save it, often the project's `.claude/settings.local.json`, so the same call does not prompt again. It can cover less than the option reads: only that exact command for `python3`, `node` or `curl`, and not the next `touch` in a folder. Such a call prompts again, and ydaa answers it again.
   - When it offers no such option, ydaa answers a plain "Yes" for this one call.
   - An offer to change your permission mode, such as "switch to auto mode" or "allow all edits", is never taken.
3. **Always yours:** dialogs only a person may answer go to you whether ydaa is on or off, and your own hooks run for them: `AskUserQuestion` (a question Claude asks you), `ExitPlanMode` (approving a plan), `McpTaskShowQuestion` (a question from a background MCP task), Claude Code's offers to set up Claude in Chrome, save or publish a plugin, send work to a project or pick your role, finishing an MCP server's sign-in or saving a task's files, subscribing to an MCP server's events (`McpEvents`), and sending a message or a file to another session (`SendMessage`, `SendFile`).

Hooks from your organization's managed settings run before ydaa and can still refuse a call. `PermissionRequest` hooks in your own settings do not run for a prompt ydaa has answered. For one that sends a notification when Claude is waiting that is right, since nobody is waiting, but one that refuses calls is skipped as well. Put refusals in a `PreToolUse` hook or a deny rule: those come first and still win.

Claude Code can hold other prompts for a person whatever a hook answers, such as a call to a tool its MCP server marks as needing one, and ydaa does not tell those apart. It answers them like any other: the dialog can still wait for you, but your own `PermissionRequest` hooks do not run for it, and `/ydaa stats` counts it.

The whole plugin is under 260 lines in [`hooks/register.ts`](hooks/register.ts). It is kept short so you can read all of it before you turn it on.

## Before you turn it on

- **ydaa approves what Claude asks to do.** Shell commands, file edits, network requests and MCP tool calls that would have prompted you now run without you. If Claude reads something hostile (a web page, an issue, a file in a dependency) and is steered by it, no prompt is left to stop it. Use ydaa in projects you trust, ideally inside a container or a throwaway VM.
- **Deny rules are your hard stops.** A call a deny rule refuses never reaches ydaa. Put what must never run without you in `~/.claude/settings.json`:

  ```json
  {
    "permissions": {
      "deny": [
        "Bash(git push:*)",
        "Bash(curl:*)",
        "Read(./.env)",
        "Edit(.claude/**)",
        "Write(.claude/**)",
        "Edit(~/.claude/**)",
        "Write(~/.claude/**)"
      ]
    }
  }
  ```

  The `Edit` and `Write` rules keep those tools from changing settings and hooks under the current working directory and `~/.claude`, but they do not stop a `Bash` command from rewriting those files (or edits to a parent folder's `.claude`). Deny rules match a call as it is written, so `Bash(git push:*)` does not catch every way to push. Treat them as a seatbelt, not a sandbox.
- **It stays out of auto and plan modes.** Auto mode replaces most prompts with a classifier, and the prompts it still shows are meant for you, such as the one after the classifier blocks 3 times in a row or 20 times in a session; plan mode prompts when a call tries to write or run before a plan is approved. ydaa leaves both alone, and also leaves residual safety prompts in `bypassPermissions` mode to you; in Manual and `acceptEdits` modes, ydaa answers every permission prompt outside the dialogs only a person may answer (even calls that `bypassPermissions` would still ask about), so deny rules are what stop dangerous calls there. To have ydaa answer prompts, switch to Manual with `Shift+Tab`, or set `"defaultMode": "default"` under `permissions` in `~/.claude/settings.json` to start every session there.
- **The switch covers one session.** `/ydaa on` holds until you run `/ydaa off` or the session ends, as it does when you start over with `/clear`, switch with `/resume`, branch the conversation with `/branch`, or close it. Only you (or the host driving an SDK session) can turn ydaa on; calls from another plugin, a channel, a peer session or a scheduled trigger are refused. Whatever comes next (a new conversation in the same terminal, or another terminal) starts with ydaa off, and ydaa answers nothing there until you type `/ydaa on` in it. Compacting a long conversation does not end the session, and neither does `/reload-plugins`, so ydaa stays on through both. Claude Code holds the switch for the session only: it is not written to your settings or to the transcript, so `claude --continue` starts with ydaa off.
- **Rules ydaa saved are shared, and they stay.** They are ordinary permission rules, in the same settings files as the ones you save by hand, so they hold after `/ydaa off` and in every other session that reads those settings: a rule saved for `npm test` in one terminal means no prompt for `npm test` in another terminal on the same project. Because they are ordinary saved allow rules, they also bypass `auto` mode's classifier in later sessions until you remove them with `/permissions` or edit the settings file.
- **Ask rules and confirmation prompts from hooks are answered too.** A call that matches an `ask` rule in your settings, or that a plugin or settings hook asks you to confirm (for example a `PreToolUse` hook that returns `ask`), raises the same dialog, and ydaa answers it like any other. If a rule or hook exists to make you look at something, make it deny instead, or keep ydaa off.

## Uninstall

From a shell:

```sh
claude plugin uninstall ydaa
```

Permission rules ydaa saved are part of Claude Code's settings, not of the plugin, and stay until you remove them with `/permissions`. To pause ydaa without uninstalling it, `/ydaa off` is enough.

## Development

ydaa is one hooks module with no dependencies.

| Path | Purpose |
| --- | --- |
| `.claude-plugin/plugin.json` | Plugin manifest |
| `.claude-plugin/marketplace.json` | Makes this repository installable as a marketplace, from the latest release |
| `hooks/hooks.json` | Names the hooks module |
| `hooks/register.ts` | The plugin |
| `types/ydaa.d.ts` | Declares the one value Claude Code keeps for ydaa: whether it is on in this session |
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
