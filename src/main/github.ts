import { mkdirSync, writeFileSync } from 'node:fs'
import { join, normalize, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import type { GitHubTarget, SavedFile } from '@shared/extract'

/**
 * Code from GitHub, saved in a folder: a whole repo, one folder of it, or
 * one file. See githubTarget (shared/extract.ts) for which links.
 *
 * A repo or a folder comes as the repo's .tar.gz from codeload.github.com -
 * one download, no API and no rate limit, public repos - read here, and
 * only the folder asked for kept. A file comes from raw.githubusercontent.
 *
 * No Electron: the fetching is handed in (main/extract.ts gives net.fetch),
 * so scripts/check-extract.mjs reads a real archive with it.
 */

/* A repo's archive, and what is kept of it: past these it stops, and says so. */
const MAX_ARCHIVE = 200 * 1024 * 1024
const MAX_KEPT = 500 * 1024 * 1024
const MAX_FILES = 20_000

export type Get = (url: string, cap: number) => Promise<{ status: number; body: Buffer } | null>

export async function githubCode(
  gh: GitHubTarget,
  folder: string,
  get: Get
): Promise<{ ok: true; title: string; files: SavedFile[]; cut: boolean } | { ok: false; why: string }> {
  const at = `${gh.owner}/${gh.repo}${gh.path ? `/${gh.path}` : ''}`
  if (gh.kind === 'file') {
    const url = `https://raw.githubusercontent.com/${gh.owner}/${gh.repo}/${encodeURIComponent(gh.ref)}/${gh.path.split('/').map(encodeURIComponent).join('/')}`
    const got = await get(url, MAX_ARCHIVE)
    if (!got || got.status !== 200) return { ok: false, why: missing(got?.status, at) }
    const name = gh.path.split('/').pop() || 'file'
    mkdirSync(folder, { recursive: true })
    writeFileSync(join(folder, name), got.body)
    return { ok: true, title: name, files: [{ path: name, bytes: got.body.length, from: url }], cut: false }
  }

  const url = `https://codeload.github.com/${gh.owner}/${gh.repo}/tar.gz/${encodeURIComponent(gh.ref)}`
  const got = await get(url, MAX_ARCHIVE)
  if (!got || got.status !== 200) return { ok: false, why: missing(got?.status, at) }
  let tar: Buffer
  try {
    tar = gunzipSync(got.body)
  } catch {
    return { ok: false, why: `GitHub's download of ${at} was not a readable archive` }
  }

  mkdirSync(folder, { recursive: true })
  const files: SavedFile[] = []
  let kept = 0
  let cut = false
  const want = gh.path ? `${gh.path}/` : ''
  for (const entry of readTar(tar)) {
    /* Every path starts with the archive's own folder, "repo-<commit>/". */
    const inRepo = entry.path.split('/').slice(1).join('/')
    if (!inRepo || (want && !inRepo.startsWith(want))) continue
    const rel = inRepo.slice(want.length)
    if (!rel || entry.type !== 'file') continue
    const full = safeJoin(folder, rel)
    if (!full) continue
    if (files.length >= MAX_FILES || kept + entry.data.length > MAX_KEPT) {
      cut = true
      break
    }
    mkdirSync(join(full, '..'), { recursive: true })
    writeFileSync(full, entry.data)
    kept += entry.data.length
    files.push({ path: rel, bytes: entry.data.length, from: `https://github.com/${gh.owner}/${gh.repo}` })
  }
  if (!files.length) return { ok: false, why: want ? `there is no folder ${gh.path} in ${gh.owner}/${gh.repo}` : `${gh.owner}/${gh.repo} is empty` }
  /* The page first, when it has one: what [open it] opens. */
  files.sort((a, b) => (a.path === 'index.html' ? -1 : b.path === 'index.html' ? 1 : a.path.localeCompare(b.path)))
  return { ok: true, title: gh.path ? gh.path.split('/').pop()! : gh.repo, files, cut }
}

function missing(status: number | undefined, at: string): string {
  if (status === 404) return `GitHub has no ${at} (or it is private: only public repos can be pulled)`
  return status ? `GitHub answered ${status} for ${at}` : `GitHub did not answer for ${at}`
}

/**
 * A path from the archive, inside the folder - or null. "../", an absolute
 * path or a drive letter in an archive would write outside it.
 */
export function safeJoin(folder: string, rel: string): string | null {
  if (/^[\\/]|^[a-z]:/i.test(rel) || rel.split(/[\\/]/).some((p) => p === '..' || p === '')) return null
  /* Names Windows cannot have (aux, con, a trailing dot) are skipped there, not failed on. */
  if (process.platform === 'win32' && rel.split('/').some((p) => /^(con|prn|aux|nul|com\d|lpt\d)(\.|$)/i.test(p) || /[<>:"|?*]|[. ]$/.test(p))) return null
  const full = normalize(join(folder, ...rel.split('/')))
  return full.startsWith(normalize(folder) + sep) ? full : null
}

/**
 * The entries of a tar archive: ustar, with the long names GitHub's carry
 * as pax headers (and GNU's, for good measure). Files and folders only;
 * links are skipped, as a link could point anywhere.
 */
export function* readTar(tar: Buffer): Generator<{ path: string; type: 'file' | 'dir' | 'other'; data: Buffer }> {
  let at = 0
  let longName = ''
  while (at + 512 <= tar.length) {
    const head = tar.subarray(at, at + 512)
    if (head.every((b) => b === 0)) break
    const text = (from: number, len: number): string => {
      const s = head.subarray(from, from + len)
      const end = s.indexOf(0)
      return s.subarray(0, end < 0 ? len : end).toString('utf8')
    }
    const size = parseInt(text(124, 12).trim() || '0', 8) || 0
    const flag = String.fromCharCode(head[156] || 48)
    const prefix = text(257, 6).startsWith('ustar') ? text(345, 155) : ''
    let path = prefix ? `${prefix}/${text(0, 100)}` : text(0, 100)
    const data = tar.subarray(at + 512, at + 512 + size)
    at += 512 + Math.ceil(size / 512) * 512
    if (flag === 'x' || flag === 'L') {
      /* This entry names the next one. */
      longName = flag === 'L' ? data.toString('utf8').replace(/\0+$/, '') : (/(?:^|\n)\d+ path=([^\n]*)\n/.exec(data.toString('utf8'))?.[1] ?? '')
      continue
    }
    if (flag === 'g') continue
    if (longName) {
      path = longName
      longName = ''
    }
    yield { path, type: flag === '0' || flag === '\0' || flag === '7' ? 'file' : flag === '5' ? 'dir' : 'other', data }
  }
}
