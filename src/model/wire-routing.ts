import type { DiagramFile } from './types';

/** Whether automatic wires go round what is in their way (`meta.wireRouting`). */
export const routesAround = (d: DiagramFile): boolean => d.meta?.wireRouting === 'around';
