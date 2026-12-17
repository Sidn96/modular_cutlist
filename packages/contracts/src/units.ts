/** Engine lengths are integer tenths of a millimetre. */
export type Len = number;
/** Engine money is integer paise. */
export type Paise = number;

export const SCALE = 10;

export const toMm = (v: Len): number => v / SCALE;

/** "596.5", "596" — no trailing ".0". */
export const fmtMm = (v: Len): string => {
  const s = (v / SCALE).toFixed(1);
  return s.endsWith('.0') ? s.slice(0, -2) : s;
};

/** 759403 -> "₹7,594.03" */
export const fmtRupees = (p: Paise): string =>
  `₹${(p / 100).toLocaleString('en-IN', { minimumFractionDigits: 2, maximumFractionDigits: 2 })}`;
