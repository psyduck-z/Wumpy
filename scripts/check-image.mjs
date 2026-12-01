/**
 * "i want to add wumpy image generation." See src/shared/image.ts, the
 * card (ImageCard.tsx) and main/images.ts.
 *
 * Run with: node scripts/check-image.mjs
 */
import { build } from 'esbuild'
import { readFileSync, rmSync } from 'node:fs'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

let failed = 0
function check(name, got, want) {
  const ok = JSON.stringify(got) === JSON.stringify(want)
  if (!ok) failed++
  console.log(`${ok ? 'ok  ' : 'FAIL'} ${name.padEnd(62)} ${JSON.stringify(got).slice(0, 100)}` + (ok ? '' : `   expected ${JSON.stringify(want)}`))
}
async function load(entry, name) {
  const out = join(process.cwd(), `.${name}-check.mjs`)
  await build({ entryPoints: [entry], bundle: true, platform: 'node', format: 'esm', outfile: out, logLevel: 'error', alias: { '@shared': './src/shared' } })
  const m = await import(pathToFileURL(out).href)
  rmSync(out, { force: true })
  return m
}
const I = await load('src/shared/image.ts', 'image')
const N = await load('src/shared/needs.ts', 'image-needs')
const A = await load('src/shared/assistant.ts', 'image-prompt')

/* The words. */
check('a # line says why and is not drawn', I.readPrompt('# they asked for a fox\na red fox\n  in snow'), 'a red fox in snow')
check('nothing is nothing', I.readPrompt('# only why'), '')
check('a prompt is kept to a sane length', I.readPrompt('x'.repeat(9000)).length, I.PROMPT_MAX)

/* What NVIDIA sends back, measured shapes. */
const pic = 'A'.repeat(400)
check('a picture', I.readImageReply(200, { artifacts: [{ base64: pic, finishReason: 'SUCCESS' }] }), { base64: pic })
check('the safety filter is said, not shown as a black square', I.readImageReply(200, { artifacts: [{ base64: pic, finishReason: 'CONTENT_FILTERED' }] }), {
  error: 'NVIDIA would not draw that: its safety filter stopped it.'
})
check(
  'a refused field says which (seed, measured)',
  I.readImageReply(422, { detail: [{ type: 'extra_forbidden', loc: ['body', 'seed'], msg: 'Extra inputs are not permitted' }] }),
  { error: 'NVIDIA refused the request: Extra inputs are not permitted.' }
)
check('a key it will not take', I.readImageReply(403, {}).error, 'NVIDIA would not take the key for pictures.')
check('busy', I.readImageReply(429, null).error, 'Too many requests a minute. Try again shortly.')
check('an empty answer is not a picture', I.readImageReply(200, { artifacts: [] }).error, 'NVIDIA answered without a picture.')

/* Nothing it sends is refused: no field these endpoints do not list. */
const ALLOWED = new Set(['prompt', 'width', 'height', 'steps', 'cfg_scale', 'mode', 'image', 'samples', 'aspect_ratio'])
for (const m of I.IMAGE_MODELS) {
  const extra = Object.keys(m.body('a fox', 'wide')).filter((k) => !ALLOWED.has(k))
  check(`${m.id} sends only fields NVIDIA lists`, extra, [])
}

check('FLUX 3 first: it followed the words best', I.IMAGE_MODELS.map((m) => m.id), ['flux-3-image-klein', 'flux.2-klein-4b'])
check('no mode field: FLUX.2 refuses it, though its documentation lists it', I.IMAGE_MODELS.some((m) => 'mode' in m.body('a fox', 'square')), false)

