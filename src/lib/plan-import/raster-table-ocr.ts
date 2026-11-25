/** Retire les longues réglures sur une COPIE destinée à l'OCR d'un tableau.
 * Les pixels et les segments utilisés pour reconstruire le bâtiment restent intacts.
 * Les petits traits des caractères ne satisfont pas la longueur minimale. */
export function withoutTableRules(pixels: Uint8ClampedArray, width: number, height: number): Uint8ClampedArray {
  const result = new Uint8ClampedArray(pixels);
  const ink = new Uint8Array(width * height);
  const erase = new Uint8Array(ink.length);
  for (let i = 0; i < ink.length; i++) ink[i] = Math.min(pixels[i * 4], pixels[i * 4 + 1], pixels[i * 4 + 2]) < 190 ? 1 : 0;
  for (const vertical of [false, true]) {
    const along = vertical ? height : width, across = vertical ? width : height;
    const minimum = Math.max(80, along * 0.15);
    const index = (a: number, b: number) => vertical ? b * width + a : a * width + b;
    for (let a = 0; a < across; a++) {
      let start = -1;
      for (let b = 0; b <= along; b++) {
        if (b < along && ink[index(a, b)]) { if (start < 0) start = b; continue; }
        if (start < 0) continue;
        if (b - start >= minimum) {
          for (let k = start; k < b; k++) for (let d = -2; d <= 2; d++) {
            if (a + d >= 0 && a + d < across) erase[index(a + d, k)] = 1;
          }
        }
        start = -1;
      }
    }
  }
  for (let i = 0; i < erase.length; i++) if (erase[i]) result[i * 4] = result[i * 4 + 1] = result[i * 4 + 2] = 255;
  return result;
}
