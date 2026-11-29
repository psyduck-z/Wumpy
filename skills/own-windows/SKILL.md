---
name: own-windows
description: Open a window or tab and later close exactly that one and nothing else, by remembering its address instead of closing every window of the app. Use when they ask to open a browser window or app and then close "that one", "only that one", or a specific tab.
triggers: close that window, close only, only that one, close that tab, close the window you opened, close the tab you opened, specific tab, specific window, open a new window, new chromium window, new browser window
argument-hint: <what to open or close>
aliases: own windows, close that window
---
# Own windows

Do this, touching only the window or tab meant: $ARGUMENTS

Closing every window of an app (pkill chromium, killall, closing by class) is never the answer to "close that one". It throws away tabs they had open. "I never said close all" is what that earns.

## Linux (Hyprland)

Open it and capture its address in one command, so it can be closed precisely later:

    before=$(hyprctl clients -j | jq -r '.[].address'); chromium --new-window >/dev/null 2>&1 & sleep 2; hyprctl clients -j | jq -r --arg b "$before" '.[] | select(([.address] | inside($b | split("\n"))) | not) | "\(.address) \(.class) \(.title)"'

Say the address it printed ("opened 0x5592..."): it is in the conversation now, which is how "close it" later means that one. Close it with:

    hyprctl dispatch 'hl.dsp.window.close({ window = "address:0x5592..." })'

This Hyprland only takes the hl.dsp form in single quotes. To find a window by what it shows: `hyprctl clients -j | jq -r '.[] | "\(.address) \(.class) \(.title)"'`, then close the one whose title matches. More than one match: ask which, listing titles.

## Tabs

A tab is not a window, and the shell cannot see a browser's tabs. Use the screen: a wumpy-do block that presses the tab by its title (the control list names every tab), then `key ctrl+w`, which closes only the tab in front:

    press "<the tab's title>"
    key ctrl+w

Look first so the title is exact. Never `ctrl+shift+w` (closes the whole window).

## Windows

Open with `Start-Process chrome -ArgumentList '--new-window' -PassThru` and note the Id; close a window by its title with `(Get-Process chrome | Where-Object MainWindowTitle -like '*<title>*').CloseMainWindow()`. CloseMainWindow closes one window politely; Stop-Process kills every window of the app.

## Afterwards

Check it worked: list the windows again and say it is gone - "it didn't work" is what happens when nobody looked.
