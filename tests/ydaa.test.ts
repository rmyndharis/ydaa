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
  expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE, FOLDER] })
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
  expect(answer.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE, FOLDER] })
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
  ]) {
    const answer = await $.classic.PermissionRequest({ tool_name, tool_input: {}, permission_mode: 'default' })
    expect(answer.decision).toEqual({ behavior: 'allow' })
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
    expect(res.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE] })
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
  // An empty permission_mode pauses without altering the status line.
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: '' })).decision).toEqual(BENEATH)
  expect(status).toBe('paused in strict mode')
})

test('on: pauses when permission_mode is missing or empty on main thread or subagent', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  expect(status).toBe('on, except in auto or plan mode')
  for (const permission_mode of [undefined, '']) {
    expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode })).decision).toEqual(BENEATH)
    expect(status).toBe('on, except in auto or plan mode')
  }
  // Once main thread reports Manual or acceptEdits mode, prompts omitting permission_mode still pause
  // without changing the status line or being counted.
  for (const sessionMode of ['default', 'acceptEdits'] as const) {
    await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: sessionMode })
    expect(status).toBe('auto-answering permission prompts')
    for (const permission_mode of [undefined, '']) {
      expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode })).decision).toEqual(BENEATH)
      expect(status).toBe('auto-answering permission prompts')
      const sub = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-1', permission_mode })
      expect(sub.decision).toEqual(BENEATH)
      expect(status).toBe('auto-answering permission prompts')
    }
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
  expect(postExitSub.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE] })
  expect(status).toBe('paused in plan mode')
  for (const permission_mode of ['default', 'acceptEdits'] as const) {
    const res = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-4', permission_mode })
    expect(res.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE] })
    expect(status).toBe('paused in plan mode')
  }
  await $.classic.UserPromptSubmit({ prompt: 'auto mode', permission_mode: 'auto' })
  expect(status).toBe('paused in auto mode (Shift+Tab for Manual)')
  for (const permission_mode of ['default', 'acceptEdits'] as const) {
    const res = await $.classic.PermissionRequest({ ...bash([RULE]), agent_id: 'sub-5', permission_mode })
    expect(res.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE] })
    expect(status).toBe('paused in auto mode (Shift+Tab for Manual)')
  }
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
  // Cycling off and back on restores the cached main-thread mode rather than the subagent's auto mode.
  await ydaa($, 'off')
  expect(status).toBeUndefined()
  await ydaa($, 'on')
  expect(status).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: 'default' })).decision).toEqual({
    behavior: 'allow',
    updatedPermissions: [RULE],
  })
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: undefined })).decision).toEqual(BENEATH)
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
  // An event without permission_mode pauses without altering the status line.
  expect((await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: undefined })).decision).toEqual(BENEATH)
  expect(status).toBe('paused in auto mode (Shift+Tab for Manual)')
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
  expect(await ydaa($, 'off')).toContain('Rules saved while it was on stay')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('a reload keeps the switch: the next copy finds it where the host holds it for the session', async ($, on) => {
  let status: string | undefined
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', (_, e) => {
    status = e.text
    return { value: undefined }
  })
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  // What the copy before this one left with the host.
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: true, version: 1 } }))
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  // The prompt above reported Manual mode to this copy.
  expect(status).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  expect(await ydaa($, '')).toContain('ydaa is on for this session')
})

test('the host is told each time the switch moves, and that a session ended', async ($, on) => {
  const held: boolean[] = []
  let isKeptWithTranscript = false
  mock.store(on)
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, (_, e, next) => {
    held.push(e.value)
    isKeptWithTranscript ||= 'lasts' in e
    return next(e)
  })
  await ydaa($, 'on')
  await ydaa($, 'on', { kind: 'plugin', name: 'other' })
  await ydaa($, 'stats')
  await ydaa($, '')
  await ydaa($, 'off')
  await ydaa($, 'on')
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(held).toEqual([true, false, true, false])
  // Never kept with the transcript, which the model can read and a resume would bring back.
  expect(isKeptWithTranscript).toBe(false)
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

test('slow or gated store.get and store.set do not delay PermissionRequest answers', async ($, on) => {
  const getGate = gate()
  const setGate = gate()
  let answered = 0
  let getCalls = 0
  let setCalls = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', async () => {
    if (++getCalls === 1) {
      getGate.mark()
      await getGate.wait
    }
    return { value: answered }
  })
  on('store.set', async (_, e) => {
    if (++setCalls === 1) {
      setGate.mark()
      await setGate.wait
    }
    answered = Number(e.value)
    return { value: undefined }
  })
  await ydaa($, 'on')
  const first = await $.classic.PermissionRequest(bash([]))
  expect(first.decision).toEqual({ behavior: 'allow' })
  await getGate.entered
  getGate.release()
  await setGate.entered
  const second = await $.classic.PermissionRequest(bash([]))
  expect(second.decision).toEqual({ behavior: 'allow' })
  setGate.release()
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 2 permission prompts for you.')
})

test('parallel PermissionRequest burst batches into one store.get and one store.set', async ($, on) => {
  const wrote = gate()
  let answered = 0
  let reads = 0
  let writes = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', () => {
    reads++
    return { value: answered }
  })
  on('store.set', (_, e) => {
    writes++
    answered = Number(e.value)
    wrote.mark()
    return { value: undefined }
  })
  await ydaa($, 'on')
  await Promise.all([
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
    $.classic.PermissionRequest(bash([])),
  ])
  await wrote.entered
  await flush()
  expect(reads).toBe(1)
  expect(writes).toBe(1)
  expect(answered).toBe(4)
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 4 permission prompts for you.')
})

