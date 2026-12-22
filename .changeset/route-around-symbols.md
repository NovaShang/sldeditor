---
'sldeditor': minor
---

New automatic wires no longer run through symbols. A wire leaves its pin the way the pin faces, never back into its own symbol or along its outline, goes round devices, pins it is not joined to and other conductors, keeps a visible distance to symbols where there is room, and takes the side without a device name where there is a choice.

Existing drawings open with every line where it was. The drawing check lists wires that cross a symbol or lie on another wire as notes, and "Re-route wires" draws them round in one undo step; a path drawn by hand is replaced only through that wire's own button. Wires of a device that is moved, turned, resized or replaced are routed the new way too.

Format: `meta.wireRouting: 'around'` turns the routing on for a document and `route: 'plain'` on a wire keeps its old line. The editor writes both with the first edit that needs them, never on opening; older versions ignore them. New for hosts: `store.rerouteWires(ids)`, `findReroutable`, `keepWireRoutes` (for putting an older version back through `dispatch`), `HealthIssue.reroute` and the `wire-along` check.

The wire you pull and the wires of a device you drag show the route they will have; a new wire that could only run across a symbol turns amber. With the wire tool, a press on a device starts at its nearest pin. Pulling a pin along its own wire no longer leaves an invisible joint.
