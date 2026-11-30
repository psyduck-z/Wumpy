/**
 * "in settings, allow me to add image preference and style of talking" and
 * "only draw what I tell you to draw". See @shared/style.
 *
 * Run with: node scripts/check-style.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(62)} ${JSON.stringify(got).slice(0, 90)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const S = await load('src/shared/style.ts', 'style')
const A = await load('src/shared/assistant.ts', 'style-prompt')
const D = await load('src/shared/defaults.ts', 'style-defaults')
const Y = await load('src/shared/settingsync.ts', 'style-sync')

check('nothing set, nothing sent', S.styleFacts('', ''), [])
check('a talking style is sent in their words, over the tone', S.styleFacts('short and direct', '')[0].includes('"short and direct"') && /wins over the tone/.test(S.styleFacts('short and direct', '')[0]), true)
check('a picture style is put in every picture', /every wumpy-image line/.test(S.styleFacts('', 'simple, flat')[0]), true)
check('a style is tidied and kept short', S.cleanStyle('  simple \n\n flat  ' + 'x'.repeat(400)).length, S.STYLE_MAX)
check('not a string is nothing', S.cleanStyle(42), '')
check('/image gets the style added', S.withImageStyle('a pig', 'simple, flat colours'), 'a pig, simple, flat colours')
check('but not twice', S.withImageStyle('a pig, simple, flat colours', 'simple, flat colours'), 'a pig, simple, flat colours')
check('and not when none is set', S.withImageStyle('a pig', ''), 'a pig')
check('both start empty', [D.DEFAULT_SETTINGS.talkStyle, D.DEFAULT_SETTINGS.imageStyle], ['', ''])
check('both follow them to their other devices', ['talkStyle', 'imageStyle'].every((k) => Y.SHARED_KEYS.includes(k)), true)

const pic = A.shellFor(['picture'])
check('a picture is only what they asked for', /ONLY what they asked for/.test(pic) && /Add NOTHING they did not name/.test(pic), true)
check('the example is plain', /```wumpy-image\na pig, plain white background\n```/.test(pic), true)
check('no scenery made up: a barn when they ask for one', /A barn comes when they ask for a barn/.test(pic.replace(/\s+/g, ' ')), true)

const main = readFileSync('src/main/index.ts', 'utf8')
const tab = readFileSync('src/renderer/src/components/SettingsTab.tsx', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
check('every turn carries them', /\.\.\.styleFacts\(settings\.get\('talkStyle'\), settings\.get\('imageStyle'\)\)/.test(main), true)
check('Settings has both', /what="How Wumpy talks to you"/.test(tab) && /what="Picture style"/.test(tab), true)
check('a typed /image uses the picture style', /withImageStyle\(readPrompt\(action\.prompt\), style\)/.test(app), true)
const skill = readFileSync('skills/image-gen/SKILL.md', 'utf8')
check('the skill says the same', /Only what they asked for/.test(skill) && /not a pig in a farmyard/.test(skill), true)

console.log(failed ? `\n${failed} style check(s) FAILED` : '\nall style checks pass')
process.exit(failed ? 1 : 0)