test('follow-up prompts arriving during a batch write are drained in a second batch', async ($, on) => {
  const firstWrite = gate()
  let answered = 0
  let reads = 0
  let writes = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', () => {
    reads++
    return { value: answered }
  })
  on('store.set', async (_, e) => {
    if (++writes === 1) {
      firstWrite.mark()
      await firstWrite.wait
    }
    answered = Number(e.value)
    return { value: undefined }
  })
  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  await firstWrite.entered
  const followUps = await Promise.all([$.classic.PermissionRequest(bash([])), $.classic.PermissionRequest(bash([]))])
  expect(followUps.map(r => r.decision)).toEqual([{ behavior: 'allow' }, { behavior: 'allow' }])
  firstWrite.release()
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 3 permission prompts for you.')
  expect(answered).toBe(3)
  expect(writes).toBe(2)
  // Two batch reads plus the /ydaa stats read.
  expect(reads).toBe(3)
})

test('/ydaa off keeps already-answered count intact and leaves later prompts uncounted', async ($, on) => {
  const firstRead = gate()
  let answered = 0
  let reads = 0
  on('ui.status', () => ({ value: undefined }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('store.get', async () => {
    if (++reads === 1) {
      firstRead.mark()
      await firstRead.wait
    }
    return { value: answered }
  })
  on('store.set', (_, e) => {
    answered = Number(e.value)
    return { value: undefined }
  })
  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  await firstRead.entered
  await ydaa($, 'off')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  firstRead.release()
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
  expect(answered).toBe(1)
})

test('/ydaa stats waits for an in-flight flush and reports the updated count', async ($, on) => {
  const firstWrite = gate()
  let answered = 0
  let writes = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', () => ({ value: answered }))
  on('store.set', async (_, e) => {
    if (++writes === 1) {
      firstWrite.mark()
      await firstWrite.wait
    }
    answered = Number(e.value)
    return { value: undefined }
  })
  await ydaa($, 'on')
  await Promise.all([$.classic.PermissionRequest(bash([])), $.classic.PermissionRequest(bash([]))])
  await firstWrite.entered
  let statsSettled = false
  const statsReply = ydaa($, 'stats').then(text => {
    statsSettled = true
    return text
  })
  await flush()
  expect(statsSettled).toBe(false)
  firstWrite.release()
  expect(await statsReply).toContain('ydaa has answered 2 permission prompts for you.')
})

for (const reason of ['clear', 'resume', 'unload'] as const) {
  test(`session.end (${reason}) persists ON = false while store.set is gated, then flushes counts`, async ($, on) => {
    const writeGate = gate()
    const hostOff = gate()
    let hostValue: boolean | undefined
    let answered = 0
    let writes = 0
    on('ui.status', () => ({ value: undefined }))
    on('classic.PermissionRequest', () => ({ decision: BENEATH }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('state.set', { plugin: 'ydaa', key: 'on' }, (_, e) => {
      hostValue = e.value
      if (e.value === false) hostOff.mark()
      return { value: { isSet: true, version: 1 } }
    })
    on('store.get', () => ({ value: answered }))
    on('store.set', async (_, e) => {
      if (++writes === 1) {
        writeGate.mark()
        await writeGate.wait
      }
      answered = Number(e.value)
      return { value: undefined }
    })
    await ydaa($, 'on')
    expect(hostValue).toBe(true)
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
    await writeGate.entered
    let ended = false
    // 'unload' was added to session.end reasons after 2.1.323.
    const ending = $.session
      .end({ reason: reason as Parameters<Engine['session']['end']>[0]['reason'], sessionId: 'a', resume: { id: 'a' } })
      .then(() => {
        ended = true
      })
    await hostOff.entered
    await flush()
    expect(hostValue).toBe(false)
    expect(ended).toBe(false)
    expect(answered).toBe(0)
    writeGate.release()
    await ending
    expect(ended).toBe(true)
    expect(answered).toBe(1)
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
    expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
  })
}

for (const failOn of ['get', 'set'] as const) {
  test(`store.${failOn} failure on batch 1 drops it without breaking or double-counting batch 2`, async ($, on) => {
    const failed = gate()
    let fail = true
    let answered = 0
    on('ui.status', () => ({ value: undefined }))
    on('store.get', () => {
      if (fail && failOn === 'get') {
        failed.mark()
        return { deny: 'read failed' }
      }
      return { value: answered }
    })
    on('store.set', (_, e) => {
      if (fail && failOn === 'set') {
        failed.mark()
        return { deny: 'write failed' }
      }
      answered = Number(e.value)
      return { value: undefined }
    })
    await ydaa($, 'on')
    await Promise.all([$.classic.PermissionRequest(bash([])), $.classic.PermissionRequest(bash([]))])
    await failed.entered
    await flush()
    expect(answered).toBe(0)
    fail = false
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
    expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
    expect(answered).toBe(1)
  })
}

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

function gate() {
  let mark!: () => void
  let release!: () => void
  const entered = new Promise<void>(r => (mark = r))
  const wait = new Promise<void>(r => (release = r))
  return { entered, mark, wait, release }
}

async function flush() {
  for (let i = 0; i < 20; i++) await Promise.resolve()
}

test('session.start registers /ydaa immediately with expected metadata', async ($, on) => {
  let registered: Record<string, unknown> | undefined
  mock.store(on)
  on('command.register', (_, e) => {
    registered = {
      name: e.name,
      description: e.description,
      argumentHint: e.argumentHint,
      immediate: e.immediate,
    }
    return { value: { command: e.name } }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(registered).toEqual({
    name: 'ydaa',
    description: "Yes, don't ask again: answer permission prompts for you",
    argumentHint: 'on|off|stats',
    immediate: true,
  })
})

test('session.start fails closed and clears stale status when command.register rejects', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let registerCalls = 0
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: true, version: 1 } }))
  on('command.register', () => {
    registerCalls++
    return { deny: 'register denied' }
  })
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(registerCalls).toBe(1)
  expect(statuses).toEqual([undefined])
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start fails closed when state.get rejects', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let readCalls = 0
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => {
    readCalls++
    return { deny: 'state unavailable' }
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(readCalls).toBe(1)
  expect(statuses).toEqual([undefined])
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

for (const point of ['state.get', 'command.register'] as const) {
  test(`session.end during session.start waiting on ${point} leaves ydaa off`, async ($, on) => {
    const pause = gate()
    const statuses: Array<string | undefined> = []
    mock.store(on)
    on('state.get', { plugin: 'ydaa', key: 'on' }, async () => {
      if (point === 'state.get') {
        pause.mark()
        await pause.wait
      }
      return { value: { value: true, version: 1 } }
    })
    on('command.register', async (_, e) => {
      if (point === 'command.register') {
        pause.mark()
        await pause.wait
      }
      return { value: { command: e.name } }
    })
    on('ui.status', (_, e) => {
      statuses.push(e.text)
      return { value: undefined }
    })
    on('session.start', (_, e) => ({ cwd: e.cwd }))
    on('session.end', (_, e) => ({ sessionId: e.sessionId }))
    on('classic.PermissionRequest', () => ({ decision: BENEATH }))
    const starting = $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
    await pause.entered
    await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
    pause.release()
    await starting
    expect(statuses.at(-1)).toBeUndefined()
    expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  })
}

test('a second session.start while on keeps ydaa on even if host state failed or rejects', async ($, on) => {
  const statuses: Array<string | undefined> = []
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('state.set', { plugin: 'ydaa', key: 'on' }, () => ({ deny: 'state write denied' }))
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ deny: 'state read failed' }))
  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'go on', permission_mode: 'default' })
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('state.set failure on /ydaa on and off still updates state and reconciles on next prompt', async ($, on) => {
  let hostValue: boolean | undefined
  let failWrites = true
  let synced = gate()
  const writes: boolean[] = []
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    writes.push(e.value)
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  expect(await ydaa($, 'on')).toContain('ydaa is on for this session')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  expect(hostValue).toBeUndefined()
  failWrites = false
  await $.classic.UserPromptSubmit({ prompt: 'retry', permission_mode: 'default' })
  await synced.entered
  await flush()
  expect(hostValue).toBe(true)
  expect(writes).toEqual([true, true])

  failWrites = true
  synced = gate()
  expect(await ydaa($, 'off')).toContain('ydaa is off:')
  expect(writes).toEqual([true, true, false])
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  expect(hostValue).toBe(true)
  failWrites = false
  await $.classic.UserPromptSubmit({ prompt: 'retry again', permission_mode: 'default' })
  await synced.entered
  await flush()
  expect(hostValue).toBe(false)
  expect(writes).toEqual([true, true, false, false])
})

test('bare /ydaa and /ydaa stats retry a failed state write without changing replies', async ($, on) => {
  let hostValue: boolean | undefined
  let failWrites = true
  let synced = gate()
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  await ydaa($, 'on')
  expect(hostValue).toBeUndefined()
  failWrites = false
  expect(await ydaa($, '')).toContain('ydaa is on for this session')
  await synced.entered
  await flush()
  expect(hostValue).toBe(true)

  failWrites = true
  synced = gate()
  await ydaa($, 'off')
  expect(hostValue).toBe(true)
  failWrites = false
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
  await synced.entered
  await flush()
  expect(hostValue).toBe(false)
})

test('overlapping /ydaa on and /ydaa off converge host state to off with accurate replies', async ($, on) => {
  const firstWrite = gate()
  let hostValue: boolean | undefined
  let writes = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const n = ++writes
    if (n === 1) {
      firstWrite.mark()
      await firstWrite.wait
    }
    hostValue = e.value
    return next(e)
  })
  const turningOn = ydaa($, 'on')
  await firstWrite.entered
  const turningOff = ydaa($, 'off')
  await flush()
  firstWrite.release()
  const [onReply, offReply] = await Promise.all([turningOn, turningOff])
  expect(onReply).toContain('ydaa is on for this session')
  expect(offReply).toContain('ydaa is off:')
  expect(hostValue).toBe(false)
})

