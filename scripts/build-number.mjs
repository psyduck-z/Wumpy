/**
 * The version a Linux build calls itself: "why is it 0.1.0 from 0.1.134".
 *
 * Windows builds are numbered by GitHub (0.1.<run number>, see
 * .github/workflows/windows.yml); a build made here had no number and said
 * 0.1.0, the placeholder in package.json. Now it takes the number of the
 * Windows build of the same commit, so the two say the same thing. A commit
 * not pushed yet, or changes not committed, is the newest number with
 * "-local" after it. No `gh`, or offline: the placeholder, as before.
 *
 * Prints the version; package.json's package:linux passes it to electron-builder.
 */
import { execFileSync } from 'node:child_process'

const fallback = '0.1.0'
function run(cmd, args) {
  try {
    return execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'], timeout: 15_000 }).trim()
  } catch {
    return ''
  }
}

const head = run('git', ['rev-parse', 'HEAD'])
const dirty = run('git', ['status', '--porcelain', '--untracked-files=no']) !== ''
const exact = head && !dirty ? run('gh', ['run', 'list', '--workflow', 'windows.yml', '--commit', head, '--limit', '1', '--json', 'number', '-q', '.[0].number']) : ''
if (/^\d+$/.test(exact)) {
  console.log(`0.1.${exact}`)
} else {
  const latest = run('gh', ['run', 'list', '--workflow', 'windows.yml', '--limit', '1', '--json', 'number', '-q', '.[0].number'])
  console.log(/^\d+$/.test(latest) ? `0.1.${latest}-local` : fallback)
}
