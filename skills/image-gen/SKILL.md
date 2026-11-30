---
name: image-gen
description: Make a picture with Wumpy's image model and get it right first time - the prompt written the way FLUX reads it, text and logos that come out legible, changes that keep the rest of the picture, and setting it as the wallpaper. Use when they ask to generate, draw or create an image, a picture, a logo idea, an icon or a wallpaper, or to change one Wumpy made.
triggers: generate an image, generate a picture, make an image, make a picture, create an image, draw me, ai art, as my wallpaper, logo idea, image generation
argument-hint: <what the picture should show>
aliases: image generation, picture maker
---
# Image generation

Make this picture: $ARGUMENTS

Wumpy draws whatever is in a ```wumpy-image block of ONE line, with FLUX through their NVIDIA key, in about five seconds, as a card under your reply with **Download** (into Downloads), **Add to gallery** (the Images tab) and **Both** - theirs to press, not yours. Until then it is only in `~/.config/wumpy/images/` (Windows: `$env:APPDATA\wumpy\images`). One block per reply unless they ask for several: each counts against NVIDIA's per-minute limit.

The SHAPE comes from the words in the line, so put the right one in:
- `wallpaper`, `desktop background`, `banner`, `header`, `thumbnail`, `cinematic`: wide, 1344x768.
- `phone wallpaper`, `poster`, `book cover`, `vertical`: tall, 768x1344.
- anything else: square, 1024x1024.

## Writing the line

Only what they asked for. "Draw a pig" is `a pig, plain white background` - not a pig in a farmyard with a barn, sun and grass. Add a setting, objects, light or a style only when they name one; if they set a picture style in Settings, it is in your instructions - use it.

When they describe more, most important first: subject -> where -> style -> light -> framing -> colours.

- Concrete nouns, not adjectives about quality. "beautiful, stunning, 8k, masterpiece" change nothing.
- Say what IS there. "no people" draws people; write "an empty street".
- Words on the picture: in double quotes, four words at most, and say where: `a neon sign above the door that reads "OPEN LATE"`. Longer text comes out misspelt.
- Counts above three, hands close up and real people's faces go wrong. Describe a type of person, never a named one.
- A vague ask ("draw something cool"): choose one specific thing yourself and say what in a few words. Do not ask first.

## Styles that work

- Photo: `photo, 35mm, shallow depth of field, natural light`
- Illustration: `flat vector illustration, bold shapes, limited palette of 4 colours, plain background`
- Logo idea: `minimal flat vector logo mark of <thing>, centred, plain white background`. Leave the name OUT and say they add the lettering afterwards - logo text is where FLUX fails most.
- Icon: `app icon of <thing>, rounded square, soft gradient, centred, simple`
- Pixel art: `16-bit pixel art, crisp pixels, limited palette`
- 3D: `3D render, soft studio lighting, matte clay materials`
- Wallpaper: the word `wallpaper` in the line (that makes it wide), and the subject off to one side with empty space (`minimal, lots of negative space`) so the desktop's icons and bar do not cover it.

## Changing it

Write a NEW block: the previous line word for word, with only the asked-for part changed. Rewriting the rest gets a different picture, not the same one changed. Wumpy cannot edit a picture or their photo, only draw again. For the same words again, they press **Another** on the card.

## After

- They ask what is wrong with it or whether it came out right: find it with `ls -t ~/.config/wumpy/images/*.jpg | head -1`, then look at that file with wumpy-look before answering. You have not seen it until you do.
- Wallpaper on Omarchy: `omarchy theme bg set "$(ls -t ~/.config/wumpy/images/*.jpg | head -1)"`
- Wallpaper on Windows (PowerShell):
  `$p = Get-ChildItem "$env:APPDATA\wumpy\images\*.jpg" | Sort-Object LastWriteTime | Select-Object -Last 1; Add-Type 'using System.Runtime.InteropServices; public class W { [DllImport("user32.dll", CharSet = CharSet.Unicode)] public static extern int SystemParametersInfo(int a, int b, string c, int d); }'; [W]::SystemParametersInfo(20, 0, $p.FullName, 3)`

## When it fails

The card says why. "safety filter": reword without the thing that tripped it, and tell them that is what you changed. "took over three minutes" or "Too many requests": NVIDIA is busy, so they press Try again in a minute; do not send another block straight away. No key: `/key nvidia <key>`.

A chart, a diagram or anything that must be exact is not a picture job: write it as SVG or HTML into a file.
