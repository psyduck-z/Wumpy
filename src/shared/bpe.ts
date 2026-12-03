/**
 * RoBERTa's tokenizer: byte-level BPE, as GPT-2 has it.
 *
 * For the AI-text detector (main/detector.ts), which is a RoBERTa model and
 * needs its input as RoBERTa's token ids. Written out here rather than pulled
 * in with a library because it is short and the library is not: split the
 * text the way GPT-2 does, map each byte to a printable character, then join
 * pairs in the order merges.txt ranks them. scripts/check-detector.mjs holds
 * it to the ids Hugging Face's own tokenizer gives.
 *
 * Pure: vocab.json and merges.txt are handed in as text.
 */

/* GPT-2's split: contractions, runs of letters, of digits, of anything else,
   each taking one leading space; then whitespace. */
const SPLIT = /'s|'t|'re|'ve|'m|'ll|'d| ?\p{L}+| ?\p{N}+| ?[^\s\p{L}\p{N}]+|\s+(?!\S)|\s+/gu

/** GPT-2's map from a byte to a character that prints. */
function byteChars(): string[] {
  const keep: number[] = []
  for (let b = 33; b <= 126; b++) keep.push(b)
  for (let b = 161; b <= 172; b++) keep.push(b)
  for (let b = 174; b <= 255; b++) keep.push(b)
  const out: string[] = new Array(256)
  let extra = 0
  for (let b = 0; b < 256; b++) out[b] = keep.includes(b) ? String.fromCharCode(b) : String.fromCharCode(256 + extra++)
  return out
}

export interface Bpe {
  /** Token ids for `text`, with <s> and </s> round it, cut to `max` in all. */
  encode(text: string, max?: number): number[]
}

export function makeBpe(vocabJson: string, mergesTxt: string): Bpe {
  const vocab = JSON.parse(vocabJson) as Record<string, number>
  const ranks = new Map<string, number>()
  mergesTxt.split('\n').forEach((line, i) => {
    const l = line.replace(/\r$/, '')
    if (!l || l.startsWith('#version')) return
    ranks.set(l, i)
  })
  const bytes = byteChars()
  const encoder = new TextEncoder()
  const cache = new Map<string, string[]>()
  const unk = vocab['<unk>'] ?? 3
  const bos = vocab['<s>'] ?? 0
  const eos = vocab['</s>'] ?? 2

  const merge = (word: string): string[] => {
    const hit = cache.get(word)
    if (hit) return hit
    let parts = [...word]
    while (parts.length > 1) {
      let best = -1
      let bestRank = Infinity
      for (let i = 0; i < parts.length - 1; i++) {
        const r = ranks.get(`${parts[i]} ${parts[i + 1]}`)
        if (r !== undefined && r < bestRank) {
          bestRank = r
          best = i
        }
      }
      if (best < 0) break
      const a = parts[best]
      const b = parts[best + 1]
      const next: string[] = []
      for (let i = 0; i < parts.length; i++) {
        if (i < parts.length - 1 && parts[i] === a && parts[i + 1] === b) {
          next.push(a + b)
          i++
        } else next.push(parts[i])
      }
      parts = next
    }
    if (cache.size < 50_000) cache.set(word, parts)
    return parts
  }

  return {
    encode(text: string, max = 512): number[] {
      const ids: number[] = [bos]
      for (const m of text.matchAll(SPLIT)) {
        const word = Array.from(encoder.encode(m[0]), (b) => bytes[b]).join('')
        for (const piece of merge(word)) ids.push(vocab[piece] ?? unk)
        if (ids.length >= max - 1) break
      }
      return [...ids.slice(0, max - 1), eos]
    }
  }
}