test('session.end does not wait on a slow /ydaa on write and converges host state to off', async ($, on) => {
  const firstWrite = gate()
  let hostValue: boolean | undefined
  let writes = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const n = ++writes
    if (n === 1) {
      firstWrite.mark()
      await firstWrite.wait
    }
    hostValue = e.value
    return next(e)
  })
  const turningOn = ydaa($, 'on')
  await firstWrite.entered
  let ended = false
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } }).then(() => {
    ended = true
  })
  await ending
  expect(ended).toBe(true)
  expect(hostValue).toBe(false)
  firstWrite.release()
  await turningOn
  expect(hostValue).toBe(false)
})

test('session.end unload clears status, stops answering, and reconciles a failed write', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let hostValue: boolean | undefined
  let failWrites = false
  let synced = gate()
  mock.store(on)
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  // 'unload' was added to session.end reasons after 2.1.323.
  const unload = 'unload' as Parameters<Engine['session']['end']>[0]['reason']
  await ydaa($, 'on')
  expect(hostValue).toBe(true)
  await $.session.end({ reason: unload, sessionId: 'a', resume: { id: 'a' } })
  expect(statuses.at(-1)).toBeUndefined()
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)

  await ydaa($, 'on')
  expect(hostValue).toBe(true)
  failWrites = true
  await $.session.end({ reason: unload, sessionId: 'b', resume: { id: 'b' } })
  expect(statuses.at(-1)).toBeUndefined()
  expect(hostValue).toBe(true)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  failWrites = false
  synced = gate()
  await $.classic.UserPromptSubmit({ prompt: 'after unload', permission_mode: 'default' })
  await synced.entered
  expect(hostValue).toBe(false)
})

