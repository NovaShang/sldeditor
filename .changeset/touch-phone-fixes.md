---
'sldeditor': minor
---

Touch and phone fixes:

- Two-finger pinch now zooms around the fingers' midpoint and pans with them. A second finger still cancels the one-finger gesture in progress, and lifting one finger no longer moves the view; the remaining finger keeps panning.
- Box select on touch: on empty canvas, hold one finger still for 400 ms (a ring appears), then drag to draw the selection box. Dragging straight away still pans, and holding still for 700 ms still opens the context menu.
- Popover menus (view, more, drawing tools, file, export) stay inside the window on short screens: they flip to the side with more room, cap their height and scroll, and slide back from a side edge. While a bottom-bar menu is open the bar sits above floating host chrome. The context menu scrolls when it is taller than the screen.
- The selection toolbar is clamped inside the window, so rotate / mirror are never off-screen for a selection near an edge.
- Keyboard shortcuts are hidden in the context menu and tool menus on coarse pointers.
- On coarse pointers the wire tool snaps to a pin within 28 screen px (was 14) and taps a wire within 22 px (was 16); revealed pins are drawn at least 6 screen px across. Mouse behaviour is unchanged.
