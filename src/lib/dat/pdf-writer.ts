// Écriture de PDF RÉELS (ticket « COUPES / FAÇADES + DAT PDF »).
//
// Pourquoi un écrivain maison plutôt qu'une bibliothèque : le projet n'embarque aucune bibliothèque
// d'ÉCRITURE de PDF (pdfjs-dist ne sait que LIRE) et le DAT n'a besoin que de ce qu'un dossier
// d'architecte contient réellement — du texte, des traits, des aplats et quelques images. Tout est
// vectoriel : le texte est du vrai texte PDF (sélectionnable, cherchable, net à n'importe quel
// zoom), jamais une page HTML rebaptisée « PDF » ni une capture d'écran collée dans une page.
//
// Deux conventions assumées, pour que le code de mise en page reste lisible :
//   - l'origine est EN HAUT À GAUCHE (comme un canvas), alors que PDF compte depuis le bas : la
//     conversion est faite ici, une seule fois, et nulle part ailleurs ;
//   - les polices sont les polices STANDARD du format (Helvetica), donc aucun fichier de police à
//     embarquer et aucun risque de texte illisible chez le lecteur.
import { Buffer } from "node:buffer";

export type PageFormat = "A4" | "A3";
export type Orientation = "portrait" | "landscape";
export type RGB = [number, number, number];
export type FontWeight = "regular" | "bold";

/** Dimensions en POINTS PostScript (1 pt = 1/72"), les seules unités que connaît un PDF. */
const FORMATS: Record<PageFormat, [number, number]> = { A4: [595.28, 841.89], A3: [841.89, 1190.55] };

// --- Largeurs de caractères (AFM standard des polices de base) ----------------------------------
//
// Nécessaires pour centrer, aligner à droite, tronquer et couper les lignes : sans elles, toute
// mise en page devient de la devinette. Les lettres accentuées ont, dans ces polices, EXACTEMENT la
// largeur de leur lettre de base — « é » mesure comme « e » — d'où la normalisation ci-dessous.
const HELVETICA: Record<string, number> = { " ": 278, "!": 278, '"': 355, "#": 556, $: 556, "%": 889, "&": 667, "'": 191, "(": 333, ")": 333, "*": 389, "+": 584, ",": 278, "-": 333, ".": 278, "/": 278, ":": 278, ";": 278, "<": 584, "=": 584, ">": 584, "?": 556, "@": 1015, A: 667, B: 667, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 500, K: 667, L: 556, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, "[": 278, "\\": 278, "]": 278, "^": 469, _: 556, "`": 333, a: 556, b: 556, c: 500, d: 556, e: 556, f: 278, g: 556, h: 556, i: 222, j: 222, k: 500, l: 222, m: 833, n: 556, o: 556, p: 556, q: 556, r: 333, s: 500, t: 278, u: 556, v: 500, w: 722, x: 500, y: 500, z: 500, "{": 334, "|": 260, "}": 334, "~": 584, "°": 400, "€": 556, "’": 191, "«": 556, "»": 556, "—": 1000, "–": 556 };
const HELVETICA_BOLD: Record<string, number> = { ...HELVETICA, "'": 238, '"': 474, "!": 333, "?": 611, "&": 722, "@": 975, "(": 333, ")": 333, ":": 333, ";": 333, "[": 333, "]": 333, "’": 238, A: 722, B: 722, C: 722, D: 722, E: 667, F: 611, G: 778, H: 722, I: 278, J: 556, K: 722, L: 611, M: 833, N: 722, O: 778, P: 667, Q: 778, R: 722, S: 667, T: 611, U: 722, V: 667, W: 944, X: 667, Y: 667, Z: 611, a: 556, b: 611, c: 556, d: 611, e: 556, f: 333, g: 611, h: 611, i: 278, j: 278, k: 556, l: 278, m: 889, n: 611, o: 611, p: 611, q: 611, r: 389, s: 556, t: 333, u: 611, v: 556, w: 778, x: 556, y: 556, z: 500 };

