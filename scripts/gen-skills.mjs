/**
 * skills/<name>/SKILL.md -> src/shared/builtinskills.ts
 *
 * "Keep them in like .md files." The skills Wumpy ships with are written
 * and edited as the SKILL.md files they become in the user's skills folder,
 * one folder each under skills/. The app still imports them as a module -
 * every bundler that builds or checks this project already reads
 * TypeScript, and none of them needs teaching to read a .md - so this writes
 * that module from the files. Run by `npm run typecheck` and before every
 * build, so the two cannot drift apart.
 *
 * `--check` writes nothing and fails if the module is out of date.
 */
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const DIR = 'skills'
const OUT = 'src/shared/builtinskills.ts'

const names = readdirSync(DIR)
  .filter((n) => existsSync(join(DIR, n, 'SKILL.md')))
  .sort()

const entries = names.map((name) => {
  const text = readFileSync(join(DIR, name, 'SKILL.md'), 'utf8').replace(/\r\n/g, '\n')
  const declared = /^---\n[\s\S]*?^name:\s*(.+)$/m.exec(text)?.[1]?.trim()
  if (declared !== name) {
    console.error(`skills/${name}/SKILL.md says name: ${declared ?? '(none)'} - the folder and the name must match`)
    process.exit(1)
  }
  return `  ${JSON.stringify(name)}: ${JSON.stringify(text)}`
})

const module = `/**
 * The skills Wumpy ships with. GENERATED from skills/<name>/SKILL.md by
 * scripts/gen-skills.mjs - edit those files, not this one.
 *
 * Each is copied into the user's skills folder the first time Wumpy finds it
 * missing (main/skills.ts), so it is a file like any other: read it, change
 * it, delete it. A changed one is left alone; one still as shipped is
 * brought up to date when Wumpy's own copy changes, and removed when Wumpy
 * stops shipping it; a deleted one stays deleted.
 */
export const BUILTIN_SKILLS: Record<string, string> = {
${entries.join(',\n')}
}

/**
 * Skills Wumpy used to ship and does not any more. A copy still exactly as
 * shipped is removed from the folder; one the user changed is theirs and
 * stays.
 */
export const RETIRED_SKILLS: readonly string[] = ${JSON.stringify(JSON.parse(readFileSync(join(DIR, 'retired.json'), 'utf8')))}
`

const now = existsSync(OUT) ? readFileSync(OUT, 'utf8').replace(/\r\n/g, '\n') : ''
if (process.argv.includes('--check')) {
  if (now !== module) {
    console.error(`${OUT} is out of date: run node scripts/gen-skills.mjs`)
    process.exit(1)
  }
  console.log(`${names.length} shipped skills, module up to date`)
} else {
  if (now !== module) writeFileSync(OUT, module)
  console.log(`${names.length} shipped skills -> ${OUT}`)
}
