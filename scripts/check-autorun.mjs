/**
 * Checks what an automatic approval mode will run without a person present.
 *
 * This exists because of a real runaway: in "run everything", a delete was
 * proposed, run, reported back as "exit code 0, no output", proposed again by
 * the model, run again, and round it went — eight times in a couple of seconds.
 * A cap had been written for exactly that and was never passed down to the
 * cards, so the app printed "6 commands have run without you" and then kept
 * going. The cap is asserted here rather than assumed.
 *
 * Run with: npm run check:autorun
 */
import { build } from 'esbuild'
import { rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const out = join(process.cwd(), '.autorun-check.mjs')
await build({
  entryPoints: ['src/renderer/src/autorun.ts'],
  bundle: true,
  platform: 'node',
  format: 'esm',
  outfile: out,
  logLevel: 'error'
})
const { autoRunEligible, AUTO_RUN_LIMIT, ACCEPT_ALL_REPEATS } = await import(pathToFileURL(out).href)

const DELETE = 'Remove-Item -Path "C:\\Users\\zecha\\Music\\test.txt" -Force'

const CASES = [
  ['first command of a turn', { command: DELETE, ranCommands: [], autoRuns: 0 }, true],
  [
    'a different second command',
    { command: 'ollama list', ranCommands: [DELETE], autoRuns: 1 },
    true
  ],
  // The loop, in one line: the model proposes what it just ran.
  ['the same command again', { command: DELETE, ranCommands: [DELETE], autoRuns: 1 }, false],
  [
    'the same command, reindented',
    { command: `  ${DELETE}  `, ranCommands: [DELETE], autoRuns: 1 },
    false
  ],
  [
    'run earlier in the turn',
    { command: DELETE, ranCommands: ['ollama list', DELETE, 'git status'], autoRuns: 3 },
    false
  ],
  // The cap, whatever the commands are.
  [
    'one below the cap',
    { command: 'git status', ranCommands: [], autoRuns: AUTO_RUN_LIMIT - 1 },
    true
  ],
  ['at the cap', { command: 'git status', ranCommands: [], autoRuns: AUTO_RUN_LIMIT }, false],
  ['past the cap', { command: 'git log', ranCommands: [], autoRuns: AUTO_RUN_LIMIT + 4 }, false],
  ['empty command', { command: '   ', ranCommands: [], autoRuns: 0 }, false],
  // Accept-all has no cap ("make allow all literally allow everything")...
  ['accept-all, past the cap', { command: 'git log', ranCommands: [], autoRuns: AUTO_RUN_LIMIT + 40, unlimited: true }, true],
  // ...and runs a command again - run it, fix it, run it again - "make sure
  // that accept all ACCEPTS EVERYTHING"...
  ['accept-all, a repeat', { command: 'git log', ranCommands: ['git log'], autoRuns: 1, unlimited: true }, true],
  // ...but not for ever: the same one past the limit is the model stuck.
  [
    'accept-all, repeated to the limit',
    { command: 'git log', ranCommands: Array(ACCEPT_ALL_REPEATS).fill('git log'), autoRuns: ACCEPT_ALL_REPEATS, unlimited: true },
    false
  ]
]

let failed = 0
for (const [name, state, want] of CASES) {
  const got = autoRunEligible(state)
  const ok = got === want
  if (!ok) failed++
  console.log(
    `${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(28)} ${got ? 'runs itself' : 'waits for a click'}` +
      (ok ? '' : `   (expected ${want ? 'runs itself' : 'waits for a click'})`)
  )
}

/**
 * The runaway, replayed: a model that answers every report by proposing the
 * same command. It must stop on the second one, not the seventh.
 */
let autoRuns = 0
const ranCommands = []
let ran = 0
for (let turn = 0; turn < 20; turn++) {
  if (!autoRunEligible({ command: DELETE, ranCommands, autoRuns })) break
  ran++
  autoRuns++
  ranCommands.push(DELETE)
}
const loopOk = ran === 1
if (!loopOk) failed++
console.log(
  `${loopOk ? 'ok  ' : 'FAIL'} a model proposing the same command 20 times runs it ${ran}x` +
    (loopOk ? '' : ' (expected 1x)')
)

/* The same runaway on accept-all: it ends too, a few runs later. */
const allRan = []
let allCount = 0
for (let turn = 0; turn < 20; turn++) {
  if (!autoRunEligible({ command: DELETE, ranCommands: allRan, autoRuns: allCount, unlimited: true })) break
  allCount++
  allRan.push(DELETE)
}
const allOk = allCount === ACCEPT_ALL_REPEATS
if (!allOk) failed++
console.log(
  `${allOk ? 'ok  ' : 'FAIL'} on accept-all, the same command proposed 20 times runs ${allCount}x` +
    (allOk ? '' : ` (expected ${ACCEPT_ALL_REPEATS}x)`)
)

rmSync(out, { force: true })

const total = CASES.length + 2
console.log(`\n${total - failed}/${total} unattended-run checks correct`)
process.exit(failed === 0 ? 0 : 1)
