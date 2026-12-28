/**
 * Circuits (feeders) of a single-line diagram: reading them off the drawing,
 * adding one, changing their order.
 */

export { circuitOf, listCircuits, type Circuit } from './circuit-list';
export { CIRCUIT_LOADS, moveCircuit, planCircuit, takesPower, type NewCircuit, type PlannedCircuit } from './circuit-edit';
