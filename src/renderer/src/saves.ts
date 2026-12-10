import { pageIn } from '@shared/extract'
import { savesIn } from '@shared/kept'
import { setSkillCommands } from './commands'

/**
 * Saves what a finished answer asked to be kept - a line for their notes, a
 * skill made, changed or removed (see @shared/kept) - and says each one in
 * the transcript, so nothing is kept behind their back and a wrong one can
 * be undone: `/remember clear`, or the file in the skills folder.
 */
export async function keepSaves(text: string, note: (content: string, error?: boolean) => void, incognito = false): Promise<void> {
  if (!text.includes('<')) return
  const { remember, forget, skills } = savesIn(text)
  /* An incognito chat leaves memory as it found it: see App.tsx. */
  if (incognito && (remember.length || forget.length)) {
    note('Not saved to memory: this is an incognito chat. Leave it (the mask, top right) and say it again to keep it.')
  }
  for (const words of incognito ? [] : forget) {
    const r = await window.wumpy.context.forget(words).catch(() => null)
    if (!r?.ok) {
      note(`Couldn't change your memory${r?.why ? `: ${r.why}` : '.'}`, true)
      continue
    }
    note(r.removed.length ? `Forgotten: ${r.removed.map((l) => `“${l}”`).join(', ')}` : `Nothing in your memory mentioned “${words}”.`)
  }
  for (const fact of incognito ? [] : remember) {
    const r = await window.wumpy.context.set(fact, true).catch(() => null)
    if (!r?.ok) {
      note(`Couldn't save that to your memory${r?.why ? `: ${r.why}` : '.'}`, true)
      continue
    }
    /* Already kept: a model that repeats every earlier <remember> tag in each
       answer made "Saved to memory: ABJW23" appear three times for one code. */
    if (r.already) continue
    note(
      `Saved to memory: “${fact}”` +
        (r.truncated ? ' — it is now longer than what each chat is sent, so the end is cut off. Trim it in Settings → Memory.' : '')
    )
  }
  /* A rebuild's page (see @shared/extract replicaSkill) comes in the same
     answer as its skill; main keeps it only for a skill made as a rebuild. */
  const page = skills.length ? pageIn(text) : ''
  for (const skill of skills) {
    const r = await window.wumpy.skills.save(page ? { ...skill, page } : skill).catch(() => null)
    if (!r?.ok) {
      note(`Couldn't save the skill “${skill.name}”${r?.why ? `: ${r.why}` : '.'}`, true)
      continue
    }
    note(
      r.did === 'removed'
        ? `Removed the skill “${r.name}”.`
        : `${r.did === 'replaced' ? 'Updated' : 'Saved'} the skill “${r.name}” — run it as \`/${r.name}\`, and it is used whenever it comes up.` +
            (r.page ? ` The rebuilt page is saved too: [open it](${fileLink(r.page)}).` : '')
    )
  }
  /* A skill saved is a command now, not at the next start. */
  if (skills.length) void window.wumpy.skills.list().then(setSkillCommands).catch(() => undefined)
}

/** A file:// link to a saved page, for a note's [open it]. */
function fileLink(path: string): string {
  const p = path.replace(/\\/g, '/')
  return `file://${p.startsWith('/') ? '' : '/'}${encodeURI(p)}`
}
