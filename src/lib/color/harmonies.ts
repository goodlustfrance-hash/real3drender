function rgb(hex: string): number[] {
  if (!/^#[0-9a-f]{6}$/i.test(hex))
    throw Error("Utilisez une couleur hexadécimale #RRGGBB.");
  return [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16) / 255);
}
function hsl(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex),
    max = Math.max(r, g, b),
    min = Math.min(r, g, b),
    d = max - min,
    l = (max + min) / 2;
  const h =
    d === 0
      ? 0
      : max === r
        ? ((g - b) / d + (g < b ? 6 : 0)) / 6
        : max === g
          ? ((b - r) / d + 2) / 6
          : ((r - g) / d + 4) / 6;
  return [h, d === 0 ? 0 : d / (1 - Math.abs(2 * l - 1)), l];
}
function fromHsl(h: number, s: number, l: number): string {
  const f = (n: number) => {
    const k = (n + h * 12) % 12;
    return l - s * Math.min(l, 1 - l) * Math.max(-1, Math.min(k - 3, 9 - k, 1));
  };
  return (
    "#" +
    [f(0), f(8), f(4)]
      .map((v) =>
        Math.round(v * 255)
          .toString(16)
          .padStart(2, "0"),
      )
      .join("")
  );
}
export function colorHarmonies(hex: string) {
  const [h, s, l] = hsl(hex),
    shift = (degrees: number) => fromHsl((h + degrees / 360 + 1) % 1, s, l);
  return {
    complementary: [hex, shift(180)],
    triadic: [hex, shift(120), shift(240)],
    analogous: [shift(-30), hex, shift(30)],
  };
}
/** CIELAB D65, computed from sRGB; nearest numeric swatch, not a physical colour guarantee. */
export function lab(hex: string): [number, number, number] {
  const [r, g, b] = rgb(hex).map((v) =>
    v <= 0.04045 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4,
  );
  const f = (t: number) =>
    t > 216 / 24389 ? Math.cbrt(t) : (t * 24389) / 3132 + 16 / 116;
  const x = f((r * 0.4124564 + g * 0.3575761 + b * 0.1804375) / 0.95047),
    y = f(r * 0.2126729 + g * 0.7151522 + b * 0.072175),
    z = f((r * 0.0193339 + g * 0.119192 + b * 0.9503041) / 1.08883);
  return [116 * y - 16, 500 * (x - y), 200 * (y - z)];
}
export function nearestColors<T extends { hex: string }>(
  hex: string,
  colors: T[],
  count = 5,
): Array<T & { distance: number }> {
  const source = lab(hex);
  return colors
    .map((color) => ({
      ...color,
      distance: Math.hypot(...lab(color.hex).map((v, i) => v - source[i])),
    }))
    .sort((a, b) => a.distance - b.distance)
    .slice(0, count);
}
