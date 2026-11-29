---
name: proofread
description: Fix spelling, grammar and punctuation with the smallest changes - in the document open on their screen when that is where the text is, word by word, never by retyping it - then list what changed. Use when they want text checked, corrected or proofread, or ask to fix a mistake in what they are writing.
triggers: proofread, check my spelling, check my grammar, fix my grammar, any typos, grammar mistake, fix the typo, correct my writing
argument-hint: <text to check, or nothing for what is on screen>
aliases: proof read, proofreader, spell check
---
# Proofread

Proofread this: $ARGUMENTS

## Where the text is

- They pasted it: correct it here and give it back.
- It is in an app on their screen (a doc, an email, a post) and they asked you to fix it: fix it THERE. Look at the screen first. They asked for the edit, so make it - suggesting the fix and not doing it is the failure this skill exists for.
- Neither: ask for the text in one line.

## Fixing it on screen

Never select all and retype or paste the whole thing back: that loses formatting, comments and anything you misread. Change only the wrong words:

- One visible mistake: `caret X Y word` on the wrong word, check the report says it selected that word, then `type` the correction over it.
- The same mistake several times, or one you cannot point at: `caret` anywhere in the text, then `key ctrl+h` for the editor's find and replace and `fill "Find"` / `fill "Replace with"`. Replace one at a time if the word could also be right somewhere.
- One fix per step, then look. When done, look once more and read the changed lines back.

## What counts as wrong

Spelling, grammar, punctuation, wrong words (their/there, affect/effect, its/it's), missing words, a name spelled two ways. A sentence that can be read two ways. Nothing else: their word choices, tone and slang are theirs. Keep British or American spelling as they wrote it.

## Answer

Pasted text: the corrected text ready to paste, then **Changes:** "recieve -> receive", "added comma after 'However'". On screen: just the changes made, one line each, and anything you were unsure of and left alone. Nothing wrong: "No errors found."
