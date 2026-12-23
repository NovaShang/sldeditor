/** Whether a junction with this many wires on it is drawn as a dot: where three
 *  or more meet, and where none is (it would be on the drawing unseen). */
export const showsDot = (degree: number): boolean => degree >= 3 || degree === 0;
