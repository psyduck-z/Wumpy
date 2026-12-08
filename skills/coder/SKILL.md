---
name: coder
description: Write a program, script or game in any language - Python, Rust, C++, C, JavaScript, HTML, Go, C#, Bash or PowerShell - that works the first time, saved in their Downloads folder, run or compiled and fixed before it is called done. Use when they ask to make, build, code or write a program, script, tool, app or game, or to fix or change one.
triggers: code, coder, write a program, write a script, make a program, make a script, make an app, build an app, make a tool, python, rust, c++, cpp, javascript, typescript, html, golang, c#, powershell script, bash script, html game, a game in, crossy road, tetris, snake game, flappy bird, pong, breakout, space invaders, platformer, make a game, make me a game, i can't move, nothing moves, it doesn't compile, it crashes
argument-hint: <what to make, and the language if it matters>
aliases: html game, game maker, make a game, programmer
---
# Coder

Make this: $ARGUMENTS

## Choosing

- The language they named. None named: a game or anything visual is one HTML file (it opens anywhere, needs nothing installed); a tool or script is Python; anything else, what suits it best - and say which in one line.
- As few files as it can be: one, wherever the language allows. Saved in their Downloads folder (on Windows, the path from the facts) as `<short-name>.<ext>`, or a folder `<short-name>/` when it must be several (a Rust project).
- Standard library first (Python's `tkinter`, `json`, `urllib`; plain JavaScript). A package it truly needs (pygame, a crate): check it is installed (`python -m pip show pygame`) and say so before relying on it.

## Before writing: is the tool there?

Check the compiler or interpreter once first (`python --version`, `node --version`, `cargo --version`, `g++ --version`, `go version`, `dotnet --version`). Missing: say how to get it in one line ("Rust is not installed - get it from rustup.rs") and offer a language that is there.

## Writing it

1. Write the whole file in one go - complete, nothing left as "TODO" or "...", no placeholder that must be filled in.
2. Every number they might want changed - speeds, sizes, limits, colours, file paths - is a named constant at the top (`CONFIG` in JavaScript, UPPER_CASE constants in Python, `const` in Rust/C++), with its unit in a comment. "Make it slower" is then one line.
3. Errors are handled where they happen: a missing file, bad input, no network - a clear message, not a stack trace.
4. Short comments that say why, not what.

## Run it before saying it works

- Python: `python <file>` (a script with input: on a small example). Rust: `cargo new` then `cargo run`. C++: `g++ -std=c++17 -Wall -O2 <file>.cpp -o <name>` then run it (C: `gcc -std=c11`). JavaScript: `node <file>.js`. Go: `go run`. C#: `dotnet run`.
- HTML: Wumpy loads the page out of sight and hands back any errors.

A compile error or a crash is fixed and run again - never handed over with "you may need to fix". Say in one line how to run it, and what the constants at the top control.

## Games, in any language - the things that went wrong before

1. "I can't move" / "nothing moves". Keys are read where the game will get them: in HTML on `window` (`window.addEventListener('keydown', ...)`), not the canvas, with `e.preventDefault()` for arrows and space; in Python's tkinter bound on the root window with `focus_force()`. Arrows AND WASD. It starts on its own or on any key - never on a click nobody is told about.
2. "The cars are too fast". Movement uses time, not frames: each frame gets `dt` in seconds (capped at 0.05) and every speed is units PER SECOND times `dt`. A loop that moves things per frame runs twice as fast on a 120 Hz screen.
3. "Make the boats actually come". Everything is there from the first frame: fill each lane across the whole width when it is made, then keep spawning off-screen on a timer.
4. "Make it unlimited". The world is endless: make what is ahead as they advance, drop what is far behind, and the score is how far they got.
5. "I die when I get hit". Collisions every frame, with hitboxes a little smaller than the drawing. Death stops the game, shows the score and best score (kept between runs: localStorage, or a small file next to the program), and `R` or `Space` restarts with EVERYTHING reset - a fresh state, not patched old variables.
6. NO SOUND unless they ask. When they do: sound made in code (Web Audio beeps in HTML), started only after the first key, and `M` mutes.
7. The controls are on screen at the start ("Arrows/WASD to move, R to restart").

## Changing it afterwards

Read the file first (`cat` it, `Get-Content` on Windows) - never rewrite it from memory. Change only what they asked for (often one constant) and say what changed from what to what: "car speed 120 -> 70 px/s". Run it again after the change.
