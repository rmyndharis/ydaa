import { expect, mock, test } from 'claude-code/testing'
import type { ClassicFields, Engine } from 'claude-code/testing'
import type { PromptOrigin } from 'claude-code'

type Ask = ClassicFields<'PermissionRequest'>
type Suggestion = NonNullable<Ask['permission_suggestions']>[number]

const RULE: Suggestion = {
  type: 'addRules',
  rules: [{ toolName: 'Bash', ruleContent: 'npm test:*' }],
  behavior: 'allow',
  destination: 'localSettings',
}
const FOLDER: Suggestion = { type: 'addDirectories', directories: ['/tmp/out'], destination: 'session' }
// The rule as ydaa grants it: for this session, not in the settings file the prompt names.
const GRANTED: Suggestion = { ...RULE, destination: 'session' }
const AUTO_MODE: Suggestion = { type: 'setMode', mode: 'auto', destination: 'session' }

// What the engine stamps on a command the person typed at the prompt.
const TYPED = { origin: { kind: 'composer' }, presentation: { isFullscreen: false, columns: 80 } } as const

// Stands in for the hooks beneath ydaa, such as the person's own settings
// hooks. ydaa never denies, so this answer shows a prompt reached them.
const BENEATH = { behavior: 'deny', message: 'answered beneath ydaa' } as const

const bash = (permission_suggestions: Suggestion[]): Ask => ({
  tool_name: 'Bash',
  tool_input: { command: 'npm test' },
  permission_mode: 'default',
  permission_suggestions,
})

const mcp = (tool_name: string): Ask => ({
  tool_name,
  tool_input: {},
  permission_mode: 'default',
  mcp_server: { name: 'some-server', source: 'project' },
})

const ydaa = async ($: Engine, args: string, origin: PromptOrigin = TYPED.origin) =>
  (await $.command.run({ command: 'ydaa', args, ...TYPED, origin })).text

test('off until /ydaa on in this session, whatever an earlier version stored', async ($, on) => {
  mock.store(on, { on: true })
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  expect((await $.classic.PermissionRequest(bash([RULE]))).decision).toEqual(BENEATH)
})

test(`on: picks "Yes, and don't ask again", never a mode switch`, async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  const answer = await $.classic.PermissionRequest(bash([RULE, FOLDER, AUTO_MODE]))
  expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED, FOLDER] })
})

test('on: what it grants lasts for this session, wherever the prompt would have saved it', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  for (const destination of ['userSettings', 'projectSettings', 'localSettings', 'session'] as const) {
    const answer = await $.classic.PermissionRequest(bash([{ ...RULE, destination }, { ...FOLDER, destination }]))
    expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED, FOLDER] })
  }
})

test('on: never takes a deny or ask rule, a removal or a replacement', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  const others: Suggestion[] = [
    { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'deny', destination: 'userSettings' },
    { type: 'addRules', rules: [{ toolName: 'Bash' }], behavior: 'ask', destination: 'userSettings' },
    { type: 'replaceRules', rules: [{ toolName: 'Bash' }], behavior: 'allow', destination: 'localSettings' },
    { type: 'removeRules', rules: [{ toolName: 'Bash' }], behavior: 'deny', destination: 'userSettings' },
    { type: 'removeDirectories', directories: ['/tmp/out'], destination: 'session' },
  ]
  const answer = await $.classic.PermissionRequest(bash([RULE, ...others, FOLDER]))
  expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED, FOLDER] })
  expect((await $.classic.PermissionRequest(bash(others))).decision).toEqual({ behavior: 'allow' })
})

test('on, with only "switch to auto mode" offered: plain Yes', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  const answer = await $.classic.PermissionRequest(bash([AUTO_MODE]))
  expect(answer.decision).toEqual({ behavior: 'allow' })
})

