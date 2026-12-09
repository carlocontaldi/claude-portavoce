import { expect, mock, test } from 'claude-code/testing'

const REQUIRED = { notify_email: 'me@example.com', ntfy_token: 'tk_fake' }

const slash = (args: string) => ({
  command: 'portavoce',
  args,
  origin: { kind: 'composer' },
  uuid: 'u1',
}) as const

// The engine beneath the plugin: a command registry and the script, answering with what it was asked and the env it got.
const world = (on: Parameters<typeof mock.clock>[0]) => {
  const runs: { argv: readonly string[]; env?: Record<string, string>; stdin?: string }[] = []
  const python = { hasPython3: true, hasPython: true }
  on('command.register', () => ({ value: { command: 'portavoce' } }))
  on('session.start', (_, e) => ({ cwd: e.cwd }))
  on('classic.StopFailure', () => ({}))
  on('process.run', (_, e) => {
    const script = e.argv.findIndex(arg => arg.endsWith('.py'))
    if (script < 0) {
      const isMissing = (e.argv[0] === 'python3' && !python.hasPython3) || (e.argv[0] === 'python' && !python.hasPython)
      const exitCode = isMissing ? 127 : 0
      return { value: { exitCode, stdout: '', stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
    }
    runs.push({ argv: e.argv, env: e.init?.env, stdin: e.init?.stdin })
    const stdout = `ran ${e.argv.slice(script + 1).join(' ')}\n`
    return { value: { exitCode: 0, stdout, stderr: '', isStdoutTruncated: false, isStderrTruncated: false } }
  })
  return { runs, python }
}

test('/portavoce topic, topic new and test run the script and show what it says', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  expect((await $.command.run(slash('topic'))).text).toBe('ran topic')
  expect((await $.command.run(slash('topic new'))).text).toBe('ran topic new')
  expect((await $.command.run(slash('  test '))).text).toBe('ran test')
  expect(runs.map(run => run.argv.slice(2))).toEqual([['topic'], ['topic', 'new'], ['test']])
  expect(runs[0]?.argv[1]).toMatch(/hooks\/limit_restore_notify\.py$/)
})

test('the script runs under python3 when it runs', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('topic'))
  expect(runs.map(run => run.argv[0])).toEqual(['python3'])
})

test('the script runs under python when python3 does not', { options: REQUIRED }, async ($, on) => {
  const { runs, python } = world(on)
  python.hasPython3 = false
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('topic'))
  await $.command.run(slash('test'))
  expect(runs.map(run => run.argv[0])).toEqual(['python', 'python'])
})

test('the script runs under py -3 when neither python3 nor python does', { options: REQUIRED }, async ($, on) => {
  const { runs, python } = world(on)
  python.hasPython3 = false
  python.hasPython = false
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('topic'))
  expect(runs.map(run => run.argv.slice(0, 2))).toEqual([['py', '-3']])
  expect(runs[0]?.argv[2]).toMatch(/hooks\/limit_restore_notify\.py$/)
})

test('/portavoce with anything else says how to use it and runs nothing', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  expect((await $.command.run(slash(''))).text).toBe('Use /portavoce topic, /portavoce topic new or /portavoce test.')
  expect((await $.command.run(slash('topic now'))).text).toBe('Use /portavoce topic, /portavoce topic new or /portavoce test.')
  expect(runs).toEqual([])
})

test('an unset topic option sends the script no topic variable, only what is set and the parrot default', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('topic'))
  expect(runs[0]?.env).toEqual({
    CLAUDE_PLUGIN_OPTION_NOTIFY_EMAIL: 'me@example.com',
    CLAUDE_PLUGIN_OPTION_NTFY_TOKEN: 'tk_fake',
    CLAUDE_PLUGIN_OPTION_SHOW_PARROT: 'true',
  })
})

test('the parrot option reaches the script', { options: { ...REQUIRED, show_parrot: false } }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('test'))
  expect(runs[0]?.env?.CLAUDE_PLUGIN_OPTION_SHOW_PARROT).toBe('false')
})

test('a topic set in the options reaches the script', { options: { ...REQUIRED, ntfy_topic: ' my-topic ' } }, async ($, on) => {
  const { runs } = world(on)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await $.command.run(slash('topic'))
  expect(runs[0]?.env).toEqual({
    CLAUDE_PLUGIN_OPTION_NOTIFY_EMAIL: 'me@example.com',
    CLAUDE_PLUGIN_OPTION_NTFY_TOPIC: 'my-topic',
    CLAUDE_PLUGIN_OPTION_NTFY_TOKEN: 'tk_fake',
    CLAUDE_PLUGIN_OPTION_SHOW_PARROT: 'true',
  })
})