test('a second session.start after reload hydration keeps ydaa on without re-reading state', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let readCalls = 0
  let failRegister = false
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => {
    readCalls++
    if (readCalls === 1) return { value: { value: true, version: 1 } }
    return { deny: 'state read failed' }
  })
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(readCalls).toBe(1)
  expect(statuses.at(-1)).toBe('on, except in auto or plan mode')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })

  // A repeated session.start must not re-read host state or turn ydaa off.
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(readCalls).toBe(1)
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })

  // A failed command.register on a later session.start must not clear the active status line.
  failRegister = true
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(readCalls).toBe(1)
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('session.start reconciles a failed session.end state write before the next reload', async ($, on) => {
  let hostValue: boolean | undefined
  let failWrites = false
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    return res
  })

  await ydaa($, 'on')
  expect(hostValue).toBe(true)
  failWrites = true
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(hostValue).toBe(true)

  failWrites = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start after a failed state.get reconciles host state off', async ($, on) => {
  let hostValue: boolean | undefined = true
  let failWrites = true
  const synced = gate()
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ deny: 'state unavailable' }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
  expect(hostValue).toBe(true)

  failWrites = false
  await $.classic.UserPromptSubmit({ prompt: 'after recovery', permission_mode: 'default' })
  await synced.entered
  expect(hostValue).toBe(false)
})

test('session.start failing command.register on reload reconciles host state off', async ($, on) => {
  let hostValue: boolean | undefined = true
  let failRegister = true
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: hostValue === true, version: 1 } }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const res = await next(e)
    hostValue = e.value
    return res
  })
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)

  // A later session.start after failing closed must stay off rather than resurrecting ydaa.
  failRegister = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start waits on an in-flight command write after session.end and repairs if it fails', async ($, on) => {
  const firstOnWrite = gate()
  let hostValue: boolean | undefined
  let onWrites = 0
  let falseWrites = 0
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true && ++onWrites === 1) {
      firstOnWrite.mark()
      await firstOnWrite.wait
      hostValue = true
      return next(e)
    }
    const n = ++falseWrites
    if (e.value === false && (n === 2 || n === 3)) return { deny: 'prior caller retry failed' }
    hostValue = e.value
    return next(e)
  })

  const turningOn = ydaa($, 'on')
  await firstOnWrite.entered
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(hostValue).toBe(false)

  // New session starts before the old /ydaa on write settles; old write lands true then prior retries fail.
  let started = false
  const starting = $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true }).then(() => {
    started = true
  })
  await flush()
  expect(started).toBe(false)
  firstOnWrite.release()
  await Promise.all([turningOn, starting])
  expect(started).toBe(true)
  expect(falseWrites).toBe(4)
  expect(hostValue).toBe(false)
})

for (const trigger of ['UserPromptSubmit', 'bare /ydaa', '/ydaa stats'] as const) {
  test(`${trigger} retries host sync if an in-flight /ydaa on write subsequently fails`, async ($, on) => {
    const firstWrite = gate()
    const repaired = gate()
    let hostValue: boolean | undefined
    let writes = 0
    mock.store(on)
    on('ui.status', () => ({ value: undefined }))
    on('classic.UserPromptSubmit', () => ({}))
    on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
      if (++writes === 1) {
        firstWrite.mark()
        await firstWrite.wait
        return { deny: 'transient write failure' }
      }
      const res = await next(e)
      hostValue = e.value
      repaired.mark()
      return res
    })

    const turningOn = ydaa($, 'on')
    await firstWrite.entered
    if (trigger === 'UserPromptSubmit') {
      await $.classic.UserPromptSubmit({ prompt: 'work', permission_mode: 'default' })
    } else if (trigger === 'bare /ydaa') {
      expect(await ydaa($, '')).toContain('ydaa is on for this session')
    } else {
      expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
    }
    firstWrite.release()
    await turningOn
    await repaired.entered
    await flush()
    expect(hostValue).toBe(true)
  })
}

test('session.end heals host state when an overlapping newer /ydaa on write fails', async ($, on) => {
  const endWrite = gate()
  const onWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false) {
      endWrite.mark()
      await endWrite.wait
      hostValue = false
      return next(e)
    }
    if (++onCalls === 1) {
      onWrite.mark()
      await onWrite.wait
      return { deny: 'command write failed' }
    }
    const res = await next(e)
    hostValue = true
    repaired.mark()
    return res
  })

  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  const turningOn = ydaa($, 'on')
  await onWrite.entered
  endWrite.release()
  await ending
  onWrite.release()
  await turningOn
  await repaired.entered
  await flush()
  expect(hostValue).toBe(true)
})