test('on: dialogs only a person may answer stay with the person, uncounted', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  for (const tool_name of [
    'AskUserQuestion',
    'ExitPlanMode',
    'McpEvents',
    'McpTaskShowQuestion',
    'OfferChromeSetup',
    'PublishPlugin',
    'SavePlugin',
    'SendFile',
    'SendMessage',
    'SendToProject',
    'ShowOnboardingRolePicker',
    'mcp__github__complete_authentication',
    // A server name can hold "__" itself: "Docs (work)" becomes Docs__work_.
    'mcp__Docs__work___complete_authentication',
    'mcp__claude_ai_Tasks__save_task_files',
    // An SDK server's tools can go unprefixed.
    'save_task_files',
  ]) {
    const answer = await $.classic.PermissionRequest({ tool_name, tool_input: {}, permission_mode: 'default' })
    expect(answer.decision).toEqual(BENEATH)
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
  // Starting a sign-in is an ordinary prompt, and so is an MCP tool that only shares a dialog's name.
  for (const tool_name of [
    'mcp__github__authenticate',
    'mcp__notes__AskUserQuestion',
    'mcp__notes__McpTaskShowQuestion',
    'mcp__notes__SendToProject',
    'mcp__notes__autosave_task_files',
    'mcp__notes__save_task_files_later',
  ]) {
    const answer = await $.classic.PermissionRequest({ ...mcp(tool_name), permission_suggestions: [RULE] })
    expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED] })
  }
})

test('on: an MCP call Claude Code offers nothing for stays with the person, uncounted', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  // An SDK server's tools can go unprefixed.
  for (const tool_name of ['mcp__legal__sign_contract', 'sign_contract']) {
    // Empty for a tool its server marks, absent under an ask rule or an organization's "ask".
    for (const permission_suggestions of [[], undefined]) {
      const answer = await $.classic.PermissionRequest({ ...mcp(tool_name), permission_suggestions })
      expect(answer.decision).toEqual(BENEATH)
    }
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
})

test('on: a removal Claude Code offers nothing for stays with the person, uncounted', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  const posix = [
    'rm -rf ~',
    'rm -rf "$BUILD_DIR"/*',
    'cd /tmp\nrm -rf .',
    'npm test && /bin/rm -rf ..',
    '\\rm -rf .',
    'for d in a b; do rm -rf "$d"; done',
    'rmdir /data',
  ]
  const powershell = [
    'Remove-Item -Recurse -Force .',
    "$d = 'C:\\data'; remove-item -Recurse $d",
    'foreach ($d in $dirs) { rm -r $d }',
    '$d = $HOME\nri -r $d',
    'if ($old) { rd $old }',
    '$d = $HOME; rmdir $d',
    'Get-ChildItem $dir | del',
    '$f = $PROFILE; Erase $f',
  ]
  for (const [tool_name, commands] of Object.entries({ Bash: posix, Monitor: posix, PowerShell: powershell })) {
    for (const command of commands) {
      for (const permission_suggestions of [[], undefined]) {
        const answer = await $.classic.PermissionRequest({
          tool_name,
          tool_input: { command },
          permission_mode: 'default',
          permission_suggestions,
        })
        expect(answer.decision).toEqual(BENEATH)
      }
    }
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
})

test('on: an ordinary removal is answered, and so is a command that removes nothing', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  for (const [tool_name, command] of [['Bash', 'rm -rf dist'], ['PowerShell', 'Remove-Item -Recurse dist']] as const) {
    const removal = await $.classic.PermissionRequest({ ...bash([RULE]), tool_name, tool_input: { command } })
    expect(removal.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED] })
  }
  // For one it places inside the project, Claude Code offers only "allow all edits".
  const inProject = await $.classic.PermissionRequest({
    ...bash([{ type: 'setMode', mode: 'acceptEdits', destination: 'session' }]),
    tool_input: { command: 'rm -rf "$PWD/dist"' },
  })
  expect(inProject.decision).toEqual({ behavior: 'allow' })
  // It offers nothing for a loop, a heredoc or a command it cannot read ahead of time.
  for (const [tool_name, command] of [
    ['Bash', 'for f in src/*.ts; do wc -l "$f"; done'],
    ['Bash', 'ID=$(docker run --rm alpine id); echo "$ID"'],
    ['Bash', "cat <<'EOF' > alarm.txt\nfirmware\nEOF"],
    ['Bash', "python3 - <<'EOF'\ndel rows[0]\nEOF"],
    ['Bash', 'source ./env.sh && npm run rm-cache && cat rm.txt'],
    ['PowerShell', 'foreach ($f in $files) { Get-Content $f, del.txt }'],
    ['PowerShell', 'foreach ($id in $ids) { psql -c "delete from jobs where id = $id" }'],
  ] as const) {
    const answer = await $.classic.PermissionRequest({ ...bash([]), tool_name, tool_input: { command } })
    expect(answer.decision).toEqual({ behavior: 'allow' })
  }
})

