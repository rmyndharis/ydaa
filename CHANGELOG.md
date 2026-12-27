# Changelog

All notable changes to ydaa are recorded here. The format follows [Keep a Changelog](https://keepachangelog.com/en/1.1.0/), and versions follow [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [0.8.0] - 2026-12-27

### Changed

- Permission prompts are answered immediately while counts save in background batches. `/ydaa stats` waits for pending counts to flush before reporting, and ending a session saves the off state before flushing counts.

### Fixed

- Startup stays off and clears any stale status line or saved switch if `/ydaa` cannot register or session state fails to load.
- A repeated `session.start` or a session ending during startup no longer overwrites the current switch state.
- `/ydaa on` and `/ydaa off` keep working when state saves fail or overlap, retrying on the next session start, prompt or status check.
- Ending a session turns ydaa off immediately without waiting on an earlier save and keeps session state off.
- Permission prompts that omit a mode now pause on the main thread instead of reusing the last reported mode, leaving the status line unchanged.
- Permission prompts with a missing or empty tool name, or a person-only MCP tool with an empty server segment, now pause instead of being answered.

## [0.7.0] - 2026-12-24

### Changed

- ydaa answers every permission prompt again, apart from the dialogs only a person may answer. The checks 0.6.0 added for `rm`, settings files, the `.claude` folder, sandbox exits and MCP tools are gone: they left ordinary work waiting for you.
- "Yes, and don't ask again" is saved where the prompt offers it again, as before 0.6.0.
- ydaa saves its count before it answers again, as before 0.6.0.
- ydaa stays on through `/reload-plugins`. The one reload that replaces 0.6.0 or earlier still turns it off.

## [0.6.0] - 2026-12-23

### Changed

- ydaa needs Claude Code 2.1.323 or later. Older releases still load it, but there it can answer some dangerous removals.
- "Yes, and don't ask again" holds until you close Claude Code and is no longer saved to your settings. Rules saved by earlier versions stay until you remove them with `/permissions`.
- ydaa leaves `rm`, `rmdir` and PowerShell's `Remove-Item` to you when Claude Code offers nothing beyond this one call, as for `rm -rf ~`.
- ydaa leaves calls to you that name a Claude Code settings file, the `.claude` folder or its hooks, or that ask to leave the sandbox.
- ydaa leaves MCP tools to you when Claude Code offers nothing beyond this one call, such as a tool its server marks as needing a person.
- ydaa leaves `McpEvents`, `SavePlugin`, `SendFile` and `SendMessage` to you.

### Fixed

- A slow count no longer delays the answer to a prompt.

## [0.5.0] - 2026-12-13

### Changed

- ydaa pauses when a permission prompt's mode is unrecognized or missing, so new or unreported modes fail closed.
- ydaa leaves `McpTaskShowQuestion` (background MCP task questions) to you.
- `/ydaa on` only accepts commands from your prompt, Remote Control or an SDK host, refusing calls from other plugins, channels, peer sessions or scheduled triggers.

### Fixed

- `/ydaa off` followed quickly by `/ydaa on` (or a session ending and restarting) no longer approves prompts that were already waiting.
- Switching to a paused mode while a permission prompt is waiting hands it back instead of approving it.
- `/ydaa stats` reports a read error cleanly when the store is unavailable.
- `/ydaa stats` formats exact hours without `0 min`.
- `/ydaa stats` treats corrupted stored counts as 0.
- Subagent `UserPromptSubmit` events no longer overwrite the main session's mode or status line.

## [0.4.1] - 2026-12-04

### Fixed

- ydaa answers an MCP tool that only shares a name with a dialog it leaves to you, such as `mcp__notes__AskUserQuestion`, as it did before 0.4.0.

## [0.4.0] - 2026-12-04

### Changed

- ydaa leaves the dialogs only a person may answer to you, such as finishing an MCP server's sign-in, so your own `PermissionRequest` hooks run for them and `/ydaa stats` does not count them.

## [0.3.0] - 2026-11-11

### Changed

- ydaa leaves prompts in `plan`, `dontAsk` and `bypassPermissions` modes to you. An answered plan mode prompt let a call write before the plan was approved.
- The status line names the mode ydaa is paused in, such as `ydaa: paused in plan mode`.

### Fixed

- `/ydaa stats` counts every prompt when several are answered at once.
- `/ydaa off` hands back prompts that were still waiting for an answer.
- A subagent running in its own permission mode no longer changes the session's status line.

## [0.2.0] - 2026-11-09

### Added

- The status line shows when ydaa is paused.

### Changed

- ydaa leaves prompts in auto mode to you.

### Fixed

- `/clear` and `/resume` turn ydaa off, so the next session does not inherit the switch.

## [0.1.0] - 2026-11-08

### Added

- `/ydaa on` answers permission prompts with "Yes, and don't ask again", or "Yes" when the prompt does not offer it. `/ydaa off` hands them back.
- `/ydaa stats` shows how many prompts ydaa has answered and the time that saved.

[Unreleased]: https://github.com/rmyndharis/ydaa/compare/v0.8.0...HEAD
[0.8.0]: https://github.com/rmyndharis/ydaa/compare/v0.7.0...v0.8.0
[0.7.0]: https://github.com/rmyndharis/ydaa/compare/v0.6.0...v0.7.0
[0.6.0]: https://github.com/rmyndharis/ydaa/compare/v0.5.0...v0.6.0
[0.5.0]: https://github.com/rmyndharis/ydaa/compare/v0.4.1...v0.5.0
[0.4.1]: https://github.com/rmyndharis/ydaa/compare/v0.4.0...v0.4.1
[0.4.0]: https://github.com/rmyndharis/ydaa/compare/v0.3.0...v0.4.0
[0.3.0]: https://github.com/rmyndharis/ydaa/compare/v0.2.0...v0.3.0
[0.2.0]: https://github.com/rmyndharis/ydaa/compare/v0.1.0...v0.2.0
[0.1.0]: https://github.com/rmyndharis/ydaa/releases/tag/v0.1.0