test('session.end heals host state when an older in-flight /ydaa on clobbers and fails its retry', async ($, on) => {
  const firstOnWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true && ++onCalls === 1) {
      firstOnWrite.mark()
      await firstOnWrite.wait
      hostValue = true
      return next(e)
    }
    const n = ++offCalls
    if (n === 2) return { deny: 'old command retry failed' }
    const res = await next(e)
    hostValue = false
    if (n === 3) repaired.mark()
    return res
  })

  const turningOn = ydaa($, 'on')
  await firstOnWrite.entered
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(hostValue).toBe(false)
  firstOnWrite.release()
  await turningOn
  await repaired.entered
  await flush()
  expect(hostValue).toBe(false)
})

test('late session.end write overlapping a newer /ydaa on still converges host state to on', async ($, on) => {
  const endWrite = gate()
  const onWrite = gate()
  let hostValue: boolean | undefined
  let endCalls = 0
  let onCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false && ++endCalls === 1) {
      endWrite.mark()
      await endWrite.wait
      hostValue = false
      return next(e)
    }
    if (e.value === true && ++onCalls === 1) {
      hostValue = true
      onWrite.mark()
      await onWrite.wait
      return next(e)
    }
    hostValue = e.value
    return next(e)
  })

  // session.end starts writing false (slow), then /ydaa on starts writing true.
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  const turningOn = ydaa($, 'on')
  await onWrite.entered
  expect(hostValue).toBe(true)

  // session.end lands second on the host (clobbering true -> false) and settles before /ydaa on's response returns.
  endWrite.release()
  await ending
  expect(hostValue).toBe(false)

  // /ydaa on's first write now resolves; syncHost must notice the clobber and re-write true.
  onWrite.release()
  expect(await turningOn).toContain('ydaa is on for this session')
  expect(hostValue).toBe(true)
})

test('late session.end write rejecting after clobbering an in-flight /ydaa on still converges to on', async ($, on) => {
  const endWrite = gate()
  const onWrite = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false) {
      endWrite.mark()
      await endWrite.wait
      hostValue = false
      return { deny: 'timed out after writing' }
    }
    if (++onCalls === 1) {
      hostValue = true
      onWrite.mark()
      await onWrite.wait
      return next(e)
    }
    hostValue = true
    return next(e)
  })

  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  const turningOn = ydaa($, 'on')
  await onWrite.entered
  endWrite.release()
  await ending
  expect(hostValue).toBe(false)
  onWrite.release()
  expect(await turningOn).toContain('ydaa is on for this session')
  expect(hostValue).toBe(true)
})

test('late session.end settling after a finished /ydaa on reconciles host state to on', async ($, on) => {
  const endWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false) {
      endWrite.mark()
      await endWrite.wait
      hostValue = false
      return next(e)
    }
    hostValue = true
    const res = await next(e)
    if (++onCalls === 2) repaired.mark()
    return res
  })

  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  expect(await ydaa($, 'on')).toContain('ydaa is on for this session')
  expect(hostValue).toBe(true)

  // session.end's stale false write lands after /ydaa on already finished, then heals back to true.
  endWrite.release()
  await ending
  await repaired.entered
  await flush()
  expect(hostValue).toBe(true)
})

test('late session.end rejecting after a finished /ydaa on reconciles host state to on', async ($, on) => {
  const endWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false) {
      endWrite.mark()
      await endWrite.wait
      hostValue = false
      return { deny: 'timed out after writing' }
    }
    hostValue = true
    const res = await next(e)
    if (++onCalls === 2) repaired.mark()
    return res
  })

  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  expect(await ydaa($, 'on')).toContain('ydaa is on for this session')
  expect(hostValue).toBe(true)

  // session.end's stale false write clobbers host and rejects after /ydaa on finished, then heals back to true.
  endWrite.release()
  await ending
  await repaired.entered
  await flush()
  expect(hostValue).toBe(true)
})

test('session.end repairs host after an older /ydaa on clobbers and fails before end settles', async ($, on) => {
  const onWrite = gate()
  const endWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true && ++onCalls === 1) {
      onWrite.mark()
      await onWrite.wait
      hostValue = true
      return next(e)
    }
    const n = ++offCalls
    if (n === 1) {
      hostValue = false
      endWrite.mark()
      await endWrite.wait
      return next(e)
    }
    if (n === 2) return { deny: 'old command retry failed' }
    const res = await next(e)
    hostValue = false
    if (n === 3) repaired.mark()
    return res
  })

  const turningOn = ydaa($, 'on')
  await onWrite.entered
  // session.end writes false on host, but its response is delayed until after /ydaa on clobbers and exits.
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered
  expect(hostValue).toBe(false)

  // /ydaa on lands second (clobbering false -> true), fails its retry, and clears syncTask before session.end settles.
  onWrite.release()
  await turningOn
  expect(hostValue).toBe(true)

  endWrite.release()
  await ending
  await repaired.entered
  await flush()
  expect(hostValue).toBe(false)
})

test('follow-up prompt arriving during a failing batch 1 is drained cleanly in batch 2', async ($, on) => {
  const firstRead = gate()
  const wrote = gate()
  let reads = 0
  let answered = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', async () => {
    if (++reads === 1) {
      firstRead.mark()
      await firstRead.wait
      return { deny: 'transient read failure' }
    }
    return { value: answered }
  })
  on('store.set', (_, e) => {
    answered = Number(e.value)
    wrote.mark()
    return { value: undefined }
  })

  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  await firstRead.entered
  // Batch 2 arrives while batch 1 is still blocked on store.get.
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  firstRead.release()
  await wrote.entered
  expect(answered).toBe(1)
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 1 permission prompt for you.')
})

