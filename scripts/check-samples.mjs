/**
 * Samples saved for a skill (/sample grade A* with the essay attached), a
 * skill's own temperature (humanize answers at 1, not 0.4), and files sent
 * with a skill command reaching the model. See @shared/samples,
 * main/samples.ts, @shared/skills skillTemperature and App.tsx runCommand.
 *
 * Run with: node scripts/check-samples.mjs
 */
import { build } from 'esbuild'
import { mkdtempSync, readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(64)} ${String(JSON.stringify(got)).slice(0, 80)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const S = await load('src/shared/samples.ts', 'samples-pure')
const K = await load('src/shared/skills.ts', 'samples-skills')
const M = await load('src/main/samples.ts', 'samples-store')
const C = await load('src/renderer/src/commands.ts', 'samples-commands')

/* -------------------------------------------------------------- reading */
check('/sample grade A*, AQA English', S.readSampleArg('grade A*, AQA English'), { skill: 'grade', note: 'A*, AQA English', body: '' })
check('the work pasted under the first line', S.readSampleArg('grade C\nThe essay goes here.'), { skill: 'grade', note: 'C', body: 'The essay goes here.' })
const long = 'x '.repeat(200)
check('one long line after a colon is the sample', S.readSampleArg(`humanize mine: ${long}`).note, 'mine')
check('a skill named with its slash', S.readSampleArg('/grade B').skill, 'grade')
check('/sample with nothing', C.parseCommand('/samples'), { kind: 'sample', what: 'list', arg: '' })
check('/samples grade lists them (no work given)', C.parseCommand('/sample grade A*'), { kind: 'sample', what: 'add', arg: 'grade A*' })
check('/samples remove grade 2', C.parseCommand('/samples remove grade 2'), { kind: 'sample', what: 'remove', arg: 'grade 2' })
check('/samples clear grade', C.parseCommand('/samples clear grade'), { kind: 'sample', what: 'remove', arg: 'grade' })

/* -------------------------------------------------------------- choosing */
const at = (n) => 1_700_000_000_000 + n
const all = [
  { id: '1', skill: 'grade', note: 'A*, Macbeth essay', text: 'Macbeth ambition Lady Macbeth guilt tragedy '.repeat(20), createdAt: at(1) },
  { id: '2', skill: 'grade', note: 'C, physics lab report', text: 'pendulum period length gravity measurement '.repeat(20), createdAt: at(2) },
  { id: '3', skill: 'grade', note: 'B, Macbeth', text: 'Macbeth witches prophecy ambition '.repeat(20), createdAt: at(3) },
  { id: '4', skill: 'grade', note: 'D, history', text: 'treaty war empire '.repeat(20), createdAt: at(4) },
  { id: '5', skill: 'humanize', note: 'my writing', text: 'honestly i just think '.repeat(20), createdAt: at(5) }
]
check('a Macbeth essay gets the Macbeth samples first', S.pickSamples(all, 'grade', 'grade my essay on ambition in Macbeth').map((s) => s.id), ['1', '3', '4'])
check('only that skill’s samples', S.pickSamples(all, 'humanize', 'anything').map((s) => s.id), ['5'])
check('none saved, nothing sent', S.pickSamples(all, 'eli5', 'x'), [])
const block = S.samplesBlock(S.pickSamples(all, 'grade', 'Macbeth essay'), 'grade')
check('the block says what each one got', /Sample 1 — A\*, Macbeth essay/.test(block) && /Sample 2 — B, Macbeth/.test(block), true)
check('and stays inside the budget', block.length < S.SAMPLES_PROMPT_CHARS + 1200, true)
const cut = S.cutSample('start '.repeat(2000) + 'COMMENTS: good analysis', 1000)
check('a long one keeps its start and its end', cut.startsWith('start') && cut.endsWith('COMMENTS: good analysis') && cut.length <= 1100, true)

/* ---------------------------------------------------------------- store */
{
  const dir = mkdtempSync(join(tmpdir(), 'wumpy-samples-'))
  const store = new M.SampleStore(dir)
  check('nothing to keep is refused', 'error' in store.add('grade', 'A', 'short'), true)
  check('kept', 'id' in store.add('grade', 'A*', 'An essay about Macbeth and ambition, long enough to keep.', 'macbeth.docx'), true)
  store.add('grade', 'C', 'Another essay, weaker, about the witches in Macbeth.')
  check('it survives a restart', new M.SampleStore(dir).all('grade').map((s) => s.note), ['A*', 'C'])
  check('the run carries it', /Sample \d — A\*/.test(store.forRun('grade', 'macbeth')), true)
  check('remove the 2nd', store.remove('grade', '2'), 1)
  check('clear the rest', store.remove('grade', 'all'), 1)
  check('and a skill with none adds nothing', store.forRun('grade', 'macbeth'), '')
  rmSync(dir, { recursive: true, force: true })
}

/* ---------------------------------------------------------- temperature */
const humanize = K.parseSkill('humanize', readFileSync('skills/humanize/SKILL.md', 'utf8'))
const grill = K.parseSkill('grill', readFileSync('skills/grill/SKILL.md', 'utf8'))
check('humanize sets its own temperature', humanize.temperature, 1)
check('and it is written back to the file', /temperature: 1/.test(K.skillFile(humanize)), true)
const skills = [humanize, grill]
check('a /humanize run is answered at 1', K.skillTemperature(skills, [K.skillPrompt(humanize, 'some text')]), 1)
check('so is "humanize this"', K.skillTemperature(skills, ['humanize this: we leverage synergy']), 1)
check('and the follow-up after it', K.skillTemperature(skills, ['humanize this: x', 'make it more casual']), 1)
check('but not three questions later', K.skillTemperature(skills, ['humanize this: x', 'thanks', 'what is the time', 'and the weather']), undefined)
check('a skill without one leaves the default', K.skillTemperature(skills, [K.skillPrompt(grill, 'my plan')]), undefined)

/* ------------------------------------------------ the placeholder escape */
check('$ARGUMENTS is filled in', K.fillArguments('Do: $ARGUMENTS', 'x'), 'Do: x')
check('\\$ARGUMENTS is left as the word', K.fillArguments('put it where \\$ARGUMENTS goes: $ARGUMENTS', 'notes'), 'put it where $ARGUMENTS goes: notes')
const creator = K.parseSkill('skill-creator', readFileSync('skills/skill-creator/SKILL.md', 'utf8'))
const made = K.skillPrompt(creator, 'turn my notes into a status update')
check('skill-creator names the placeholder without filling it', (made.match(/turn my notes into a status update/g) ?? []).length, 1)
check('and still says $ARGUMENTS where it means the word', /what to do with \$ARGUMENTS;/.test(made), true)
check('delete-file proves it is gone with a command that succeeds', /test ! -e "<full path>" && echo "gone"/.test(readFileSync('skills/delete-file/SKILL.md', 'utf8')), true)

const email = readFileSync('skills/email/SKILL.md', 'utf8')
check('email opens Gmail compose filled in, not by clicking Compose', /view=cm&fs=1/.test(email) && !/press "Compose"/.test(email), true)
check('and sends only with a key, once they say so', /Send ONLY when they said send/.test(email) && /key ctrl\+Return/.test(email), true)

/* --------------------------------------------------------------- wiring */
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
check('a command is run with the files sent with it', (app.match(/runCommand\((?:command|action), text, images\)/g) ?? []).length, 2)
check('a skill command sends them', /chat\.send\(kept \? `\$\{prompt\}\$\{NEWLINE\}\$\{NEWLINE\}\$\{kept\}` : prompt, shown, files\)/.test(app), true)
check('one that cannot use them says so', /does not take files/.test(app), true)
check('the turn is sampled at the skill’s temperature', /options: turnOptions\(assistant, req\.messages\)/.test(main), true)
check('"grade my essay" brings the samples too', /skills\s*\.triggeredBy\(/.test(main), true)
check('the grade skill uses them', /marked samples are given below/.test(readFileSync('skills/grade/SKILL.md', 'utf8')), true)

console.log(failed ? `\n${failed} sample checks FAILED` : '\nall sample checks pass')
process.exit(failed ? 1 : 0)
