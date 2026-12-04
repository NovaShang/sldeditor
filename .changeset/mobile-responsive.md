---
'sldeditor': minor
---

Phones and tablets:

- The property panel is a bottom sheet on phone-width editors (and in any editor too narrow for the floating column): at most half the height, collapsible by its handle or chevron, closed with ✕. It sits above the on-screen keyboard while one of its fields is focused, and the canvas pans so the selection stays visible above it. The selection toolbar stays clear of it.
- On a coarse pointer: text fields, selects and text areas are 16px (iOS no longer zooms the page when one takes focus), menu rows are 44px tall, the panel's colour swatches, steppers and segmented choices are finger-sized, and the quick-start card's close button has a 44px target.
- Touch wording on a coarse pointer for the quick-start card and the tool hints ("tap", "pinch to zoom", no "right-click" or "library on the left"), in all 11 languages.
- New `menuItems` prop: host entries for the phone bottom bar's More (⋯) menu. While that bar shows it carries `data-ole-unified-bar`, so a host can fold its own floating buttons into the menu.