/* The shape, from the words. */
check('a wallpaper is wide', I.shapeOf('a misty mountain lake at dawn, desktop wallpaper'), 'wide')
check('a phone wallpaper is tall', I.shapeOf('neon city at night, phone wallpaper'), 'tall')
check('a poster is tall', I.shapeOf('a retro travel poster for Tasmania'), 'tall')
check('a banner is wide', I.shapeOf('a banner for my YouTube channel about cooking'), 'wide')
check('anything else is square', I.shapeOf('a red fox asleep in snow, watercolour'), 'square')
for (const [shape, size] of Object.entries(I.SIZES)) {
  check(`${shape} is in sixteens and under FLUX 3's pixel limit`, size.width % 16 === 0 && size.height % 16 === 0 && size.width * size.height <= 1062400, true)
}
check('and the shape is sent', I.IMAGE_MODELS[0].body('x', 'wide'), { prompt: 'x', steps: 28, width: 1344, height: 768 })

/* The file. */
const at = new Date(2026, 10, 30, 14, 5, 9)
check('named from what it shows, and when', I.imageFileName('A red fox, asleep in snow - watercolour!', at), 'a-red-fox-asleep-in-snow-watercolour 2026-11-30 140509.jpg')
check('a prompt with no letters still gets a name', I.imageFileName('???', at), 'picture 2026-11-30 140509.jpg')
check('no path in a name', /[\\/]/.test(I.imageFileName('../../etc/passwd', at)), false)

