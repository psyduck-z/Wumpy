/**
 * `/version`: which Wumpy this is, exactly.
 *
 * "Also create a command called /version." The number in package.json says
 * little on its own - it has been 0.1.0 through every change - so the build
 * is named too: the commit it was built from, when, and whether it had
 * changes that were never committed. Then what it runs on and what it is
 * talking to, which is what anyone asked "which version are you on?" needs
 * to hand over.
 *
 * Pure, for scripts/check-version.mjs; main gathers the facts.
 */

export interface VersionInfo {
  version: string
  /** Short commit hash the build came from, or '' when it was not built from git. */
  commit: string
  /** ISO time of the build, or ''. */
  built: string
  /** Built with changes that were not committed. */
  dirty: boolean
  electron: string
  chrome: string
  node: string
  /** "Arch Linux (Linux 7.3.4), arm64" */
  os: string
  /** The model answering now, by its name. */
  model: string
  /** The updater's own line, when it has something to say. */
  update?: string
}

/** "29 Nov 2026, 18:40" in the machine's time; '' for nothing. */
function when(iso: string): string {
  const d = new Date(iso)
  if (!iso || Number.isNaN(d.getTime())) return ''
  return `${d.toLocaleDateString('en-GB', { day: 'numeric', month: 'short', year: 'numeric' })}, ${d.toLocaleTimeString('en-GB', { hour: '2-digit', minute: '2-digit' })}`
}

export function versionLines(v: VersionInfo): string[] {
  const build = v.commit
    ? `build \`${v.commit}\`${v.dirty ? ' with uncommitted changes' : ''}${when(v.built) ? `, built ${when(v.built)}` : ''}`
    : when(v.built)
      ? `built ${when(v.built)}`
      : 'a development run'
  return [
    `**Wumpy ${v.version}** - ${build}`,
    `- Runs on ${v.os}`,
    `- Electron ${v.electron}, Chromium ${v.chrome}, Node ${v.node}`,
    ...(v.model ? [`- Answering with ${v.model}`] : []),
    ...(v.update ? [`- ${v.update}`] : [])
  ]
}

/** The same, short enough to say out loud. */
export function versionSpoken(v: VersionInfo): string {
  return `Wumpy ${v.version}${v.commit ? `, build ${v.commit.split('').join(' ')}` : ''}${when(v.built) ? `, built ${when(v.built)}` : ''}.`
}
