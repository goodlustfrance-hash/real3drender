export const COLOR_SYSTEMS = ["Pantone", "RAL", "NCS", "Personnalisé"] as const;
export type ColorSystem = (typeof COLOR_SYSTEMS)[number];
export interface ColorReference {
  system: ColorSystem;
  code: string;
  name: string;
  hex: string;
}
export interface ImportedPalette {
  name: string;
  colors: ColorReference[];
}
const HEX = /^#[0-9a-f]{6}$/i;
export function readColorReference(value: unknown): ColorReference {
  const v = value as ColorReference;
  if (
    !v ||
    !COLOR_SYSTEMS.includes(v.system) ||
    typeof v.code !== "string" ||
    !v.code.trim() ||
    v.code.length > 80 ||
    typeof v.name !== "string" ||
    v.name.length > 120 ||
    !HEX.test(v.hex)
  )
    throw Error("Référence couleur invalide.");
  return {
    system: v.system,
    code: v.code.trim(),
    name: v.name.trim(),
    hex: v.hex.toLowerCase(),
  };
}
/** RFC 4180 quoted cells, including embedded separators and newlines. */
function csvRows(text: string): string[][] {
  const delimiter = text.split(/\r?\n/, 1)[0].includes(";") ? ";" : ",";
  const rows: string[][] = [];
  let row: string[] = [],
    cell = "",
    quoted = false;
  for (let i = 0; i <= text.length; i++) {
    const c = text[i];
    if (c === '"') {
      if (quoted && text[i + 1] === '"') {
        cell += '"';
        i++;
      } else quoted = !quoted;
    } else if (!quoted && (c === delimiter || c === "\n" || c === undefined)) {
      row.push(cell.trim());
      cell = "";
      if (c !== delimiter) {
        if (row.some(Boolean)) rows.push(row);
        row = [];
      }
    } else if (c !== undefined && (c !== "\r" || quoted)) cell += c;
  }
  if (quoted)
    throw Error("Une cellule CSV contient des guillemets non fermés.");
  return rows;
}
export function importPalette(
  text: string,
  filename: string,
  system: ColorSystem,
): ImportedPalette {
  if (text.length > 2_000_000)
    throw Error("Nuancier trop volumineux (2 Mo maximum).");
  let values: unknown[];
  if (/\.json$/i.test(filename)) {
    const parsed = JSON.parse(text);
    values = Array.isArray(parsed) ? parsed : parsed.colors;
  } else {
    const [header, ...rows] = csvRows(text.replace(/^\uFEFF/, ""));
    if (!header) throw Error("Nuancier vide.");
    const columns = header.map((h) => h.toLowerCase());
    if (!columns.includes("code") || !columns.includes("hex"))
      throw Error(
        "Colonnes CSV requises : code, hex. La colonne name est facultative.",
      );
    values = rows.map((row) =>
      Object.fromEntries(columns.map((column, i) => [column, row[i] ?? ""])),
    );
  }
  if (!Array.isArray(values) || !values.length || values.length > 10000)
    throw Error("Le nuancier doit contenir entre 1 et 10 000 couleurs.");
  const seen = new Set<string>();
  const colors = values.map((value) => {
    const v = value as Record<string, unknown>;
    const color = readColorReference({ ...v, name: v?.name ?? "", system });
    const key = color.code.toLowerCase();
    if (seen.has(key)) throw Error(`Code en double : ${color.code}.`);
    seen.add(key);
    return color;
  });
  return { name: filename.slice(0, 120), colors };
}
export function readPalette(value: unknown): ImportedPalette {
  const v = value as ImportedPalette;
  if (
    !v ||
    typeof v.name !== "string" ||
    v.name.length > 120 ||
    !Array.isArray(v.colors) ||
    !v.colors.length ||
    v.colors.length > 10000
  )
    throw Error("Nuancier enregistré illisible.");
  return { name: v.name, colors: v.colors.map(readColorReference) };
}
