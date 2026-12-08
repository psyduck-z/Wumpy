/**
 * Ollama on the laptop's own graphics: "can you create a version that uses
 * the GPU ... a temporary version, and if the tokens per second is faster
 * we'll go with that, if not go back".
 *
 * Ollama on Windows leaves a built-in GPU (Intel Arc, AMD Radeon) unused
 * unless told otherwise; these are the settings that tell it. Which one a
 * given version reads has changed between versions, so both are set. Wumpy
 * sets them for the user (main/ollamagpu.ts) and restarts Ollama, which reads
 * them only when it starts; Settings → "Use graphics for local models" off
 * takes them away again.
 *
 * Pure, for scripts/check-ollama.mjs.
 */
export const GPU_ENV: Readonly<Record<string, string>> = {
  OLLAMA_IGPU_ENABLE: '1',
  OLLAMA_VULKAN: '1'
}

/**
 * Two requests at once on one loaded model, while self-review is on: "allow
 * the local model to self review, like you can run two of the same models at
 * the same time, just a bit slower". The mentor gets a slot of its own beside
 * the chat; the model is loaded once, and only the working memory for the
 * second slot is extra.
 */
export const PARALLEL_ENV: Readonly<Record<string, string>> = {
  OLLAMA_NUM_PARALLEL: '2'
}

/** Every setting Wumpy manages for Ollama: name → the value wanted, null for none. */
export function ollamaEnv(gpu: boolean, review: boolean): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const [name, value] of Object.entries(GPU_ENV)) out[name] = gpu ? value : null
  for (const [name, value] of Object.entries(PARALLEL_ENV)) out[name] = review ? value : null
  return out
}

/** What has to change in the user's settings: name → the value wanted, null to remove it. */
export function envChanges(wanted: Record<string, string | null>, now: Record<string, string | null>): Record<string, string | null> {
  const out: Record<string, string | null> = {}
  for (const [name, want] of Object.entries(wanted)) if ((now[name] ?? null) !== want) out[name] = want
  return out
}

/**
 * How much of a loaded model is on the graphics, from /api/ps (size and
 * size_vram, in bytes): 0-100, or null when Ollama does not have it loaded.
 */
export function gpuShare(ps: unknown, model: string): number | null {
  const models = (ps as { models?: Array<{ name?: string; model?: string; size?: number; size_vram?: number }> })?.models
  if (!Array.isArray(models)) return null
  const m = models.find((x) => [x.name, x.model].some((n) => n === model || n === `${model}:latest`))
  if (!m || typeof m.size !== 'number' || m.size <= 0) return null
  return Math.max(0, Math.min(100, Math.round(((m.size_vram ?? 0) / m.size) * 100)))
}

/** The line in the chat once the model is loaded, as `ollama ps` would say it. */
export function gpuWords(model: string, share: number, asked: boolean): string {
  if (share >= 100) return `**${model}** is running entirely on this computer's graphics.`
  if (share > 0) return `**${model}** is running ${share}% on the graphics, ${100 - share}% on the processor.`
  return asked
    ? `**${model}** is running on the processor only: Ollama did not use the graphics. Settings → "Use graphics for local models" off puts it back as it was.`
    : `**${model}** is running on the processor.`
}
