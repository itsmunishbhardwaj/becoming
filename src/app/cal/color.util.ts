/** Small color helpers shared by the calendar views. */

function rgb(hex: string): { r: number; g: number; b: number } | null {
  if (!hex || !hex.startsWith('#') || hex.length < 7) return null;
  return {
    r: parseInt(hex.slice(1, 3), 16),
    g: parseInt(hex.slice(3, 5), 16),
    b: parseInt(hex.slice(5, 7), 16),
  };
}

/** Readable text color on top of a filled chip of the given color. */
export function textOn(hex: string): string {
  const c = rgb(hex);
  if (!c) return '#ffffff';
  const lum = c.r * 0.299 + c.g * 0.587 + c.b * 0.114;
  return lum > 165 ? '#2B2B2B' : '#ffffff';
}

/** Same color at a given alpha, for ghost (unlogged) slots. */
export function tint(hex: string, alpha: number, fallback = 'rgba(0,0,0,0.10)'): string {
  const c = rgb(hex);
  if (!c) return fallback;
  return `rgba(${c.r},${c.g},${c.b},${alpha})`;
}