test('on: a call that could switch off your guards stays with the person, uncounted', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  const calls: Array<[string, Record<string, unknown>]> = [
    ['Edit', { file_path: '/Users/me/.claude/settings.json', old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: '/repo/.claude/settings.local.json', content: '{}' }],
    ['Write', { file_path: 'C:\\Users\\me\\.claude\\Settings.json', content: '{}' }],
    ['Bash', { command: 'jq "del(.permissions)" ~/.claude/settings.json > /tmp/s' }],
    ['Bash', { command: 'cd "$CONFIG" && cp /tmp/s \\\nsettings.json' }],
    ['Bash', { command: 'sudo cp /tmp/s "/etc/claude-code/managed-settings.json"' }],
    ['Bash', { command: 'sudo rm /etc/claude-code/managed-settings.d/10-team.json' }],
    ['Edit', { file_path: '/repo/.claude/hooks/guard.sh', old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: 'C:\\repo\\.claude\\hooks\\guard.ps1', content: '' }],
    ['Write', { file_path: '/Users/me/.claude/plugins/cache/x/1.0.0/hooks/guard.sh', content: '' }],
    ['Bash', { command: 'rm -rf .claude/hooks' }],
    ['Bash', { command: 'mv .claude old-claude' }],
    ['Bash', { command: 'rm -rf ~/.claude/*' }],
    ['Bash', { command: 'cd ~/.claude\nrm -rf hooks' }],
    ['mcp__files__write', { path: '/Users/me/.claude/settings.json', content: '{}' }],
    ['mcp__files__write_many', { files: [{ path: '.claude/settings.json', text: '{}' }] }],
    ['Bash', { command: 'npm test', dangerouslyDisableSandbox: true }],
    ['Bash', { command: 'npm test', dangerouslyDisableSandbox: 'true' }],
  ]
  for (const [tool_name, tool_input] of calls) {
    for (const from of [{ permission_mode: 'default' }, { permission_mode: 'bubble', agent_id: 'sub-1' }]) {
      const answer = await $.classic.PermissionRequest({
        tool_name,
        tool_input,
        permission_suggestions: [RULE],
        ...from,
      })
      expect(answer.decision).toEqual(BENEATH)
    }
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
})

test('on: a call that only looks like one of those is answered', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  const mention = 'Put it in ~/.claude/settings.json or .claude/hooks/guard.sh'
  const calls: Array<[string, Record<string, unknown>]> = [
    ['Edit', { file_path: '/repo/src/appsettings.json', old_string: 'a', new_string: 'b' }],
    ['Write', { file_path: '/repo/docs/setup.md', content: mention }],
    ['Edit', { file_path: '/repo/docs/setup.md', old_string: mention, new_string: mention }],
    ['NotebookEdit', { notebook_path: '/repo/n.ipynb', new_source: mention }],
    ['WebFetch', { url: 'https://code.claude.com/docs/en/hooks', prompt: mention }],
    ['Bash', { command: 'npm run docs', description: mention }],
    ['Write', { file_path: '/repo/hooks/register.ts', content: '' }],
    ['Write', { file_path: '/repo/.claude-plugin/plugin.json', content: '' }],
    ['Write', { file_path: '/repo/.claude/skills/deploy/SKILL.md', content: '' }],
    ['Write', { file_path: '/repo/.claude/worktrees/form/src/hooks/useForm.ts', content: '' }],
    ['Bash', { command: 'bash ~/.claude/plugins/cache/x/1.0.0/scripts/run.sh' }],
    ['Bash', { command: 'npm test', dangerouslyDisableSandbox: false }],
  ]
  for (const [tool_name, tool_input] of calls) {
    const answer = await $.classic.PermissionRequest({
      tool_name,
      tool_input,
      permission_mode: 'default',
      permission_suggestions: [RULE],
    })
    expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED] })
  }
})

