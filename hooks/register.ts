import type { EngineInterface, Register } from 'claude-code'

// Dialogs only a person may answer: Claude Code's own, then two tools it adds to MCP servers,
// named mcp__<server>__<tool> (the server part can hold "__") or bare on an SDK server.
const PERSON_ONLY = new Set([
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
])
const MCP_PERSON_ONLY = new Set(['complete_authentication', 'save_task_files'])
function isPersonOnly(tool: string | undefined): boolean {
  if (typeof tool !== 'string') return true
  const name = tool.trim()
  return !name || PERSON_ONLY.has(name) || MCP_PERSON_ONLY.has(name.replace(/^mcp__.*__/s, ''))
}

// Modes ydaa answers in: Manual, acceptEdits, and forked subagents under them.
// Any other or missing mode is paused so new or unreported modes fail closed.
const ANSWERING = new Set(['default', 'acceptEdits', 'bubble'])
const isPaused = (mode: string | undefined) => !ANSWERING.has(mode ?? '')

// Only the person at the prompt (or the host driving an SDK session) may enable ydaa.
const CAN_ENABLE = new Set(['composer', 'bridge', 'sdk'])

// Where the host keeps the switch for the session. Never with the transcript, which a resume would bring back.
const ON = { plugin: 'ydaa', key: 'on' } as const

// Roughly what a person spends reading one prompt and picking an answer.
const SECONDS_PER_PROMPT = 2
const countOf = (raw: unknown) => (typeof raw === 'number' && Number.isSafeInteger(raw) && raw > 0 ? raw : 0)

// 58 reads "58 s", 2568 reads "43 min", 3600 reads "1 h", 4000 reads "1 h 7 min".
function duration(seconds: number): string {
  if (seconds < 60) return `${seconds} s`
  const minutes = Math.round(seconds / 60)
  if (minutes < 60) return `${minutes} min`
  return minutes % 60 === 0 ? `${minutes / 60} h` : `${Math.floor(minutes / 60)} h ${minutes % 60} min`
}

async function stats($: EngineInterface): Promise<string> {
  let answered: number
  try {
    answered = countOf(await $.store.get('answered'))
  } catch {
    return "ydaa couldn't read its count right now."
  }
  if (answered === 0) {
    return "ydaa hasn't answered a permission prompt yet. Each one it answers after /ydaa on is counted here."
  }
  const s = answered === 1 ? '' : 's'
  return (
    `ydaa has answered ${answered} permission prompt${s} for you.\n` +
    `That's about ${duration(answered * SECONDS_PER_PROMPT)} of reading and answering you didn't have to do ` +
    `(${SECONDS_PER_PROMPT} s a prompt), and ${answered} stop${s} Claude didn't have to make.`
  )
}

// The host shows the line as "ydaa: <text>".
function showStatus($: EngineInterface, isOn: boolean, mode: string | undefined): void {
  if (!isOn) return $.ui.status(undefined)
  if (mode === undefined) return $.ui.status('on, except in auto or plan mode')
  if (mode === 'auto') return $.ui.status('paused in auto mode (Shift+Tab for Manual)')
  $.ui.status(isPaused(mode) ? `paused in ${mode} mode` : 'auto-answering permission prompts')
}

// Switching modes raises no event of its own, so the status line follows the
// mode each event reports. Returns the mode to keep.
function follow($: EngineInterface, isOn: boolean, mode: string | undefined, reported: string | undefined) {
  if (typeof reported !== 'string' || !reported.trim() || reported === mode) return mode
  if (isOn) showStatus($, true, reported)
  return reported
}

interface SwitchState {
  isOn: boolean
  gen: number
  syncedGen: number
  syncTask: Promise<void> | undefined
}

async function syncHost($: EngineInterface, state: SwitchState): Promise<void> {
  // Serialize overlapping writes so each caller uses its own $ if an earlier dispatch fails or falls behind.
  while (state.syncTask) await state.syncTask
  if (state.syncedGen === state.gen) return
  const run = (async () => {
    while (state.syncedGen !== state.gen) {
      const gen = state.gen
      const value = state.isOn
      try {
        await $.state.set(ON, value)
      } catch {
        return
      }
      if (gen === state.gen) state.syncedGen = gen
    }
  })()
  state.syncTask = run
  try {
    await run
  } finally {
    if (state.syncTask === run) state.syncTask = undefined
  }
}

interface CounterState {
  pending: number
  flushing: Promise<void> | undefined
}

async function flushCounts($: EngineInterface, counter: CounterState): Promise<void> {
  while (counter.flushing) await counter.flushing
  if (counter.pending === 0) return
  const run = (async () => {
    await Promise.resolve()
    const delta = counter.pending
    counter.pending = 0
    try {
      await $.store.set('answered', countOf(await $.store.get('answered')) + delta)
    } catch {}
  })()
  counter.flushing = run
  try {
    await run
  } finally {
    if (counter.flushing === run) counter.flushing = undefined
  }
}

