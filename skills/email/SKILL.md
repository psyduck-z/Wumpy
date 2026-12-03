---
name: email
description: Write an email in Gmail - its compose page opened with the address, subject and body already filled in, no clicking - and send only when they say send. Use when they ask to email, write to, reply to or send something to someone.
triggers: send an email, write an email, email to, an email to, compose an email, reply to his email, reply to her email, reply to their email, in gmail, my gmail
argument-hint: <who, and what to say>
aliases: email someone, compose
---
# Email

Write this email in Gmail: $ARGUMENTS

## Before anything

- Who, and what. If the point is missing, ask in one line. You need their email ADDRESS: if you only have a name, look for it in the chat or on screen, and otherwise ask for it in one line.

## Open it filled in (the way that works everywhere)

Open Gmail's compose page with the address, subject and body already in it. No clicking: the boxes on a web page have no names on Linux, and a pixel aimed at Compose is how they got three empty drafts. One command:

Linux:

    python3 -c 'import sys,urllib.parse as u,subprocess as s; s.Popen(["xdg-open","https://mail.google.com/mail/?view=cm&fs=1&"+u.urlencode({"to":sys.argv[1],"su":sys.argv[2],"body":sys.argv[3]},quote_via=u.quote)])' 'stanley@example.com' 'Thursday' 'Hi Stanley,

    The meeting moved to Thursday at 3.

    Sam'

An apostrophe inside the text is written '\'' (can'\''t). Real line breaks in the quotes are the body's line breaks.

Windows (PowerShell):

    $e = [uri]::EscapeDataString; Start-Process ("https://mail.google.com/mail/?view=cm&fs=1&to=" + (& $e 'stanley@example.com') + "&su=" + (& $e 'Thursday') + "&body=" + (& $e "Hi Stanley,`n`nThe meeting moved to Thursday at 3.`n`nSam"))

Then look at the screen once to check it opened with everything in it. Open it ONCE: if it is already open, do not run it again.

## Sending

Send ONLY when they said send in this request or answer yes when asked. Otherwise stop and say: "It's ready in Gmail - say send and I'll send it." When they do, with that draft in front:

    key ctrl+Return

then look and confirm "Message sent" appeared. If the draft is not the window in front, say so rather than sending into something else.

## Writing it

Their voice, not a template: short, the point in the first line, no "I hope this email finds you well". Match how they wrote to this person before if it is on screen. Sign off with their first name only if they gave it.