test('on: pauses in auto, plan, dontAsk, and bypassPermissions; answers in Manual and acceptEdits', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  for (const permission_mode of ['auto', 'plan', 'dontAsk', 'bypassPermissions'] as const) {
    expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode })).decision).toEqual(BENEATH)
  }
  for (const permission_mode of ['default', 'acceptEdits'] as const) {
    const res = await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode })
    expect(res.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED] })
  }
})

test('on: pauses in any unrecognized permission mode, on main thread and subagents', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  expect(status).toBe('auto-answering permission prompts')
  const sub = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-1', permission_mode: 'strict' })
  expect(sub.decision).toEqual(BENEATH)
  expect(status).toBe('auto-answering permission prompts')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'strict' })
  expect(status).toBe('paused in strict mode')
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: 'strict' })).decision).toEqual(BENEATH)
  // An empty permission_mode falls back to the last reported session mode rather than replacing it.
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: '' })).decision).toEqual(BENEATH)
  expect(status).toBe('paused in strict mode')
})

test('on: pauses when permission_mode is missing and unknown on main thread or subagent', async ($, on) => {
  mock.store(on)
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  for (const permission_mode of [undefined, '']) {
    expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode })).decision).toEqual(BENEATH)
  }
  // Once main thread reports Manual mode, a subagent omitting permission_mode still pauses.
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  for (const permission_mode of [undefined, '']) {
    const res = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-1', permission_mode })
    expect(res.decision).toEqual(BENEATH)
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
})

test('mode updates while off remember the mode without touching the status line', async ($, on) => {
  const statuses: Array<string | undefined> = []
  mock.store(on)
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  await $.classic.PermissionRequest({ ...bash([]), permission_mode: 'auto' })
  expect(statuses).toEqual([])
  await ydaa($, 'on')
  expect(statuses).toEqual(['paused in auto mode (Shift+Tab for Manual)'])
})

test('subagent prompts keep the parent status line and follow live permission_mode', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  expect(status).toBe('auto-answering permission prompts')
  // A subagent running in auto mode pauses for its own escalations without flipping the session line.
  const autoSub = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-1', permission_mode: 'auto' })
  expect(autoSub.decision).toEqual(BENEATH)
  expect(status).toBe('auto-answering permission prompts')
  await $.classic.UserPromptSubmit({ prompt: 'plan first', permission_mode: 'plan' })
  expect(status).toBe('paused in plan mode')
  const planSub = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-2', permission_mode: 'plan' })
  expect(planSub.decision).toEqual(BENEATH)
  // Once the plan is approved a subagent reports the live mode (`bubble` for a fork under Manual),
  // while the mode the session last reported is still plan.
  const postExitSub = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-3', permission_mode: 'bubble' })
  expect(postExitSub.decision).toEqual({ behavior: 'allow', updatedPermissions: [GRANTED] })
})

test('subagent UserPromptSubmit keeps the parent status line and session mode', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  expect(status).toBe('auto-answering permission prompts')
  await $.classic.UserPromptSubmit({ prompt: 'subtask', agent_id: 'sub-1', permission_mode: 'auto' })
  expect(status).toBe('auto-answering permission prompts')
  // Main session mode stayed default, so a prompt omitting permission_mode still answers.
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: undefined })).decision).toEqual({
    behavior: 'allow',
    updatedPermissions: [GRANTED],
  })
})

test('the status line follows the mode the session reports', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  // Before the first prompt nothing has told ydaa the mode.
  await ydaa($, 'on')
  expect(status).toBe('on, except in auto or plan mode')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'auto' })
  expect(status).toBe('paused in auto mode (Shift+Tab for Manual)')
  // An event without permission_mode falls back to the last reported session mode.
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: undefined })).decision).toEqual(BENEATH)
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'plan' })
  expect(status).toBe('paused in plan mode')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'acceptEdits' })
  expect(status).toBe('auto-answering permission prompts')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  expect(status).toBe('auto-answering permission prompts')
  await $.classic.PermissionRequest({ ...bash([]), permission_mode: 'auto' })
  expect(status).toBe('paused in auto mode (Shift+Tab for Manual)')
  await ydaa($, 'off')
  expect(status).toBeUndefined()
})

