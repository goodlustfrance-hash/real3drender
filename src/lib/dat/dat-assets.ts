// Préparation des images du DAT.
//
// Un PDF n'accepte pas un PNG ni un WEBP tels quels : seul le JPEG s'y embarque sans ré-encodage
// (filtre DCTDecode). Toutes les images du document — logo du cabinet, rendus, documents source du
// dossier — passent donc par ici. Une image qui ne peut pas être convertie renvoie `null` : elle
// est alors ABSENTE du document, jamais remplacée par un cadre vide ou une image de substitution.
import { Buffer } from "node:buffer";
import { prepareDocumentPage } from "../document-renderer.ts";

/** Largeur maximale d'une image dans le DAT. 1800 px suffisent largement pour une planche A4/A3 à
 *  200 dpi ; au-delà, le PDF grossit sans gain visible. */
const MAX_WIDTH = 1800;

/** `background` : couleur sur laquelle APLATIR une image transparente. Le JPEG n'a pas de canal
 *  alpha ; par défaut on aplatit sur du blanc (le papier). L'emblème Real3DRender, lui, se pose sur
 *  le bandeau sombre de la couverture : il est aplati sur EXACTEMENT cette couleur, sans quoi un
 *  rectangle blanc apparaîtrait dessus (constaté sur la première version de ce patch). */
export async function toJpeg(bytes: Buffer, mimeType: string, options: { maxWidth?: number; background?: string } = {}): Promise<Buffer | null> {
  try {
    let source = bytes;
    if (mimeType === "application/pdf") {
      // Une coupe ou un plan de situation arrive presque toujours en PDF : sa première page est
      // rendue exactement comme pour l'analyse (même pipeline, pas un second lecteur de PDF).
      const rendered = await prepareDocumentPage({ bytes: new Uint8Array(bytes).buffer as ArrayBuffer, mimeType, filename: "document" });
      source = Buffer.from(new Uint8Array(rendered.bytes));
    }
    const sharp = (await import("sharp")).default;
    return await sharp(source).flatten({ background: options.background ?? "#ffffff" }).resize({ width: options.maxWidth ?? MAX_WIDTH, withoutEnlargement: true }).jpeg({ quality: 82, chromaSubsampling: "4:4:4" }).toBuffer();
  } catch {
    return null;
  }
}

/** Une image en data URI (les rendus et les propositions Photo Studio en sont) vers ses octets. */
export function dataUriToBuffer(dataUri: string): { bytes: Buffer; mimeType: string } | null {
  const match = /^data:([^;,]+);base64,([\s\S]+)$/.exec(dataUri);
  if (!match) return null;
  try { return { bytes: Buffer.from(match[2], "base64"), mimeType: match[1] }; } catch { return null; }
}
