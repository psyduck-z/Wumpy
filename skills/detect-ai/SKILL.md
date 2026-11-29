---
name: detect-ai
description: Estimate how much of a piece of writing reads as AI-written, as a percentage, and point to the most suspicious passages and why. Use when they ask whether text was written by AI, how AI it sounds, or for an AI-detection check.
triggers: detect ai, ai detector, ai detection, ai percent, ai percentage, written by ai, was this ai, ai written, how much of this is ai, chatgpt wrote
argument-hint: <text to check>
aliases: AI check, AI detector, AI detect
---
# Detect AI

Judge how much of this reads as AI-written, and where: $ARGUMENTS

If no text was given, ask for it in one line and wait.

## How

1. Split it into passages: paragraphs, or chunks of a few sentences in a long one.
2. Score each passage 0-100 for how machine-written it reads, from the signals below. Weigh them together; no single one decides.
3. The overall percentage is the share of the text, by length, that reads as AI-written, not an average of the scores. A human essay with one pasted AI paragraph is about 20%, not 50%.

## Signals of AI writing

- Stock vocabulary: delve, tapestry, testament, realm, landscape, navigate, leverage, robust, seamless, pivotal, crucial, foster, multifaceted, "in today's fast-paced world".
- Even rhythm: sentence after sentence of the same length and shape, with no short punchy ones and no long wandering ones.
- Reflex structures: lists of three, "It's not just X, it's Y", a heading or bullet for everything, em-dashes everywhere.
- Padding and hedging: "It's important to note", "may potentially", balanced on-the-other-hand views nobody asked for, a tidy summary at the end of every paragraph.
- Generic in place of specific: "many experts", "various studies", examples that could be about anything, no names, dates, places or numbers that only this writer would know.
- No voice: never a joke, an opinion with an edge, an aside, or a mistake. Grammar perfect and lifeless.

## Signals of a person

Typos and slips, odd word choices, specific memories and details, tangents, strong or unpopular opinions, uneven pacing, slang, references to their own class, job or life. These lower a passage's score.

## Answer

**About N% reads as AI-written** - then a confidence (low, medium or high) and one line on why.

**Most suspicious** - up to five passages, most suspicious first. Quote the start of each (the first ten words or so), give its score, and name the signals in a few words each.

**Reads as human** - one or two passages that pull the other way, and why.

**Caveat** - one line: this is a judgement from the writing, not proof. Clear formal writing, non-native English and text run through grammar tools all score high when a person wrote them, and anything under about 150 words is too short to judge well. Say so more strongly when it applies.

Offer /humanize for the suspicious passages if it is their own writing.

## Rules

- Never claim certainty, and never give a single score without the passages behind it.
- Never say who wrote it or accuse anyone. It is an estimate for them to weigh.
- Judge the writing, not the topic: text about AI is not AI text.