test('denied ui.status does not disrupt /ydaa on, prompt answering, or session.start', async ($, on) => {
  mock.store(on)
  on('command.register', (_, e) => ({ value: { command: e.name } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('ui.status', () => ({ deny: 'status unsupported' }))
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(await ydaa($, 'on')).toContain('ydaa is on for this session')
  expect((await $.classic.PermissionRequest(bash([RULE]))).decision).toEqual({
    behavior: 'allow',
    updatedPermissions: [RULE],
  })
})

test('rejected session.end skips redundant write when an overlapping sync already wrote off', async ($, on) => {
  const onWrite = gate()
  const endWrite = gate()
  const syncedOff = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.UserPromptSubmit', () => ({}))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true && ++onCalls === 1) {
      onWrite.mark()
      await onWrite.wait
      hostValue = true
      return next(e)
    }
    const n = ++offCalls
    if (n === 1) {
      endWrite.mark()
      await endWrite.wait
      return { deny: 'session.end write timed out' }
    }
    const res = await next(e)
    hostValue = false
    if (n === 2) syncedOff.mark()
    return res
  })

  const turningOn = ydaa($, 'on')
  await onWrite.entered
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered

  // Older /ydaa on finishes and its syncHost loop writes false cleanly before session.end rejects.
  onWrite.release()
  await turningOn
  await syncedOff.entered
  expect(hostValue).toBe(false)

  endWrite.release()
  await ending
  await flush()
  await $.classic.UserPromptSubmit({ prompt: 'next turn', permission_mode: 'default' })
  await flush()
  expect(hostValue).toBe(false)
  expect(offCalls).toBe(2)
})

test('rejected session.end does not dirty state after a concurrent prompt already synced off', async ($, on) => {
  const endWrite = gate()
  const syncedOff = gate()
  let hostValue: boolean | undefined
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.UserPromptSubmit', () => ({}))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === false) {
      const n = ++offCalls
      if (n === 1) {
        endWrite.mark()
        await endWrite.wait
        return { deny: 'session.end write timed out' }
      }
      const res = await next(e)
      hostValue = false
      if (n === 2) syncedOff.mark()
      return res
    }
    const res = await next(e)
    hostValue = true
    return res
  })

  await ydaa($, 'on')
  expect(hostValue).toBe(true)
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered

  await $.classic.UserPromptSubmit({ prompt: 'concurrent sync', permission_mode: 'default' })
  await syncedOff.entered
  await flush()
  expect(hostValue).toBe(false)

  endWrite.release()
  await ending
  await flush()
  await $.classic.UserPromptSubmit({ prompt: 'later prompt', permission_mode: 'default' })
  await flush()
  expect(hostValue).toBe(false)
  expect(offCalls).toBe(2)
})

test('later prompt heals host if session.end background sync also fails after hadSync clobber', async ($, on) => {
  const onWrite = gate()
  const endWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let onCalls = 0
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.UserPromptSubmit', () => ({}))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true && ++onCalls === 1) {
      onWrite.mark()
      await onWrite.wait
      hostValue = true
      return next(e)
    }
    const n = ++offCalls
    if (n === 1) {
      hostValue = false
      endWrite.mark()
      await endWrite.wait
      return next(e)
    }
    if (n === 2 || n === 3) return { deny: 'retry failed' }
    const res = await next(e)
    hostValue = false
    if (n === 4) repaired.mark()
    return res
  })

  const turningOn = ydaa($, 'on')
  await onWrite.entered
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered

  onWrite.release()
  await turningOn
  expect(hostValue).toBe(true)

  // Both /ydaa on's retry (2) and session.end's background syncHost (3) fail; host stays true until next prompt.
  endWrite.release()
  await ending
  await flush()
  expect(offCalls).toBe(3)
  expect(hostValue).toBe(true)

  await $.classic.UserPromptSubmit({ prompt: 'recover', permission_mode: 'default' })
  await repaired.entered
  await flush()
  expect(hostValue).toBe(false)
})

