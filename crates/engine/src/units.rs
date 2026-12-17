//! Internal length unit: integer tenths of a millimetre.
//!
//! Every manufacturing calculation works on integers so results are exact and
//! identical on every machine. Convert at the boundary: [`mm`] when reading
//! input, [`fmt_mm`] when displaying.

/// Length in tenths of a millimetre.
pub type Len = i64;
/// Money in paise (1/100 rupee).
pub type Paise = i64;

pub const SCALE: i64 = 10;

/// Decimal inputs such as 596.55 are stored as 596.5499999…; nudge by far less
/// than one unit so they round the way a person reading the number expects.
const NUDGE: f64 = 1e-6;

fn round_scaled(value: f64, scale: f64) -> i64 {
    let x = value * scale;
    (x + NUDGE.copysign(x)).round() as i64
}

/// Millimetres (may be fractional) to internal units, rounding half away from zero.
pub fn mm(value: f64) -> Len {
    round_scaled(value, SCALE as f64)
}

/// Rupees (may be fractional) to paise.
pub fn rupees(value: f64) -> Paise {
    round_scaled(value, 100.0)
}

/// Display a length in mm without a trailing ".0".
pub fn fmt_mm(value: Len) -> String {
    let sign = if value < 0 { "-" } else { "" };
    let v = value.abs();
    let whole = v / SCALE;
    let frac = v % SCALE;
    if frac == 0 {
        format!("{sign}{whole}")
    } else {
        format!("{sign}{whole}.{frac}")
    }
}

/// Integer division of non-negative `a` by positive `b`, rounding half up.
pub fn div_round(a: i64, b: i64) -> i64 {
    debug_assert!(a >= 0 && b > 0);
    (2 * a + b) / (2 * b)
}

#[cfg(test)]
mod tests {
    use super::*;

    #[test]
    fn converts_and_formats() {
        assert_eq!(mm(18.0), 180);
        assert_eq!(mm(0.5), 5);
        assert_eq!(mm(596.55), 5966);
        assert_eq!(fmt_mm(5965), "596.5");
        assert_eq!(fmt_mm(5960), "596");
        assert_eq!(fmt_mm(-5), "-0.5");
        assert_eq!(rupees(12.5), 1250);
    }

    #[test]
    fn div_round_halves_up() {
        assert_eq!(div_round(5, 2), 3);
        assert_eq!(div_round(4, 2), 2);
        assert_eq!(div_round(5940, 2), 2970);
        assert_eq!(div_round(10, 3), 3);
        assert_eq!(div_round(11, 3), 4);
    }
}