const ACCENTS: Record<string, string> = { à: "a", â: "a", ä: "a", á: "a", ã: "a", ç: "c", è: "e", é: "e", ê: "e", ë: "e", î: "i", ï: "i", í: "i", ô: "o", ö: "o", ó: "o", õ: "o", ù: "u", û: "u", ü: "u", ú: "u", ÿ: "y", ñ: "n", À: "A", Â: "A", Ä: "A", Á: "A", Ç: "C", È: "E", É: "E", Ê: "E", Ë: "E", Î: "I", Ï: "I", Ô: "O", Ö: "O", Ù: "U", Û: "U", Ü: "U", Ñ: "N" };

export function charWidth(char: string, weight: FontWeight): number {
  const table = weight === "bold" ? HELVETICA_BOLD : HELVETICA;
  return table[char] ?? table[ACCENTS[char] ?? ""] ?? 556;
}

/** Largeur d'un texte, en points, pour une taille de police donnée. */
export function measureText(text: string, size: number, weight: FontWeight = "regular"): number {
  let total = 0;
  for (const char of text) total += charWidth(char, weight);
  return (total * size) / 1000;
}

/** Tronque au milieu plutôt qu'à la fin quand un libellé dépasse : la fin d'un nom de planche ou
 *  d'un nom de fichier porte souvent l'information la plus distinctive. */
export function truncateToWidth(text: string, maxWidth: number, size: number, weight: FontWeight = "regular"): string {
  if (measureText(text, size, weight) <= maxWidth) return text;
  let result = text;
  while (result.length > 1 && measureText(`${result}…`, size, weight) > maxWidth) result = result.slice(0, -1);
  return `${result}…`;
}

export function wrapText(text: string, maxWidth: number, size: number, weight: FontWeight = "regular"): string[] {
  const lines: string[] = [];
  for (const paragraph of text.split("\n")) {
    let current = "";
    for (const word of paragraph.split(/\s+/).filter(Boolean)) {
      const candidate = current ? `${current} ${word}` : word;
      if (measureText(candidate, size, weight) <= maxWidth) { current = candidate; continue; }
      if (current) lines.push(current);
      current = measureText(word, size, weight) <= maxWidth ? word : truncateToWidth(word, maxWidth, size, weight);
    }
    lines.push(current);
  }
  return lines;
}

// --- Encodage du texte --------------------------------------------------------------------------
//
// WinAnsiEncoding (≈ CP1252) couvre tout le français. Latin-1 suffit pour les accents ; seuls
// quelques caractères typographiques ont un code propre à CP1252, traduits explicitement ici. Tout
// ce qui reste hors table devient « ? » plutôt qu'un octet arbitraire qui afficherait n'importe
// quel glyphe.
const WIN_ANSI: Record<string, number> = { "€": 128, "‚": 130, "„": 132, "…": 133, "†": 134, "‡": 135, "‰": 137, "‹": 139, "Œ": 140, "‘": 145, "’": 146, "“": 147, "”": 148, "•": 149, "–": 150, "—": 151, "™": 153, "›": 155, "œ": 156, "Ÿ": 159 };

function encodeWinAnsi(text: string): Buffer {
  const bytes: number[] = [];
  for (const char of text) {
    const mapped = WIN_ANSI[char];
    if (mapped !== undefined) { bytes.push(mapped); continue; }
    const code = char.codePointAt(0) ?? 63;
    bytes.push(code <= 0xff ? code : 63);
  }
  return Buffer.from(bytes);
}

/** Échappe puis encode une chaîne en littéral PDF. `(`, `)` et `\` DOIVENT être échappés, sinon le
 *  fichier devient illisible pour tout lecteur — c'est la cause classique du « PDF corrompu ». */
function pdfString(text: string): Buffer {
  const escaped = text.replace(/([\\()])/g, "\\$1").replace(/[\r\n]+/g, " ");
  return Buffer.concat([Buffer.from("("), encodeWinAnsi(escaped), Buffer.from(")")]);
}

const num = (value: number): string => {
  const rounded = Math.round(value * 1000) / 1000;
  return Object.is(rounded, -0) ? "0" : String(rounded);
};

export interface TextStyle { size?: number; weight?: FontWeight; color?: RGB; align?: "left" | "center" | "right"; letterSpacing?: number }
export interface StrokeStyle { color?: RGB; width?: number; dash?: [number, number] }
export interface FillStyle { color?: RGB }

