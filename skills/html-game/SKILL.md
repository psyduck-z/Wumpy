---
name: html-game
description: Build a browser game as one HTML file in their Downloads folder that works the first time - moves on the keys, runs at the same speed on every screen, never runs out of level, ends when you die and restarts on a key. Use when they ask for a game like crossy road, tetris, snake, pong or flappy bird, or to fix or change one.
triggers: html game, a game in, crossy road, tetris, snake game, flappy bird, pong, breakout, space invaders, platformer, make a game, make me a game, i can't move, nothing moves
argument-hint: <game, and anything special about it>
aliases: game maker, make a game
---
# HTML game

Make this game: $ARGUMENTS

One file: `~/Downloads/<game-name>.html` (on Windows, their Downloads folder from the facts). Plain HTML, CSS and JavaScript in it - no libraries, no CDN, no images or sounds from the web - so it works offline the moment it opens.

## The things that went wrong before, and the rule for each

1. "I can't move" / "nothing moves". Listen for keys on `window` (`window.addEventListener('keydown', ...)`), not on the canvas, which never has focus. Call `e.preventDefault()` for arrows and space so the page does not scroll. Support arrows AND WASD. The game starts on its own or on any key - never on a click the player is not told about.
2. "The cars are too fast". Movement must use time, not frames: the loop is `requestAnimationFrame`, each frame gets `dt` in seconds (capped at 0.05), and every speed is pixels PER SECOND times `dt`. A loop that moves things per frame runs twice as fast on a 120 Hz screen, which is what their MacBook has.
3. Every number they might want changed - speeds, gaps, spawn rates, lives - is in one `const CONFIG = { ... }` at the top of the script, with units in a comment. "Make the cars slower" is then a one-line change.
4. "Make the boats actually come". Every lane is full from the first frame: fill each lane with its objects across the whole width when a lane is created, then keep spawning off-screen on a timer. Nothing waits for its first spawn.
5. "Make it unlimited". The world is endless: generate rows ahead of the player as they advance, delete rows far behind, and the score is how far they got.
6. "I die when I get hit". Collisions are checked every frame with hitboxes a little smaller than the drawing (fair, not pixel-perfect). Death stops the game, shows the score and best score (kept in localStorage), and `R` or `Space` restarts with EVERYTHING reset - a fresh state object, not patched old variables.
7. NO SOUND unless they ask for it. When they do: Web Audio beeps generated in code, started only after the first key press, and `M` mutes.

## How

1. Write the whole file in one go. Show the controls on screen at the start ("Arrows/WASD to move, R to restart").
2. Wumpy plays a page out of sight after it is written and hands back any errors: fix every one before saying it works.
3. Say in one line how to play and what CONFIG holds.

## Changing it afterwards

Read the file first (`cat` it) - never rewrite it from memory. Change only what they asked for (usually a CONFIG number) and say which value changed from what to what: "car speed 120 -> 70 px/s".