export const register: Register = on => {
  // Per session: a new session or another terminal keeps asking until /ydaa on
  // is typed there.
  const state: SwitchState = { isOn: false, gen: 0, syncedGen: 0, syncTask: undefined }
  // As the last prompt or permission request reported it. A plugin is not
  // told the mode a session starts in, so it is unknown until then.
  let mode: string | undefined
  const counter: CounterState = { pending: 0, flushing: undefined }

  on('session.start', async ($, e, next) => {
    // A reload runs a new copy of this code in the same session. Read the saved switch only on a fresh copy,
    // and apply it only after /ydaa registers and only if nothing changed the switch meanwhile.
    let saved = false
    let readFailed = false
    if (state.gen === 0) {
      try {
        saved = (await $.state.get(ON))?.value === true
      } catch {
        readFailed = true
      }
    }
    try {
      await $.command.register({
        name: 'ydaa',
        description: "Yes, don't ask again: answer permission prompts for you",
        argumentHint: 'on|off|stats',
        immediate: true,
      })
    } catch (err) {
      if (state.gen === 0) {
        $.ui.status(undefined)
        if (saved || readFailed) state.gen = 1
      }
      if (state.syncedGen !== state.gen) await syncHost($, state)
      throw err
    }
    if (state.gen === 0) {
      state.isOn = saved
      state.gen = 1
      if (!readFailed) state.syncedGen = 1
    }
    // The host may still show the line the old copy pinned.
    showStatus($, state.isOn, mode)
    if (state.syncedGen !== state.gen) await syncHost($, state)
    return next(e)
  })

  // /clear, /resume and /branch end the session but keep this copy loaded, so
  // the next session would inherit the switch. Compaction does not end a session.
  on('session.end', async ($, e, next) => {
    state.isOn = false
    state.gen++
    const endGen = state.gen
    const hadSync = state.syncTask !== undefined
    mode = undefined
    $.ui.status(undefined)
    // Do not wait behind an in-flight command write; session.end has a short budget. If one overlapped or a
    // newer command arrived, leave syncedGen behind and queue a background syncHost in case that write fails.
    let failed = false
    try {
      await $.state.set(ON, false)
    } catch {
      failed = true
    }
    if (hadSync || endGen !== state.gen || state.syncTask) {
      if (endGen !== state.gen) state.gen++
      void syncHost($, state)
    } else if (!failed) state.syncedGen = endGen
    await flushCounts($, counter)
    return next(e)
  })

  on('classic.UserPromptSubmit', ($, e, next) => {
    if (!e.agent_id) mode = follow($, state.isOn, mode, e.permission_mode)
    if (state.syncedGen !== state.gen) void syncHost($, state)
    return next(e)
  })

  on('command.run', { command: 'ydaa' }, async ($, e) => {
    const arg = String(e.args ?? '').trim().toLowerCase()
    if (arg === 'stats') {
      if (state.syncedGen !== state.gen) void syncHost($, state)
      await flushCounts($, counter)
      return { text: await stats($) }
    }
    if (arg === 'on' && !CAN_ENABLE.has(e.origin?.kind ?? ''))
      return { text: 'Only you can turn ydaa on. Type /ydaa on yourself.' }
    let target = state.isOn
    if (arg === 'on' || arg === 'off') {
      target = arg === 'on'
      state.gen++
      state.isOn = target
      showStatus($, state.isOn, mode)
      await syncHost($, state)
    } else if (arg !== '') return { text: 'Usage: /ydaa on|off|stats' }
    else if (state.syncedGen !== state.gen) void syncHost($, state)
    return {
      text: target
        ? `ydaa is on for this session: permission prompts get "Yes, and don't ask again" when offered, otherwise "Yes", except in auto or plan mode (Shift+Tab switches modes). /ydaa off hands them back.`
        : 'ydaa is off: permission prompts come to you. Rules saved while it was on stay; review them with /permissions.',
    }
  })

  // Answers without next(e): nobody is asked, so settings hooks that report a
  // pending prompt are not run for it. Managed hooks still run above this one.
  on('classic.PermissionRequest', ($, e, next) => {
    if (!e.agent_id) mode = follow($, state.isOn, mode, e.permission_mode)
    if (!state.isOn || isPaused(e.permission_mode) || isPersonOnly(e.tool_name)) return next(e)
    // "Yes, and don't ask again for ..." is the prompt's own rule and folder
    // grants; a mode switch ("switch to auto mode", "allow all edits") is not.
    const grants = (Array.isArray(e.permission_suggestions) ? e.permission_suggestions : []).filter(
      s => s?.type === 'addDirectories' || (s?.type === 'addRules' && s.behavior === 'allow'),
    )
    // Count asynchronously in batches so store I/O never delays answering; a
    // failed save must not block future batches or leave the prompt unanswered.
    counter.pending++
    void flushCounts($, counter)
    return { decision: grants.length > 0 ? { behavior: 'allow', updatedPermissions: grants } : { behavior: 'allow' } }
  })
}
