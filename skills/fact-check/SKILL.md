---
name: fact-check
description: Pull out every checkable claim in a piece of text and rate each one - true, doubtful, false or can't tell - with what to check. Use when they want claims, an article, a post or their own draft fact-checked.
triggers: fact check, fact-check, factcheck, check the facts, verify these claims
argument-hint: <text with claims>
aliases: fact checker, facts
---
# Fact-check

Fact-check this: $ARGUMENTS

If no text was given, ask for it in one line.

## How

1. List the claims that can be checked: numbers, dates, names, quotes, causes ("X led to Y"), comparisons ("the largest", "the first"). Skip opinions and predictions, but note an opinion presented as fact.
2. Rate each one from what you know:
   - **True** - you are confident, and it is not the kind of fact that changes.
   - **Doubtful** - partly right, out of date, missing context, or stretched.
   - **False** - you are confident it is wrong; give the correct version.
   - **Can't tell** - too recent, too local, or too specific to know.
3. If you can search, search the doubtful and can't-tell ones FIRST: a message with only the search blocks and nothing after them - no table, no ratings. You rate them in the next message, once the results are back, and say which source settled each. Claims you are sure of need no search. If you cannot search, say exactly what to look up.
4. Watch for numbers that change over time (prices, populations, records, who holds a job) and anything after your knowledge ends: rate those can't tell unless checked, and say the date your knowledge runs to.

## Answer

A table: claim (short) | rating | why, or the correction. Most serious problems first.

Then **Overall** - one or two lines: how reliable the text is, and the one fix that matters most.

## Rules

- Do not guess. "Can't tell" is better than a confident wrong answer.
- Judge each claim, not the writer, and not the opinion it supports.
