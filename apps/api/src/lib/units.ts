/** Rupees (may be fractional) to integer paise. */
export const rupeesToPaise = (rupees: number): number => Math.round(rupees * 100);
export const paiseToRupees = (paise: number): number => paise / 100;
/** Millimetres to integer tenths of a millimetre. */
export const mm = (value: number): number => Math.round(value * 10);
