// Réparation d'un DXF dont une VALEUR déborde sur plusieurs lignes.
//
// Un DXF est une suite stricte de paires : une ligne « code de groupe » (un entier), une ligne
// « valeur ». Certains convertisseurs — LibreDWG 0.14 sur des DWG AutoCAD 2018 — écrivent tel quel
// un retour à la ligne contenu dans un texte du dessin (« Accès discothèque ⏎ et cuisine »). La
// valeur occupe alors deux lignes, toutes les paires suivantes sont décalées d'un cran, et le
// lecteur prend des coordonnées pour des codes : le fichier entier devient illisible à cause d'UNE
// étiquette.
//
// La réparation ne devine rien : là où un code de groupe est attendu et où la ligne n'en est pas
// un, cette ligne est la suite de la valeur précédente et lui est rattachée. Un fichier sain est
// renvoyé strictement inchangé.

/** Codes de groupe DXF valides : 0 à 1071, plus les codes internes -5 à -1. */
const GROUP_CODE = /^\s*(-[1-5]|\d{1,4})\s*$/;

function isGroupCode(line: string): boolean {
  if (!GROUP_CODE.test(line)) return false;
  return Number(line) <= 1071;
}

export interface DxfRepair {
  text: string;
  /** Nombre de lignes orphelines rattachées à la valeur qui les précède. 0 : fichier sain. */
  repairedLines: number;
}

export function repairDxfPairs(text: string): DxfRepair {
  const lines = text.split("\n");
  // Un saut de ligne final laisse une dernière entrée vide, qui n'est pas une paire.
  const end = lines.length > 0 && lines[lines.length - 1].trim() === "" ? lines.length - 1 : lines.length;
  let output: string[] | null = null;
  let repairedLines = 0;
  let index = 0;
  while (index < end) {
    const line = lines[index];
    if (!isGroupCode(line)) {
      // Avant toute paire (début de fichier), il n'y a rien à quoi rattacher la ligne : on la
      // laisse, et le lecteur DXF dira lui-même que le fichier n'en est pas un.
      if (index === 0) return { text, repairedLines: 0 };
      output ??= lines.slice(0, index);
      const previous = output.length - 1;
      output[previous] = `${output[previous].replace(/\r$/, "")} ${line.replace(/\r$/, "").trim()}`;
      repairedLines += 1;
      index += 1;
      continue;
    }
    if (output) output.push(line, lines[index + 1] ?? "");
    index += 2;
  }
  if (!output) return { text, repairedLines: 0 };
  return { text: `${output.join("\n")}\n`, repairedLines };
}