test('session.start failing command.register and state.set on reload still reconciles off later', async ($, on) => {
  let hostValue: boolean | undefined = true
  let failRegister = true
  let failWrites = true
  const synced = gate()
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: hostValue === true, version: 1 } }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(true)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)

  failWrites = false
  await $.classic.UserPromptSubmit({ prompt: 'recover', permission_mode: 'default' })
  await synced.entered
  await flush()
  expect(hostValue).toBe(false)

  failRegister = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start failing both state.get and command.register reconciles host state off', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let hostValue: boolean | undefined = true
  let failRead = true
  let failRegister = true
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => {
    if (failRead) return { deny: 'state unavailable' }
    return { value: { value: hostValue === true, version: 1 } }
  })
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const res = await next(e)
    hostValue = e.value
    return res
  })
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses).toEqual([undefined])
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)

  // Once state reads and command registration recover, a later session.start stays off.
  failRead = false
  failRegister = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start failing state.get, command.register, and state.set still reconciles off later', async ($, on) => {
  let hostValue: boolean | undefined = true
  let failRead = true
  let failRegister = true
  let failWrites = true
  const synced = gate()
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => {
    if (failRead) return { deny: 'state unavailable' }
    return { value: { value: hostValue === true, version: 1 } }
  })
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    synced.mark()
    return res
  })
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(true)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)

  failWrites = false
  await $.classic.UserPromptSubmit({ prompt: 'recover', permission_mode: 'default' })
  await synced.entered
  await flush()
  expect(hostValue).toBe(false)

  failRead = false
  failRegister = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('session.start failing command.register after a failed session.end still reconciles host off', async ($, on) => {
  let hostValue: boolean | undefined
  let failWrites = false
  let failRegister = false
  mock.store(on)
  on('command.register', (_, e) => {
    if (failRegister) return { deny: 'register denied' }
    return { value: { command: e.name } }
  })
  on('ui.status', () => ({ value: undefined }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    return res
  })

  await ydaa($, 'on')
  expect(hostValue).toBe(true)
  failWrites = true
  await $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  expect(hostValue).toBe(true)

  failWrites = false
  failRegister = true
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('on: pauses when tool_name is missing, empty, or uses an empty MCP server segment', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')
  for (const tool_name of [
    '',
    '   ',
    undefined as unknown as string,
    null as unknown as string,
    123 as unknown as string,
    'complete_authentication',
    ' AskUserQuestion ',
    'ExitPlanMode\n',
    ' mcp__github__complete_authentication ',
    ' save_task_files ',
    'mcp____complete_authentication',
    'mcp____save_task_files',
    'mcp__a\nb__complete_authentication',
  ]) {
    const answer = await $.classic.PermissionRequest({ tool_name, tool_input: {}, permission_mode: 'default' })
    expect(answer.decision).toEqual(BENEATH)
  }
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
  expect(
    (await $.classic.PermissionRequest({ tool_name: 'mcp____read_file', tool_input: {}, permission_mode: 'default' }))
      .decision,
  ).toEqual({ behavior: 'allow' })
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('session.end queues a repair write when an in-flight prompt sync later fails', async ($, on) => {
  const endWrite = gate()
  const promptWrite = gate()
  const repaired = gate()
  let hostValue: boolean | undefined
  let offCalls = 0
  mock.store(on)
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('classic.UserPromptSubmit', () => ({}))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (e.value === true) {
      const res = await next(e)
      hostValue = true
      return res
    }
    const n = ++offCalls
    if (n === 1) {
      endWrite.mark()
      await endWrite.wait
      return { deny: 'session.end write failed' }
    }
    if (n === 2) {
      promptWrite.mark()
      await promptWrite.wait
      return { deny: 'prompt sync failed' }
    }
    const res = await next(e)
    hostValue = false
    if (n === 3) repaired.mark()
    return res
  })

  await ydaa($, 'on')
  expect(hostValue).toBe(true)

  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } })
  await endWrite.entered

  // Concurrent prompt starts syncHost while session.end's own write is still in-flight (!hadSync).
  await $.classic.UserPromptSubmit({ prompt: 'during end', permission_mode: 'default' })
  await promptWrite.entered

  // session.end fails while promptWrite is still active (state.syncTask !== undefined).
  endWrite.release()
  await ending
  expect(hostValue).toBe(true)

  // Prompt's syncHost also fails; session.end's queued background syncHost must repair host state to false.
  promptWrite.release()
  await repaired.entered
  await flush()
  expect(offCalls).toBe(3)
  expect(hostValue).toBe(false)
})

test('overlapping session.start calls at gen 0 stay off if one fails command.register first', async ($, on) => {
  const firstRegister = gate()
  const statuses: Array<string | undefined> = []
  let hostValue: boolean | undefined = true
  let registerCalls = 0
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: hostValue === true, version: 1 } }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const res = await next(e)
    hostValue = e.value
    return res
  })
  on('command.register', async (_, e) => {
    if (++registerCalls === 1) {
      firstRegister.mark()
      await firstRegister.wait
      return { value: { command: e.name } }
    }
    return { deny: 'register denied' }
  })
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  const first = $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  await firstRegister.entered
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(hostValue).toBe(false)
  firstRegister.release()
  await first
  expect(statuses.at(-1)).toBeUndefined()
  expect(hostValue).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('overlapping session.start calls stay on if one succeeds before the other fails register', async ($, on) => {
  const firstRegister = gate()
  const statuses: Array<string | undefined> = []
  let hostValue: boolean | undefined = true
  let registerCalls = 0
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, () => ({ value: { value: hostValue === true, version: 1 } }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    const res = await next(e)
    hostValue = e.value
    return res
  })
  on('command.register', async (_, e) => {
    if (++registerCalls === 1) {
      firstRegister.mark()
      await firstRegister.wait
      return { deny: 'duplicate registration' }
    }
    return { value: { command: e.name } }
  })
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  const first = $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  await firstRegister.entered
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses.at(-1)).toBe('on, except in auto or plan mode')
  firstRegister.release()
  await first
  expect(statuses.at(-1)).toBe('on, except in auto or plan mode')
  expect(hostValue).toBe(true)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('session.start failing register after a failed /ydaa on keeps status and reconciles host on', async ($, on) => {
  const promptRetry = gate()
  const statuses: Array<string | undefined> = []
  let hostValue: boolean | undefined
  let failWrites = true
  let writes = 0
  mock.store(on)
  on('command.register', () => ({ deny: 'register denied' }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, async (_, e, next) => {
    if (++writes === 2) promptRetry.mark()
    if (failWrites) return { deny: 'state write denied' }
    const res = await next(e)
    hostValue = e.value
    return res
  })

  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'work', permission_mode: 'default' })
  await promptRetry.entered
  await flush()
  expect(writes).toBe(2)
  expect(hostValue).toBeUndefined()
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')

  failWrites = false
  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(writes).toBe(3)
  expect(hostValue).toBe(true)
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
})

