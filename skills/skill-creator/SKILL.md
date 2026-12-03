---
name: skill-creator
description: Make a new Wumpy skill, or improve one - for them, or for Wumpy itself - from a description or from what was just done in the chat. Use when they want to create, write, save or change a skill.
triggers: make a skill, create a skill, new skill, write a skill, your own skill, yourself a skill, as a skill, into a skill
argument-hint: <what the skill should do>
aliases: skill maker, new skill
---
# Skill creator

Help me make a skill for this: $ARGUMENTS

A skill is a SKILL.md: a header, then instructions written to an assistant like you. It runs as /name, and comes in by itself when one of its trigger words is said. A skill for yourself - a way you want to work, a routine of yours, something you keep being asked - is made exactly the same way; you are the one who will follow it.

If nothing was said about what it should do, ask in one short question and wait.

## From this conversation

When I ask to save what we just did as a skill, the method is already in the chat above. Take the steps that worked - not the false starts or the dead ends - and the corrections I made along the way, and write those as the method. Keep what will be true every time; put what changes each time (the file, the topic, the person) where \$ARGUMENTS goes. Do not ask me to describe it again.

## How

1. Work out what it is for. If something important is missing - what it works on, what a good result looks like, what usually goes wrong - ask, at most three short questions, one at a time. If it is clear enough, skip straight to writing.
2. Choose a short name: lowercase words joined by hyphens, easy to type after a slash.
3. Write the description as two things in one line: what it does, then "Use when ..." with the situations and phrasings that should bring it in. The description is what decides when it is used, so make it specific.
4. Pick two to five triggers: phrases a person actually says when they need it.
5. Write the instructions:
   - a title, and one line saying what to do with \$ARGUMENTS;
   - "## How": the method, as numbered steps;
   - "## Rules": the few things that stop the predictable failure;
   - the shape of the answer: headings, length, what comes first.
   Keep it under a page. Say what to do, not what to avoid, wherever you can. Explain why a rule exists when the reason is not obvious.
6. Make it SPECIFIC, or do not make it. A skill earns its place with what a capable assistant would NOT do by itself: the exact command for their system, tested; the exact names of the buttons; the file it works on; the mistake that happened last time and the rule that stops it. "Be clear and concise" or "explain step by step" is what you do anyway - a skill made of that has no purpose and costs context every time it loads. If you cannot name anything specific, say so instead of saving it.
7. Pick triggers that only come up when the skill is needed. A common word ("email", "game", "file") loads it into chats that have nothing to do with it.
8. Show it to me in a sentence or two, then save it.

## Saving

The only way to save a skill is this tag, in your reply. Do not write a file, propose a command or use any other tool for it - Wumpy puts the file in the right place itself and makes it a command:

<skill name="the-name" description="What it does. Use when ..." triggers="phrase one, phrase two" argument-hint="<what it works on>" aliases="easy names to say it by">
the instructions
</skill>

The same name replaces a skill. To improve an existing one, read what it says now, change only what needs changing, and save it under the same name.

## Then

Suggest one way to try it: the exact command to type, with a real example.
