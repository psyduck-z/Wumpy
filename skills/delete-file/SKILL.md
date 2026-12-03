---
name: delete-file
description: Delete the file they mean - usually the one Wumpy just made - into the bin rather than for good, then prove it is gone. Use when they say "delete that file", "delete it", "remove the tetris html", or name a file to get rid of.
triggers: delete that file, delete the file, delete it, delete this file, remove that file, remove the file, get rid of the file, trash it, bin it
argument-hint: <which file>
aliases: delete file, remove file
---
# Delete a file

Delete the file they mean: $ARGUMENTS

## Which file

"That file", "it", "the tetris html" almost always means a file Wumpy wrote in this chat - the path is in an earlier reply ("Here Wumpy wrote ~/Downloads/tetris.html"). Take that path. Do not ask "which file?" when the conversation already says; that is what made them repeat "delete the file / the file that is the tetris html / delete it".

Only if nothing in the chat matches: search the likely folder (`ls -t ~/Downloads | head` or `Get-ChildItem ~/Downloads | Sort LastWriteTime -Desc | Select -First 10`) and name what you found. Two or more could match: list them and ask which, in one line.

## How

Send it to the bin, so a mistake can be undone:

- Linux: `gio trash "<full path>" && test ! -e "<full path>" && echo "gone"` - prints "gone" when it is in the bin and no longer there.
- Windows: `Add-Type -AssemblyName Microsoft.VisualBasic; [Microsoft.VisualBasic.FileIO.FileSystem]::DeleteFile('<full path>', 'OnlyErrorDialogs', 'SendToRecycleBin'); Test-Path '<full path>'` - should print False.

One exact path per command. Never a wildcard, never a folder unless they said the folder, never `rm -rf`.

## Answer

"Moved ~/Downloads/tetris.html to the bin." If they want it gone for good, they will say so - then `rm "<full path>"`. If it was already gone, say that, not "deleted".