test('a rate-limit stop runs the script with the hook input on its stdin and every option set', { options: { ...REQUIRED, delay_seconds: '30' } }, async ($, on) => {
  const { runs } = world(on)
  await $.classic.StopFailure({ error: 'rate_limit', session_id: 's1', transcript_path: '/t.jsonl' })

  const [run] = runs
  expect(runs).toHaveLength(1)
  expect(run?.argv.slice(2)).toEqual([])
  expect(run?.argv[1]).toMatch(/hooks\/limit_restore_notify\.py$/)
  expect(JSON.parse(run?.stdin ?? '{}')).toMatchObject({ error: 'rate_limit', session_id: 's1', transcript_path: '/t.jsonl' })
  expect(run?.env).toMatchObject({ CLAUDE_PLUGIN_OPTION_NOTIFY_EMAIL: 'me@example.com', CLAUDE_PLUGIN_OPTION_DELAY_SECONDS: '30' })
})

test('a stop that is no rate limit runs nothing', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  await $.classic.StopFailure({ error: 'overloaded', session_id: 's1', transcript_path: '/t.jsonl' })
  expect(runs).toEqual([])
})

test('a script that cannot run does not stop the session', { options: REQUIRED }, async ($, on) => {
  on('classic.StopFailure', () => ({}))
  on('process.run', () => {
    throw new Error('no such file')
  })
  await $.classic.StopFailure({ error: 'rate_limit', session_id: 's1', transcript_path: '/t.jsonl' })
})

// Timelord's marker for this session, and the engine calls the mod reads it with.
const lastCallWorld = (on: Parameters<typeof mock.clock>[0], marker: Record<string, unknown> | undefined) => {
  const nowMs = Date.parse('2027-01-15T08:00:00.000Z')
  const path = '/home/t/.claude/last-call/sess-1.json'
  on('session.id', () => ({ value: 'sess-1' }))
  on('env.get', (_, e) => ({ value: e.name === 'HOME' ? '/home/t' : undefined }))
  on('clock.now', () => ({ value: nowMs }))
  on('fs.exists', (_, e) => ({ value: marker !== undefined && e.path === path }))
  on('fs.read', () => ({ value: JSON.stringify(marker) }))
  on('turn.complete', (_, e) => ({ text: e.answer }))
}
const AUTOMATIC = { kind: 'five_hour', resetsAt: '2027-01-15T10:00:00.000Z', notedAt: 1, choice: 'leave', isRing: false }
const turnEnds = async ($: Parameters<Parameters<typeof test>[1]>[0], agentId?: string) => {
  await $.turn.complete({ turnId: 't1', reason: 'answer', answer: 'done', durationMs: 5, isAborted: false, agentId })
  await new Promise(resolve => setTimeout(resolve, 10)) // the mod does not hold the turn for it
}

test('a turn that ends after an automatic Last call has the script watch its reset, once', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  lastCallWorld(on, AUTOMATIC)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await turnEnds($)
  await turnEnds($)

  expect(runs.map(run => run.argv.slice(2))).toEqual([['lastcall', 'sess-1']])
  expect(runs[0]?.env).toMatchObject({ CLAUDE_PLUGIN_OPTION_NOTIFY_EMAIL: 'me@example.com' })
})

test('a Ring, an older marker, a reset already past or a subagent turn run nothing', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  const marker: Record<string, unknown> = { ...AUTOMATIC, isRing: true }
  lastCallWorld(on, marker)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })

  await turnEnds($)
  Object.assign(marker, { isRing: undefined, notedAt: 4 })
  await turnEnds($)
  Object.assign(marker, { isRing: false, resetsAt: '2027-01-15T07:00:00.000Z', notedAt: 2 })
  await turnEnds($)
  Object.assign(marker, { resetsAt: AUTOMATIC.resetsAt, notedAt: 3 })
  await turnEnds($, 'sub-1')

  expect(runs).toEqual([])
})

test('a session with no Last call runs nothing at the end of a turn', { options: REQUIRED }, async ($, on) => {
  const { runs } = world(on)
  lastCallWorld(on, undefined)
  await $.session.start({ cwd: '/', surface: 'vscode', isInteractive: true })
  await turnEnds($)
  expect(runs).toEqual([])
})