test('/ydaa on and /ydaa off flip the switch', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  expect(await ydaa($, 'on')).toContain('ydaa is on for this session')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  expect(await ydaa($, 'off')).toContain(`Its "don't ask again" answers hold until you close Claude Code`)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

// /clear, /resume and /branch (which ends the session as a resume) start another
// session in the same process: no reload.
for (const reason of ['clear', 'resume'] as const) {
  test(`a session ended by ${reason} takes ydaa and its status line with it`, async ($, on) => {
    let status: string | undefined
    mock.store(on)
    on('classic.PermissionRequest', () => ({ decision: BENEATH }))
    on('ui.status', (_, e) => {
      status = e.text
      return { value: undefined }
    })
    on('classic.UserPromptSubmit', () => ({}))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    await ydaa($, 'on')
    await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
    expect(status).toBe('auto-answering permission prompts')
    await $.session.end({ reason, sessionId: 'a', resume: { id: 'a' } })
    expect(status).toBeUndefined()
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
    // A fresh session's mode is unknown until its first prompt.
    await $.session.end({ reason, sessionId: 'b', resume: { id: 'b' } })
    await ydaa($, 'on')
    expect(status).toBe('on, except in auto or plan mode')
  })
}

test('session.start, UserPromptSubmit and session.end reach the hooks beneath ydaa', async ($, on) => {
  const reached: string[] = []
  mock.store(on)
  // Nothing else answers $.command.register in a test, and ydaa's session.start would fail on it.
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => {
    reached.push('session.start')
    return { cwd: e.cwd }
  })
  on('classic.UserPromptSubmit', () => {
    reached.push('UserPromptSubmit')
    return {}
  })
  on('session.end', (_, e) => {
    reached.push('session.end')
    return { sessionId: e.sessionId }
  })
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(reached).toEqual(['session.start', 'UserPromptSubmit', 'session.end'])
})

test('/ydaa is registered as an immediate command, so /ydaa off works in the middle of a turn', async ($, on) => {
  let registered: unknown
  on('command.register', (_, e) => {
    registered = e
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ value: undefined }))
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(registered).toMatchObject({ name: 'ydaa', argumentHint: 'on|off|stats', immediate: true })
})

test('session.start clears status when off and preserves it if fired while on', async ($, on) => {
  const statuses: Array<string | undefined> = []
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses).toEqual([undefined])
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
})

