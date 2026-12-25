// Numbers the way the game writes them. On its own, so that a page can use it
// without the rest of the reader.

/** The letters of the game's colors, §G for green and so on. */
export const COLOR_LETTER = /[YHGRBWLTCOgbt]/;

/** A number the way the game's `|+=%1` style codes ask for it: + green when
 * positive (- the other way around), = with its sign, % as a percentage,
 * %% with a percent sign only, * with K and M for thousands and millions, a
 * digit for the decimals, a letter for the color. */
export function formatNumber(value: number, format = ""): string {
  const percent = format.includes("%%") ? "sign" : format.includes("%") ? "times" : null;
  const digits = /\d/.exec(format)?.[0];
  const full = percent === "times" ? value * 100 : value;
  const [size, unit] = !format.includes("*") || Math.abs(full) < 1000 ? [1, ""] : Math.abs(full) < 1e6 ? [1000, "K"] : [1e6, "M"];
  const shown = full / size;
  const decimals = digits === undefined ? 2 : Number(digits);
  let text = rounded(Math.abs(shown), decimals);
  if (text.includes(".")) text = text.replace(/\.?0+$/, "");
  const zero = Number(text) === 0;
  // A plus sign only where the game writes one; a minus always.
  const sign = zero ? "" : value < 0 ? "-" : format.includes("=") ? "+" : "";
  const whole = `${sign}${text.replace(/\B(?=(\d{3})+(?!\d))/g, text.includes(".") ? "" : ",")}${unit}${percent ? "%" : ""}`;
  const letter = COLOR_LETTER.exec(format)?.[0];
  if (/[+-]/.test(format) && !zero) return paint(whole, value > 0 === !format.includes("-") ? "G" : "R");
  return letter ? paint(whole, letter) : whole;
}

/** As the game rounds: what is exactly halfway goes to the even digit, 0.25 to
 * 0.2. Halfway there is only at eighths, quarters and the like. */
function rounded(size: number, decimals: number): string {
  const halfway = (size * 2 ** (decimals + 1)) % 2 === 1;
  const below = Math.floor(size * 10 ** decimals);
  return halfway && below % 2 === 0 ? (below / 10 ** decimals).toFixed(decimals) : size.toFixed(decimals);
}

export const paint = (text: string, color: string) => (text ? `§${color}${text}§!` : text);