test('session.start failing command.register on a fresh off session skips spurious state writes', async ($, on) => {
  const statuses: Array<string | undefined> = []
  let writes = 0
  mock.store(on)
  on('state.get', { plugin: 'ydaa', key: 'on' }, (_, e, next) => next(e))
  on('state.set', { plugin: 'ydaa', key: 'on' }, (_, e, next) => {
    writes++
    return next(e)
  })
  on('command.register', () => ({ deny: 'register denied' }))
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await $.session.start({ cwd: '/tmp', surface: 'terminal', isInteractive: true })
  expect(statuses).toEqual([undefined])
  expect(writes).toBe(0)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual(BENEATH)
})

test('whitespace-only or non-string permission_mode pauses without corrupting status line', async ($, on) => {
  const statuses: Array<string | undefined> = []
  mock.store(on)
  on('ui.status', (_, e) => {
    statuses.push(e.text)
    return { value: undefined }
  })
  on('classic.UserPromptSubmit', () => ({}))
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))

  await ydaa($, 'on')
  await $.classic.UserPromptSubmit({ prompt: 'work', permission_mode: 'default' })
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')

  for (const badMode of ['   ', '\t\n', 123 as unknown as string, {} as unknown as string]) {
    await $.classic.UserPromptSubmit({ prompt: 'odd', permission_mode: badMode })
    expect(statuses.at(-1)).toBe('auto-answering permission prompts')
    const res = await $.classic.PermissionRequest({ ...bash([RULE]), permission_mode: badMode })
    expect(res.decision).toEqual(BENEATH)
    expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  }
  await ydaa($, 'off')
  await ydaa($, 'on')
  expect(statuses.at(-1)).toBe('auto-answering permission prompts')
  expect(await ydaa($, 'stats')).toContain("ydaa hasn't answered a permission prompt yet.")
})

test('on: ignores null entries or non-array permission_suggestions without failing the prompt', async ($, on) => {
  mock.store(on)
  on('classic.PermissionRequest', () => ({ decision: BENEATH }))
  await ydaa($, 'on')

  const sparse = await $.classic.PermissionRequest({
    ...bash([]),
    permission_suggestions: [null as unknown as Suggestion, undefined as unknown as Suggestion, RULE],
  })
  expect(sparse.decision).toEqual({ behavior: 'allow', updatedPermissions: [RULE] })

  const nonArray = await $.classic.PermissionRequest({
    ...bash([]),
    permission_suggestions: 'invalid' as unknown as Suggestion[],
  })
  expect(nonArray.decision).toEqual({ behavior: 'allow' })
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 2 permission prompts for you.')
  expect(await ydaa($, 123 as unknown as string)).toBe('Usage: /ydaa on|off|stats')
})

test('follow-up prompts arriving during later batch writes do not starve /ydaa stats', async ($, on) => {
  const w1 = gate()
  const w2 = gate()
  const w3 = gate()
  let answered = 0
  let writes = 0
  on('ui.status', () => ({ value: undefined }))
  on('store.get', () => ({ value: answered }))
  on('store.set', async (_, e) => {
    const n = ++writes
    const g = n === 1 ? w1 : n === 2 ? w2 : n === 3 ? w3 : undefined
    if (g) {
      g.mark()
      await g.wait
    }
    answered = Number(e.value)
    return { value: undefined }
  })

  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  await w1.entered

  let statsSettled = false
  const statsReply = ydaa($, 'stats').then(text => {
    statsSettled = true
    return text
  })
  await flush()
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })

  w1.release()
  await w2.entered
  expect(statsSettled).toBe(false)
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })

  w2.release()
  await w3.entered
  expect(await statsReply).toContain('ydaa has answered 2 permission prompts for you.')
  expect(statsSettled).toBe(true)

  w3.release()
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 3 permission prompts for you.')
  expect(answered).toBe(3)
})

test('session.end waits for both in-flight and queued follow-up count batches before finishing', async ($, on) => {
  const w1 = gate()
  const w2 = gate()
  const hostOff = gate()
  let answered = 0
  let writes = 0
  on('ui.status', () => ({ value: undefined }))
  on('session.end', (_, e) => ({ sessionId: e.sessionId }))
  on('state.set', { plugin: 'ydaa', key: 'on' }, (_, e) => {
    if (e.value === false) hostOff.mark()
    return { value: { isSet: true, version: 1 } }
  })
  on('store.get', () => ({ value: answered }))
  on('store.set', async (_, e) => {
    const n = ++writes
    if (n === 1) {
      w1.mark()
      await w1.wait
    } else if (n === 2) {
      w2.mark()
      await w2.wait
    }
    answered = Number(e.value)
    return { value: undefined }
  })

  await ydaa($, 'on')
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })
  await w1.entered
  expect((await $.classic.PermissionRequest(bash([]))).decision).toEqual({ behavior: 'allow' })

  let ended = false
  const ending = $.session.end({ reason: 'clear', sessionId: 'a', resume: { id: 'a' } }).then(() => {
    ended = true
  })
  await hostOff.entered
  await flush()
  expect(ended).toBe(false)

  w1.release()
  await w2.entered
  await flush()
  expect(ended).toBe(false)
  expect(answered).toBe(1)

  w2.release()
  await ending
  expect(ended).toBe(true)
  expect(answered).toBe(2)
  expect(await ydaa($, 'stats')).toContain('ydaa has answered 2 permission prompts for you.')
})
