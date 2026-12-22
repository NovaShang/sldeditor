---
'sldeditor': minor
---

- Select all (Ctrl/Cmd+A and the canvas menu) selects everything drawn: buses, junctions, notes, frames and tables as well as devices, so copy, paste and delete after it are complete.
- Numeric fields read a comma as the decimal mark in every language and browser: `7,4` is 7.4 and `0,4` kV is 0.4 kV. `1.250,5` is 1250.5. Text that could mean two values, such as `1,250`, is not guessed: like anything that is not a number it stays in the box, marked, with a line that says what to write, and the drawing keeps the old value.
- The quick-start card no longer covers a drawing. It shows on a blank canvas only and leaves as soon as something is drawn or loaded. `useOnboarding` is unchanged; `reset()` still brings the card back.
- `data-ole-occludes`, the attribute that keeps fits clear of a side panel, is now documented for host panels, and an empty canvas is centred beside the panel too.
- Symbol search knows the everyday trade words of all 11 languages, lists partial matches of longer queries below the full ones, and says when a symbol exists only in the other drawing type, with a button to switch.
