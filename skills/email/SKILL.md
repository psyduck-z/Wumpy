---
name: email
description: Write and address an email in their open Gmail on screen - one compose window, recipient picked from the suggestions, subject and body filled and read back - and send only when they say send. Use when they ask to email, write to, reply to or send something to someone.
triggers: send an email, write an email, email to, an email to, compose an email, reply to his email, reply to her email, reply to their email, in gmail, my gmail
argument-hint: <who, and what to say>
aliases: email someone, compose
---
# Email

Write this email in Gmail on their screen: $ARGUMENTS

## Before anything

- Who, and what. If the person or the point is missing, ask in one line.
- Look at the screen first. If a compose window is already open (the list shows "To recipients" or "Message Body"), use it. Press Compose only when none is open, and only once: pressing it again because something looked wrong is how they got three empty drafts.

## Steps (one or two per block, then look)

    press "Compose"
    wait 800
    fill "To recipients" <name or address>

After typing a name, Gmail shows suggestions: look, then press the suggestion that shows the right person's address. If two people match, ask which.

    fill "Subject" <subject>
    fill "Message Body" <body>

Use `\n` for new lines in the body. Each fill reads itself back; if one fails, look again before retrying - the field name may differ ("Subject" can be "Subject line").

## Sending

Send ONLY when they said send in this request or answer yes when asked. Otherwise stop with everything filled and say: "It's ready in Gmail - say send and I'll send it." When they do: `press "Send"` (its name may include the shortcut, like "Send (Ctrl-Enter)"), then look and confirm "Message sent" appeared.

## Writing it

Their voice, not a template: short, the point in the first line, no "I hope this email finds you well". Match how they wrote to this person before if it is on screen. Sign off with their first name only if they gave it.