export interface EmbeddedImage { id: string; width: number; height: number }

export class PdfPage {
  readonly width: number;
  readonly height: number;
  private readonly parts: string[] = [];
  private readonly used = new Set<string>();

  constructor(width: number, height: number) { this.width = width; this.height = height; }

  /** Conversion de l'origine « haut-gauche » (mise en page) vers l'origine PDF « bas-gauche ». */
  private y(value: number): number { return this.height - value; }

  private applyStroke(style: StrokeStyle | undefined): void {
    const color = style?.color ?? [0, 0, 0];
    this.parts.push(`${num(color[0])} ${num(color[1])} ${num(color[2])} RG`);
    this.parts.push(`${num(style?.width ?? 0.6)} w`);
    this.parts.push(style?.dash ? `[${num(style.dash[0])} ${num(style.dash[1])}] 0 d` : "[] 0 d");
  }

  private applyFill(color: RGB): void { this.parts.push(`${num(color[0])} ${num(color[1])} ${num(color[2])} rg`); }

  text(x: number, y: number, value: string, style: TextStyle = {}): void {
    if (!value) return;
    const size = style.size ?? 9;
    const weight = style.weight ?? "regular";
    const width = measureText(value, size, weight);
    const left = style.align === "center" ? x - width / 2 : style.align === "right" ? x - width : x;
    this.used.add(weight === "bold" ? "F2" : "F1");
    this.applyFill(style.color ?? [0, 0, 0]);
    this.parts.push("BT");
    if (style.letterSpacing) this.parts.push(`${num(style.letterSpacing)} Tc`);
    this.parts.push(`/${weight === "bold" ? "F2" : "F1"} ${num(size)} Tf`);
    this.parts.push(`1 0 0 1 ${num(left)} ${num(this.y(y))} Tm`);
    this.parts.push(`${pdfString(value).toString("latin1")} Tj`);
    if (style.letterSpacing) this.parts.push("0 Tc");
    this.parts.push("ET");
  }

  /** Écrit un paragraphe et renvoie la hauteur RÉELLEMENT consommée : c'est ce qui permet à la mise
   *  en page d'enchaîner les blocs sans jamais les superposer ni laisser de page à moitié vide. */
  paragraph(x: number, y: number, value: string, options: TextStyle & { maxWidth: number; lineHeight?: number }): number {
    const size = options.size ?? 9;
    const lineHeight = options.lineHeight ?? size * 1.45;
    const lines = wrapText(value, options.maxWidth, size, options.weight ?? "regular");
    lines.forEach((line, index) => { this.text(x, y + index * lineHeight, line, options); });
    return lines.length * lineHeight;
  }

  line(x1: number, y1: number, x2: number, y2: number, style?: StrokeStyle): void {
    this.applyStroke(style);
    this.parts.push(`${num(x1)} ${num(this.y(y1))} m ${num(x2)} ${num(this.y(y2))} l S`);
  }

  rect(x: number, y: number, width: number, height: number, options: { stroke?: StrokeStyle; fill?: RGB } = {}): void {
    if (options.fill) {
      this.applyFill(options.fill);
      this.parts.push(`${num(x)} ${num(this.y(y + height))} ${num(width)} ${num(height)} re f`);
    }
    if (options.stroke || !options.fill) {
      this.applyStroke(options.stroke);
      this.parts.push(`${num(x)} ${num(this.y(y + height))} ${num(width)} ${num(height)} re S`);
    }
  }

  polygon(points: Array<{ x: number; y: number }>, options: { stroke?: StrokeStyle; fill?: RGB; close?: boolean } = {}): void {
    if (points.length < 2) return;
    const path = points.map((point, index) => `${num(point.x)} ${num(this.y(point.y))} ${index === 0 ? "m" : "l"}`).join(" ");
    if (options.fill) {
      this.applyFill(options.fill);
      this.parts.push(`${path} h f`);
    }
    if (options.stroke || !options.fill) {
      this.applyStroke(options.stroke);
      this.parts.push(`${path}${options.close === false ? "" : " h"} S`);
    }
  }

