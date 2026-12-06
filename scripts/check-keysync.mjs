/**
 * API keys between paired devices (@shared/keysync, main/keys.ts): "allow
 * devices to sync keys, because for some reason I lost 2 keys".
 * The two-device exchange itself is in check-lansync.mjs.
 *
 * Run with: node scripts/check-keysync.mjs
 */
import { build } from 'esbuild'
import { createHash } from 'node:crypto'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(66)} ${String(JSON.stringify(got)).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
const out = join(process.cwd(), '.keysync-check.mjs')
await build({ entryPoints: ['src/shared/keysync.ts'], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error' })
const K = await import(pathToFileURL(out).href)
rmSync(out, { force: true })

const h = (k) => createHash('sha256').update(`wumpy key ${k}`).digest('hex')
const valid = (p, k) => p === 'nvidia' && k.startsWith('nvapi-')
const a = 'nvapi-' + 'a'.repeat(30)
const b = 'nvapi-' + 'b'.repeat(30)
const c = 'nvapi-' + 'c'.repeat(30)

let m = K.mergeKeySets({ keys: { nvidia: [a] }, marks: {} }, { keys: { nvidia: [b, a, c] }, marks: {} }, h, valid)
check('a union: what either has, both have, this one\'s order first', m.set.keys.nvidia, [a, b, c])
check('counted', [m.added, m.removed], [2, 0])

m = K.mergeKeySets({ keys: { nvidia: [a, b] }, marks: {} }, { keys: { nvidia: [a] }, marks: { [h(b)]: { at: 10, gone: true } } }, h, valid)
check('a key taken out by hand there goes here', [m.set.keys.nvidia, m.removed], [[a], 1])

m = K.mergeKeySets({ keys: { nvidia: [a, b] }, marks: { [h(b)]: { at: 20, gone: false } } }, { keys: { nvidia: [a] }, marks: { [h(b)]: { at: 10, gone: true } } }, h, valid)
check('added back since: the newer word wins, it stays', m.set.keys.nvidia, [a, b])
check('and the mark that wins is kept for both', m.set.marks[h(b)], { at: 20, gone: false })

m = K.mergeKeySets({ keys: {}, marks: { [h(c)]: { at: 5, gone: true } } }, { keys: { nvidia: [c] }, marks: {} }, h, valid)
check('one dropped here is not taken back from a device that still has it', m.set.keys.nvidia, undefined)

m = K.mergeKeySets({ keys: {}, marks: {} }, { keys: { nvidia: ['sk-wrong-shape-xxxxxxxxxxxx'], google: [a] }, marks: {} }, h, valid)
check('wrong shape or provider: ignored', m.set.keys, {})

const read = K.readKeySet({ keys: { nvidia: [a, a, 'has space in it xxxxxxxx', 7, 'short'] }, marks: { nothex: { at: 1, gone: true }, [h(a)]: { at: 'x', gone: true }, [h(b)]: { at: 3, gone: false } } })
check('readKeySet keeps only well-formed keys, once', read.keys.nvidia, [a])
check('and well-formed marks', Object.keys(read.marks), [h(b)])
check('readKeySet of junk is empty', K.readKeySet('junk'), { keys: {}, marks: {} })

check('marksFor: a drop and an add, by hash', K.marksFor({ nvidia: [a, b] }, { nvidia: [a, c] }, h, 99), { [h(b)]: { at: 99, gone: true }, [h(c)]: { at: 99, gone: false } })
const fp = K.keysFingerprint({ keys: { nvidia: [a] }, marks: {} }, h)
check('the fingerprint holds no key', fp.includes('nvapi'), false)
check('and changes when a key does', fp === K.keysFingerprint({ keys: { nvidia: [a, b] }, marks: {} }, h), false)

const keys = readFileSync('src/main/keys.ts', 'utf8')
const lan = readFileSync('src/main/lansync.ts', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
const gist = readFileSync('src/main/skillsync.ts', 'utf8')
check('every change by hand is marked (set, add, clear, drop)', (keys.match(/this\.mark\(before\)/g) ?? []).length, 4)
check('marks are hashes, never keys', /keyHash, Date\.now\(\)\)/.test(keys) && /export function keyHash[\s\S]{0,120}createHash\('sha256'\)/.test(keys), true)
check('keys go only after the pairing is proved and the line sealed', lan.indexOf("t: 'keys', set: mine") > lan.indexOf('wire.seal('), true)
check('never to GitHub', /syncSet|keys\.secrets|KeyStore/.test(gist), false)
check('only where keys are stored encrypted, and while sharing is on', /settings\.get\('shareKeys'\) !== false && keys\.available\(\)/.test(main), true)
check('a key from the other device must be the shape of its provider', /valid: \(provider, key\) =>\s+isProviderId\(provider\) && !PROVIDERS\[provider\]\.keyless && looksLikeKey\(provider, key\)\.ok/.test(main), true)

console.log(failed ? `\n${failed} key sync checks FAILED` : '\nall key sync checks pass')
process.exit(failed ? 1 : 0)
