/**
 * Renders a `<circle>` per terminal at its world coords. Hidden by default;
 * the wire tool reveals them via the `.tool-wire` class on the canvas root.
 * In select mode, terminals on currently-selected elements are also revealed
 * so the user can grab one to drag-connect without switching tools.
 * `data-connected` distinguishes solid (connected) from hollow (dangling).
 * PE / N pins (`data-role`) are drawn a size smaller: they sit on the body
 * outline, secondary to the main terminals at the ends of the leads.
 *
 * Selected stretchable elements (e.g. busbar) get their terminals suppressed
 * here because `BusHandles` already draws a larger grip at the same world
 * coords — showing both produces visible "double" control points.
 */

import { useEditorStore } from '../store';

export function TerminalLayer() {
  const terminals = useEditorStore((s) => s.internal.terminals);
  const terminalToNode = useEditorStore((s) => s.internal.terminalToNode);
  const wireFrom = useEditorStore((s) => s.wireFromTerminal);
  const selection = useEditorStore((s) => s.selection);

  const selectionSet = new Set<string>(selection);

  return (
    <g className="ole-terminal-layer">
      {Array.from(terminals.values()).map((t) => {
        const nodeId = terminalToNode.get(t.ref);
        const connected = nodeId !== undefined;
        const isOrigin = wireFrom === t.ref;
        const onSelected = selectionSet.has(t.elementId);
        return (
          <circle
            key={t.ref}
            cx={t.world[0]}
            cy={t.world[1]}
            r={t.role ? 2.25 : 3}
            data-element-id={t.elementId}
            data-terminal-id={t.ref}
            data-node-id={nodeId}
            data-connected={connected ? 'true' : 'false'}
            data-active={isOrigin ? 'true' : undefined}
            data-role={t.role}
            data-on-selected={onSelected ? 'true' : undefined}
            className="ole-terminal"
          />
        );
      })}
    </g>
  );
}
