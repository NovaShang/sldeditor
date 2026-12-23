/**
 * The size at which the drawing counts as 100%: screen px per drawing unit.
 *
 * Symbols are drawn small in drawing units (a breaker is 15 x 46, a label 7
 * high), so one px per unit was too small to read or to aim at. At two, a
 * breaker is 30 x 92 px and a label 14 px. A new drawing opens at this size, a
 * fit never goes past it, and the zoom readout counts from it.
 *
 * View only: coordinates, files and exports do not know about it. Change this
 * one number to change the starting size.
 */
export const FULL_SIZE = 2;