/* The rules arrive when the chat is about a picture, and only then. */
const user = (content) => ({ role: 'user', content })
check('"draw me a fox" brings the picture rules', N.needsFor([user('draw me a fox')]).includes('picture'), true)
check('so does "make me a pic of a cat"', N.needsFor([user('make me a pic of a cat')]).includes('picture'), true)
check('"what is the weather" does not', N.needsFor([user('what is the weather today')]).includes('picture'), false)
const made = { role: 'assistant', content: 'Here you go.\n```wumpy-image\na red fox in snow\n```' }
check('"make it bluer" after a picture keeps them', N.needsFor([user('draw a fox'), made, user('make it bluer and bigger please now')]).includes('picture'), true)
const withPicture = A.shellFor(['picture'])
const without = A.shellFor([])
check('with them, the model is told it CAN make one', /YOU CAN MAKE A PICTURE/.test(withPicture) && /```wumpy-image/.test(withPicture), true)
check('and no longer that it cannot', /You cannot MAKE one/.test(withPicture), false)
check('without them, none of it is sent', /wumpy-image|MAKE A PICTURE/.test(without), false)

/* The wiring, read from the source. */
const md = readFileSync('src/renderer/src/components/Markdown.tsx', 'utf8')
const cmds = readFileSync('src/renderer/src/commands.ts', 'utf8')
const app = readFileSync('src/renderer/src/App.tsx', 'utf8')
const main = readFileSync('src/main/index.ts', 'utf8')
const card = readFileSync('src/renderer/src/components/ImageCard.tsx', 'utf8')
check('a wumpy-image block is drawn as the card', /readImage\(children\)[\s\S]{0,200}<ImageCard/.test(md), true)
check('/image is a command', /name: 'image',[\s\S]{0,300}kind: 'image', prompt/.test(cmds), true)
check('and it makes the same card', /case 'image': \{[\s\S]{0,400}wumpy-image/.test(app), true)
check('the panel names a card, never a path', /ipcMain\.handle\(IPC\.imageUse, async \(_e, req: \{ key\?: unknown; how\?: unknown \}\)/.test(main), true)
check('an old chat does not spend a request by itself', /FRESH_MS/.test(card) && /fresh && claimOnce/.test(card), true)

/* "i can choose to download or put into gallery or both" */
const taken = new Set(['fox.jpg', 'fox (2).jpg'])
check('a download never writes over one already there', I.freeName('fox.jpg', (n) => taken.has(n)), 'fox (3).jpg')
check('and a free name is kept as it is', I.freeName('cat.jpg', (n) => taken.has(n)), 'cat.jpg')
check('the card offers Download, Add to gallery and Both', ['Download', 'Add to gallery', 'Both'].every((w) => card.includes(`>\n                ${w}\n`)), true)
check('a new picture waits in Wumpy, not in their Pictures', /\(\) => join\(app\.getPath\('userData'\), 'images'\)/.test(main) && !/getPath\('pictures'\), 'Wumpy'/.test(main), true)
check('the gallery is reached by id, never a path', /ipcMain\.handle\(IPC\.galleryUse, async \(_e, req: \{ id\?: unknown; how\?: unknown \}\)/.test(main), true)
check('the gallery keeps its own copy', /copyFileSync\(path, this\.file\(id\)\)/.test(readFileSync('src/main/gallery.ts', 'utf8')), true)
check('Images is a tab', /id: 'images', label: 'Images'/.test(readFileSync('src/renderer/src/components/Tabs.tsx', 'utf8')), true)
check('deleting from the gallery asks first', /confirming \?/.test(readFileSync('src/renderer/src/components/ImagesTab.tsx', 'utf8')), true)

/* "keep improving": the gallery on every paired device, and the viewer. */
{
  const tab = readFileSync('src/renderer/src/components/ImagesTab.tsx', 'utf8')
  const gal = readFileSync('src/main/gallery.ts', 'utf8')
  check('a deleted picture is remembered, so a sync does not bring it back', /remove\(id: string\)[\s\S]*?this\.markGone\(\[id\]\)/.test(gal), true)
  check('the deletions sit beside gallery.json, which an older Wumpy reads as a list', /'gallery-gone\.json'/.test(gal), true)
  check('a picture from another device must open as one', /createFromBuffer\(bytes\)\s*\n\s*if \(img\.isEmpty\(\)\) return false/.test(gal), true)
  check('the sync sees the gallery only while sharing it is on', /pictures: \(\) => \(settings\.get\('shareGallery'\) !== false \? theGallery : null\)/.test(main), true)
  check('pictures from another device appear by themselves', /gallery\.onChanged\(refresh\)/.test(tab), true)
  check('← and → step through them', /'ArrowLeft' \|\| e\.key === 'ArrowRight'/.test(tab), true)
  check('Draw again puts its words back in Chat', /onDraw\(item\.prompt\)/.test(tab), true)
}

/* "also add self reflect for image creation" */
check('the checker reads OK', I.readPictureCheck('OK'), { ok: true })
check('and "OK." with more after it', I.readPictureCheck('OK. The pig is there on white.'), { ok: true })
check('WRONG, with what and a better prompt', I.readPictureCheck('WRONG: a barn and grass were added\nPROMPT: a pig, plain white background'), { ok: false, wrong: 'a barn and grass were added', prompt: 'a pig, plain white background' })
check('in bold, as some models write it', I.readPictureCheck('**WRONG** - three pigs, one was asked for\n**PROMPT:** "one pig, plain white background"'), { ok: false, wrong: 'three pigs, one was asked for', prompt: 'one pig, plain white background' })
check('WRONG with no prompt keeps the original', I.readPictureCheck('WRONG: text in the corner'), { ok: false, wrong: 'text in the corner', prompt: '' })
check('anything else is no answer, not a pass', I.readPictureCheck('The image shows a pig.'), null)
check('"Okay so" is not OK', I.readPictureCheck('Okay so the picture shows'), null)
check('the checker is asked about what was added, not just what is there', /NOTHING added that was not asked for/.test(I.pictureCheckPrompt('a pig')), true)
check('and given the prompt', I.pictureCheckPrompt('a pig').includes('Asked for: "a pig"'), true)
{
  const im = readFileSync('src/main/images.ts', 'utf8')
  check('a wrong picture is drawn once more, not in a loop', (im.match(/await this\.draw\(/g) ?? []).length === 1 && /const second = await this\.draw\(readPrompt\(look\.prompt\) \|\| prompt, key\)/.test(im), true)
  check('and the redraw is checked against the ORIGINAL ask', /this\.checker\(second\.path, prompt\)/.test(im), true)
  check('a checker that cannot answer leaves the picture as it is', /if \(!look\) return first/.test(im), true)
  check('off in Settings means not checked', /if \(settings\.get\('imageReflect'\) === false\) return null/.test(main), true)
}

console.log(failed ? `\n${failed} image check(s) FAILED` : '\nall image checks pass')
process.exit(failed ? 1 : 0)
