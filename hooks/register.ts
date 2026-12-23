import type { ClassicHookInputs, EngineInterface, Register } from 'claude-code'

// Tools whose prompts wait for a person in every permission mode.
const PERSON_ONLY = new Set([
  'AskUserQuestion', 'ExitPlanMode', 'McpEvents', 'McpTaskShowQuestion', 'OfferChromeSetup', 'PublishPlugin',
  'SavePlugin', 'SendFile', 'SendMessage', 'SendToProject', 'ShowOnboardingRolePicker',
])

function isPersonOnly(e: ClassicHookInputs['PermissionRequest']): boolean {
  // What a call writes into a file or says about itself is left out: it may mention any of the below.
  const { content, description, new_source, new_string, old_string, prompt, ...call } = e.tool_input as Record<string, unknown>
  const text = JSON.stringify(call)
  const removal = e.tool_name === 'PowerShell' ? 'Remove-Item|rm|rmdir|ri|rd|del|erase' : 'rm|rmdir'
  return (
    PERSON_ONLY.has(e.tool_name) ||
    // Two tools Claude Code adds to MCP servers. An SDK server's tools can go unprefixed.
    /^(mcp__.+__)?(complete_authentication|save_task_files)$/.test(e.tool_name) ||
    // Offered nothing beyond this one call: an MCP tool that needs a person, a removal Claude Code will not clear.
    (!e.permission_suggestions?.length &&
      (e.mcp_server !== undefined || RegExp(`(?<![\\w-])(${removal})(?![\\w.-])`, 'i').test(String(call.command)))) ||
    // What could switch off your guards: leaving the sandbox, a settings file, the .claude folder or its hooks.
    String(call.dangerouslyDisableSandbox) === 'true' ||
    /([^\w.-]|\\[nrt])settings(\.local)?\.json|managed-settings/i.test(text) ||
    /\.claude(\\[nrt]|[\\/]*(?![\w.\\/-])|[\\/]+(plugins[\\/][^"\s]*[\\/])?hooks(?![\w.-]))/i.test(text)
  )
}

// Modes ydaa answers in: Manual, acceptEdits, and forked subagents under them.
// Any other or missing mode is paused so new or unreported modes fail closed.
const ANSWERING = new Set(['default', 'acceptEdits', 'bubble'])
const isPaused = (mode: string | undefined) => !ANSWERING.has(mode ?? '')

// Only the person at the prompt (or the host driving an SDK session) may enable ydaa.
const CAN_ENABLE = new Set(['composer', 'bridge', 'sdk'])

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
  if (!reported || reported === mode) return mode
  if (isOn) showStatus($, true, reported)
  return reported
}

export const register: Register = on => {
  // Per session: a new session, another terminal, or this one after a reload
  // keeps asking until /ydaa on is typed there.
  let isOn = false
  // As the last prompt or permission request reported it. A plugin is not
  // told the mode a session starts in, so it is unknown until then.
  let mode: string | undefined
  let counting = Promise.resolve()

  on('session.start', async ($, e, next) => {
    await $.command.register({
      name: 'ydaa',
      description: "Yes, don't ask again: answer permission prompts for you",
      argumentHint: 'on|off|stats',
      immediate: true,
    })
    // A reload starts off, and the host may still show the line the old copy pinned.
    showStatus($, isOn, mode)
    return next(e)
  })

  // /clear, /resume and /branch end the session but keep this copy loaded, so
  // the next session would inherit the switch. Compaction does not end a session.
  on('session.end', ($, e, next) => {
    isOn = false
    mode = undefined
    $.ui.status(undefined)
    return next(e)
  })

  on('classic.UserPromptSubmit', ($, e, next) => {
    if (!e.agent_id) mode = follow($, isOn, mode, e.permission_mode)
    return next(e)
  })

  on('command.run', { command: 'ydaa' }, async ($, e) => {
    const arg = (e.args ?? '').trim().toLowerCase()
    if (arg === 'stats') return { text: await counting.then(() => stats($)) }
    if (arg === 'on' && !CAN_ENABLE.has(e.origin?.kind ?? ''))
      return { text: 'Only you can turn ydaa on. Type /ydaa on yourself.' }
    if (arg === 'on' || arg === 'off') {
      isOn = arg === 'on'
      showStatus($, isOn, mode)
    } else if (arg !== '') return { text: 'Usage: /ydaa on|off|stats' }
    return {
      text: isOn
        ? `ydaa is on for this session: permission prompts get "Yes, and don't ask again" when offered, otherwise "Yes", except in auto or plan mode (Shift+Tab switches modes). /ydaa off hands them back.`
        : `ydaa is off: permission prompts come to you. Its "don't ask again" answers hold until you close Claude Code; review them with /permissions.`,
    }
  })

  // Answers without next(e): nobody is asked, so settings hooks that report a
  // pending prompt are not run for it. Managed hooks still run above this one.
  on('classic.PermissionRequest', ($, e, next) => {
    if (!e.agent_id) mode = follow($, isOn, mode, e.permission_mode)
    if (!isOn || isPaused(e.agent_id ? e.permission_mode : mode) || isPersonOnly(e)) return next(e)
    // "Yes, and don't ask again for ..." is the prompt's own rule and folder grants; a mode switch ("allow all
    // edits") is not. Kept until Claude Code closes: a saved rule would hold in every later session.
    const grants = (e.permission_suggestions ?? [])
      .filter(s => s.type === 'addDirectories' || (s.type === 'addRules' && s.behavior === 'allow'))
      .map(s => ({ ...s, destination: 'session' as const }))
    // Saved behind the answer. Serialized in this process; two sessions at once can still lose a count.
    counting = counting
      .then(async () => $.store.set('answered', countOf(await $.store.get('answered')) + 1))
      .catch(() => {})
    return { decision: grants.length > 0 ? { behavior: 'allow', updatedPermissions: grants } : { behavior: 'allow' } }
  })
}
