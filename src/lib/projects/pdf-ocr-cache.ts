// MÉMOIRE DES LECTURES OCR (ticket « CLASSIFICATION LOCALE DES PAGES RASTER OASIS », §5).
//
// La décomposition d'une liasse de 33 pages scannées coûte ~24 s de rendu et ~6 s d'OCR. Le refaire
// à chaque ouverture du dossier rendrait l'écran inutilisable — et serait absurde : le fichier ne
// change pas. La clé est donc le CONTENU du PDF, pas son identifiant : `sha256(octets)`. Deux
// conséquences voulues :
//
//   - re-déposer le même fichier ne relit rien ;
//   - déposer une version corrigée du plan force une relecture, sans avoir à vider quoi que ce soit.
//
// Le cache ne contient que du texte lu et sa provenance. Il n'est jamais une source de vérité : s'il
// est absent, illisible ou effacé, la lecture recommence et donne le même résultat.
import { createHash } from "node:crypto";
import { mkdir, readFile, writeFile, rename } from "node:fs/promises";
import { join } from "node:path";
import type { PageOcrRead } from "./pdf-page-ocr.ts";

/** Empreinte du PDF : c'est elle qui décide si une lecture reste valable. */
export const pdfFingerprint = (bytes: ArrayBuffer | Uint8Array | Buffer): string =>
  createHash("sha256").update(bytes instanceof ArrayBuffer ? new Uint8Array(bytes) : bytes).digest("hex");

const cacheDir = (): string => process.env.PDF_OCR_CACHE_DIR || join(process.cwd(), "data", "pdf-ocr");
const cacheFile = (fingerprint: string): string => join(cacheDir(), `${fingerprint}.json`);

/** Les lectures d'une liasse, par numéro de page. `null` si rien n'a encore été lu pour ce fichier. */
export async function readOcrCache(fingerprint: string): Promise<Map<number, PageOcrRead> | null> {
  try {
    const raw = JSON.parse(await readFile(cacheFile(fingerprint), "utf8")) as { pages?: Record<string, PageOcrRead> };
    if (!raw.pages || typeof raw.pages !== "object") return null;
    const out = new Map<number, PageOcrRead>();
    for (const [page, read] of Object.entries(raw.pages)) {
      const number = Number(page);
      if (Number.isInteger(number) && number > 0 && read && typeof read.text === "string") out.set(number, read);
    }
    return out.size > 0 ? out : null;
  } catch {
    return null;
  }
}

/** Écriture ATOMIQUE : deux ouvertures simultanées du même dossier peuvent écrire en même temps, et
 *  un fichier JSON à moitié écrit serait relu comme « aucune lecture » — donc re-OCRisé sans fin. */
export async function writeOcrCache(fingerprint: string, pages: Map<number, PageOcrRead>): Promise<void> {
  try {
    await mkdir(cacheDir(), { recursive: true });
    const body = JSON.stringify({ fingerprint, pages: Object.fromEntries(pages) }, null, 1);
    const temporary = `${cacheFile(fingerprint)}.${process.pid}.tmp`;
    await writeFile(temporary, body, "utf8");
    await rename(temporary, cacheFile(fingerprint));
  } catch {
    // Un cache qui ne peut pas s'écrire ne doit jamais faire échouer la décomposition : au pire, la
    // prochaine ouverture relira le PDF.
  }
}
