---
'sldeditor': patch
---

DXF text keeps ×, ², Cyrillic, Greek, accented, Hebrew/Arabic and CJK characters: the file now declares a STANDARD text style on a TrueType font (and a CJK style for Han/kana text) instead of leaving readers on `txt.shx`, which drew them as "?". The drawing check no longer reports a protective-earth network (PE bar, PE continuations, bonding tied to an earth electrode or named as earth) as unsupplied; loads wired only to earth are still flagged. Single-letter tool hotkeys now cancel the browser default, so Firefox's find-as-you-type no longer opens on the same keystroke.
