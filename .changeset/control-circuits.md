---
"sldeditor": minor
---

Circuit diagrams: a coil, its contacts and its main contacts are one device. Its card lists where every contact is and what it is for, what is still free, and renames all of them at once. New circuit drawings number their current paths and print the contact index under each coil (`meta.contactIndex`), on the canvas and in SVG, PNG, PDF and DXF. A wire let go in the open asks which part goes there; a holding contact is wired at both ends. The toolbar has cells for contacts and coils; rails and junctions are in the menu of the wire cell. The check says when more contacts are drawn than a device has, and when two devices share a name or two contacts their numbers. The bar beside a selection is out of sight while a pan would carry it over a panel.
