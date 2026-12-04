---
'sldeditor': patch
---

A `layout` entry for something that is not an element (a device removed without its placement, a bus position written into `layout`) no longer sticks as error E004 on every compile: the editor drops such entries when a document is loaded and after every dispatch. New export `pruneStaleLayout` for hosts that edit documents outside the store.