  circle(cx: number, cy: number, radius: number, options: { stroke?: StrokeStyle; fill?: RGB } = {}): void {
    const k = radius * 0.5523;
    const y = this.y(cy);
    const path = `${num(cx - radius)} ${num(y)} m ${num(cx - radius)} ${num(y + k)} ${num(cx - k)} ${num(y + radius)} ${num(cx)} ${num(y + radius)} c ${num(cx + k)} ${num(y + radius)} ${num(cx + radius)} ${num(y + k)} ${num(cx + radius)} ${num(y)} c ${num(cx + radius)} ${num(y - k)} ${num(cx + k)} ${num(y - radius)} ${num(cx)} ${num(y - radius)} c ${num(cx - k)} ${num(y - radius)} ${num(cx - radius)} ${num(y - k)} ${num(cx - radius)} ${num(y)} c`;
    if (options.fill) { this.applyFill(options.fill); this.parts.push(`${path} f`); }
    if (options.stroke || !options.fill) { this.applyStroke(options.stroke); this.parts.push(`${path} S`); }
  }

  /** Place une image DÉJÀ embarquée dans le document (voir PdfDocument.embedJpeg). Le rapport
   *  hauteur/largeur est préservé par `fitImage` côté appelant : jamais une image déformée. */
  image(image: EmbeddedImage, x: number, y: number, width: number, height: number): void {
    this.used.add(image.id);
    this.parts.push("q");
    this.parts.push(`${num(width)} 0 0 ${num(height)} ${num(x)} ${num(this.y(y + height))} cm`);
    this.parts.push(`/${image.id} Do`);
    this.parts.push("Q");
  }

  /** Découpe tout ce qui est dessiné par `draw` au rectangle donné : un plan ne peut donc jamais
   *  déborder de son cadre sur le cartouche ou sur la planche voisine. */
  clipped(x: number, y: number, width: number, height: number, draw: () => void): void {
    this.parts.push("q");
    this.parts.push(`${num(x)} ${num(this.y(y + height))} ${num(width)} ${num(height)} re W n`);
    draw();
    this.parts.push("Q");
  }

  contentStream(): string { return this.parts.join("\n"); }
  resourceIds(): string[] { return [...this.used]; }
}

/** Cadre un rectangle source DANS un rectangle cible sans jamais le déformer. */
export function fitImage(source: { width: number; height: number }, box: { x: number; y: number; width: number; height: number }): { x: number; y: number; width: number; height: number } {
  const ratio = Math.min(box.width / source.width, box.height / source.height);
  const width = source.width * ratio;
  const height = source.height * ratio;
  return { x: box.x + (box.width - width) / 2, y: box.y + (box.height - height) / 2, width, height };
}

interface ImageEntry extends EmbeddedImage { bytes: Buffer }

export class PdfDocument {
  private readonly pages: PdfPage[] = [];
  private readonly images: ImageEntry[] = [];
  readonly title: string;
  readonly author: string;

  constructor(meta: { title: string; author: string } = { title: "Document", author: "Real3DRender" }) {
    this.title = meta.title;
    this.author = meta.author;
  }

  addPage(format: PageFormat = "A4", orientation: Orientation = "portrait"): PdfPage {
    const [short, long] = FORMATS[format];
    const page = orientation === "landscape" ? new PdfPage(long, short) : new PdfPage(short, long);
    this.pages.push(page);
    return page;
  }

  pageCount(): number { return this.pages.length; }

  /** Embarque une image JPEG telle quelle (filtre DCTDecode) : aucun ré-encodage, donc aucune perte
   *  de qualité et aucune dépendance de décodage. Les autres formats sont convertis en amont (voir
   *  dat-assets.ts) — un PNG ne peut pas être collé tel quel dans un PDF. */
  embedJpeg(bytes: Buffer): EmbeddedImage | null {
    const size = readJpegSize(bytes);
    if (!size) return null;
    const entry: ImageEntry = { id: `Im${this.images.length + 1}`, width: size.width, height: size.height, bytes };
    this.images.push(entry);
    return { id: entry.id, width: entry.width, height: entry.height };
  }