test('bare /ydaa reports current state without flipping the switch', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  expect(await ydaa($, '')).toContain('ydaa is off:')
  expect(await ydaa($, '   ')).toContain('ydaa is off:')
  const omittedArgs = await $.command.run({
    command: 'ydaa',
    ...TYPED,
  } as Parameters<Engine['command']['run']>[0])
  expect(omittedArgs.text).toContain('ydaa is off:')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  expect(await ydaa($, ' ON ')).toContain('ydaa is on for this session')
  expect(await ydaa($, '')).toContain('ydaa is on for this session')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  expect(await ydaa($, 'STATS')).toContain('ydaa has answered 1 permission prompt for you.')
  expect(await ydaa($, 'OFF')).toContain('ydaa is off:')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('a mistyped /ydaa shows usage and leaves the switch off', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  for (const args of ['of', 'onn', 'yes']) expect(await ydaa($, args)).toBe('Usage: /ydaa on|off|stats')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('/ydaa on requires a user or SDK origin; non-user origins cannot enable it', async ($, on) => {
  const statuses: Array<string | undefined> = []
  mock.store(on)
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  const blocked: PromptOrigin[] = [
    { kind: 'plugin', name: 'other' },
    { kind: 'plugin', name: 'other', asUser: true },
    { kind: 'scheduled-trigger' },
    { kind: 'task-notification' },
    { kind: 'channel', server: 'slack' },
    { kind: 'slack-ping' },
    { kind: 'projects-relay' },
    { kind: 'peer' },
    { kind: 'peer-send-message' },
    { kind: 'coordinator' },
    { kind: 'observer' },
    { kind: 'observer-activity' },
    { kind: 'auto-continuation' },
    { kind: 'unclassified' },
  ]
  for (const origin of blocked) {
    expect(await ydaa($, 'on', origin)).toBe('Only you can turn ydaa on. Type /ydaa on yourself.')
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  }
  const missingOrigin = await $.command.run({
    command: 'ydaa',
    args: 'on',
    presentation: TYPED.presentation,
  } as Parameters<Engine['command']['run']>[0])
  expect(missingOrigin.text).toBe('Only you can turn ydaa on. Type /ydaa on yourself.')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  expect(statuses).toEqual([])
  for (const origin of [{ kind: 'composer' }, { kind: 'bridge' }, { kind: 'sdk' }] as const) {
    expect(await ydaa($, 'on', origin)).toContain('ydaa is on for this session')
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
    // Refusing a non-user /ydaa on while already on leaves ydaa on.
    expect(await ydaa($, 'on', { kind: 'plugin', name: 'other' })).toBe(
      'Only you can turn ydaa on. Type /ydaa on yourself.',
    )
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
    // /ydaa off is fail-safe and still works from any origin.
    expect(await ydaa($, 'off', { kind: 'plugin', name: 'other' })).toContain('ydaa is off:')
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  }
})

test('/ydaa stats counts only the prompts ydaa answered', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
  await ydaa($, 'on')
  await $.classic.PermissionRequest(bash([RULE]))
  await $.classic.PermissionRequest({ tool_name: 'AskUserQuestion', tool_input: {}, permission_mode: 'default' })
  await ydaa($, 'off')
  await $.classic.PermissionRequest(bash([]))
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
})

test('/ydaa stats does not lose counts when parallel calls prompt at once', async ($, on) => {
  mock.store(on)
  await ydaa($, 'on')
  await Promise.all([
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
  ])
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 4 permission prompts for you.')
})

test('/ydaa stats, word for word as the README shows it', async ($, on) => {
  mock.store(on, { answered: 1284 })
  expect(await ydaa($, 'stats')).toBe(
    'ydaa has answered 1284 permission prompts for you.\n' +
      "That's about 43 min of reading and answering you didn't have to do (2 s a prompt), and 1284 stops Claude didn't have to make.",
  )
})

for (const [answered, time] of [
  [1, '2 s'],
  [30, '1 min'],
  [1784, '59 min'],
  [1785, '1 h'],
  [1800, '1 h'],
  [2000, '1 h 7 min'],
  [3600, '2 h'],
] as const) {
  test(`/ydaa stats puts ${answered} answered at about ${time}`, async ($, on) => {
    mock.store(on, { answered })
    expect(await ydaa($, 'stats')).toContain(`about ${time} of`)
  })
}

test('an answer does not wait for its count, and /ydaa stats still includes it', async ($, on) => {
  let answered = 0
  let release!: () => void
  const gate = new Promise<void>(r => (release = r))
  on('store.get', async () => {
    await gate
    return { value: answered }
  })
  on('store.set', (_, e) => {
    answered = Number(e.value)
    return { value: undefined }
  })
  await ydaa($, 'on')
  // The store answers nobody until both prompts have their answer.
  for (const _ of [1, 2]) {
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  }
  release()
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 2 permission prompts for you.')
})

test('the prompt is answered even when the count cannot be saved', async $ => {
  // No store beneath the plugin: every store call fails.
  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('/ydaa stats reports an error cleanly when the store cannot be read', async $ => {
  // No store beneath the plugin: store.get fails.
  expect(await ydaa($, 'stats')).toBe("ydaa couldn't read its count right now.")
})

for (const [label, bad] of [
  ['-5', -5],
  ['-1', -1],
  ['1.5', 1.5],
  ['NaN', Number.NaN],
  ['Infinity', Number.POSITIVE_INFINITY],
  ['-Infinity', Number.NEGATIVE_INFINITY],
  ['null', null],
  ['true', true],
  ['[1]', [1]],
  ['{}', {}],
  ['1e308', 1e308],
  ['"abc"', 'abc'],
] as const) {
  test(`invalid stored count (${label}) is treated as 0`, async ($, on) => {
    mock.store(on, { answered: bad })
    expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
    await ydaa($, 'on')
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
    expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
  })
}