  toBuffer(): Buffer {
    const objects: Buffer[] = [];
    const add = (content: Buffer | string): number => { objects.push(typeof content === "string" ? Buffer.from(content, "latin1") : content); return objects.length; };

    const fontRegular = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica /Encoding /WinAnsiEncoding >>");
    const fontBold = add("<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica-Bold /Encoding /WinAnsiEncoding >>");
    const imageObjects = new Map<string, number>();
    for (const image of this.images) {
      const header = `<< /Type /XObject /Subtype /Image /Width ${image.width} /Height ${image.height} /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${image.bytes.length} >>\nstream\n`;
      imageObjects.set(image.id, add(Buffer.concat([Buffer.from(header, "latin1"), image.bytes, Buffer.from("\nendstream", "latin1")])));
    }

    const pagesObjectNumber = objects.length + 1 + this.pages.length * 2;
    const pageNumbers: number[] = [];
    for (const page of this.pages) {
      const stream = Buffer.from(page.contentStream(), "latin1");
      const contentNumber = add(Buffer.concat([Buffer.from(`<< /Length ${stream.length} >>\nstream\n`, "latin1"), stream, Buffer.from("\nendstream", "latin1")]));
      const used = page.resourceIds();
      const xobjects = used.filter((id) => id.startsWith("Im"));
      const resources = `<< /Font << /F1 ${fontRegular} 0 R /F2 ${fontBold} 0 R >>${xobjects.length > 0 ? ` /XObject << ${xobjects.map((id) => `/${id} ${imageObjects.get(id)} 0 R`).join(" ")} >>` : ""} >>`;
      pageNumbers.push(add(`<< /Type /Page /Parent ${pagesObjectNumber} 0 R /MediaBox [0 0 ${num(page.width)} ${num(page.height)}] /Resources ${resources} /Contents ${contentNumber} 0 R >>`));
    }
    const pagesNumber = add(`<< /Type /Pages /Count ${this.pages.length} /Kids [${pageNumbers.map((number) => `${number} 0 R`).join(" ")}] >>`);
    const infoNumber = add(Buffer.concat([Buffer.from("<< /Title ", "latin1"), pdfString(this.title), Buffer.from(" /Author ", "latin1"), pdfString(this.author), Buffer.from(" /Producer (Real3DRender) /Creator (Real3DRender DAT) >>", "latin1")]));
    const catalogNumber = add(`<< /Type /Catalog /Pages ${pagesNumber} 0 R >>`);

    const chunks: Buffer[] = [Buffer.from("%PDF-1.4\n%\xE2\xE3\xCF\xD3\n", "latin1")];
    let offset = chunks[0].length;
    const offsets: number[] = [];
    objects.forEach((object, index) => {
      const body = Buffer.concat([Buffer.from(`${index + 1} 0 obj\n`, "latin1"), object, Buffer.from("\nendobj\n", "latin1")]);
      offsets.push(offset);
      offset += body.length;
      chunks.push(body);
    });
    const xrefOffset = offset;
    const xref = [`xref\n0 ${objects.length + 1}\n`, "0000000000 65535 f \n", ...offsets.map((value) => `${String(value).padStart(10, "0")} 00000 n \n`)].join("");
    chunks.push(Buffer.from(xref, "latin1"));
    chunks.push(Buffer.from(`trailer\n<< /Size ${objects.length + 1} /Root ${catalogNumber} 0 R /Info ${infoNumber} 0 R >>\nstartxref\n${xrefOffset}\n%%EOF\n`, "latin1"));
    return Buffer.concat(chunks);
  }
}

/** Lit la taille d'un JPEG dans ses marqueurs SOF. Sans elle, l'image serait placée avec des
 *  dimensions inventées et donc déformée — la déformation est précisément ce qu'un document
 *  technique ne peut pas se permettre. */
export function readJpegSize(bytes: Buffer): { width: number; height: number } | null {
  if (bytes.length < 4 || bytes[0] !== 0xff || bytes[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = bytes.readUInt16BE(offset + 2);
    // SOF0..SOF15, hors marqueurs non-« start of frame » (DHT 0xC4, JPG 0xC8, DAC 0xCC).
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      return { height: bytes.readUInt16BE(offset + 5), width: bytes.readUInt16BE(offset + 7) };
    }
    offset += 2 + length;
  }
  return null;
}
