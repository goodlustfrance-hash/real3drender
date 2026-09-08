// Mesure RÉELLE d'un média, lue dans ses octets — jamais une valeur déclarée par le client, jamais
// une estimation. Module PUR (aucun node:fs, aucune dépendance next/*) : la médiathèque affiche
// « 1920 × 1080 » parce que l'en-tête du fichier le dit, et n'affiche RIEN quand l'en-tête ne le
// dit pas (voir le principe « ne jamais inventer une valeur absente », appliqué partout ailleurs
// dans ce produit).
//
// Aucun ffprobe/ffmpeg n'est disponible sur cet environnement (vérifié) : la durée n'est donc lue
// que pour le MP4, dont la boîte `mvhd` la porte en clair (ISO/IEC 14496-12). Un WEBM renvoie
// `null` — dit honnêtement « durée non disponible » plutôt qu'un chiffre fabriqué.

export interface MediaDimensions { width: number; height: number }

function readUint32(bytes: Uint8Array, offset: number): number {
  return ((bytes[offset] << 24) >>> 0) + (bytes[offset + 1] << 16) + (bytes[offset + 2] << 8) + bytes[offset + 3];
}

/** PNG : la boîte IHDR est TOUJOURS le premier chunk (spécification PNG, 11.2.2) — largeur et
 *  hauteur en big-endian aux octets 16 et 20. */
function probePng(bytes: Uint8Array): MediaDimensions | null {
  if (bytes.length < 24) return null;
  if (new TextDecoder().decode(bytes.slice(12, 16)) !== "IHDR") return null;
  return { width: readUint32(bytes, 16), height: readUint32(bytes, 20) };
}

/** JPEG : parcours des marqueurs jusqu'au premier SOFn (hors DHT/DAC/RSTn), qui porte les
 *  dimensions. Aucune tolérance : un flux tronqué renvoie null plutôt qu'une lecture au hasard. */
function probeJpeg(bytes: Uint8Array): MediaDimensions | null {
  let offset = 2;
  while (offset + 9 < bytes.length) {
    if (bytes[offset] !== 0xff) { offset += 1; continue; }
    const marker = bytes[offset + 1];
    if (marker === 0xd8 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) { offset += 2; continue; }
    const length = (bytes[offset + 2] << 8) + bytes[offset + 3];
    // SOF0..SOF15, sauf DHT (0xc4), DAC (0xcc) et DNL (0xc8) qui partagent la plage.
    const isSof = marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc;
    if (isSof) return { height: (bytes[offset + 5] << 8) + bytes[offset + 6], width: (bytes[offset + 7] << 8) + bytes[offset + 8] };
    if (length <= 0) return null;
    offset += 2 + length;
  }
  return null;
}

/** WEBP : trois variantes de la spécification Google — VP8 (lossy), VP8L (lossless) et VP8X
 *  (étendu, le format produit par `cwebp` pour les fichiers de ce dépôt). */
function probeWebp(bytes: Uint8Array): MediaDimensions | null {
  if (bytes.length < 30) return null;
  const chunk = new TextDecoder().decode(bytes.slice(12, 16));
  if (chunk === "VP8X") return { width: (bytes[24] + (bytes[25] << 8) + (bytes[26] << 16)) + 1, height: (bytes[27] + (bytes[28] << 8) + (bytes[29] << 16)) + 1 };
  if (chunk === "VP8 ") return { width: (bytes[26] + (bytes[27] << 8)) & 0x3fff, height: (bytes[28] + (bytes[29] << 8)) & 0x3fff };
  if (chunk === "VP8L") {
    const bits = bytes[21] + (bytes[22] << 8) + (bytes[23] << 16) + (bytes[24] << 24);
    return { width: (bits & 0x3fff) + 1, height: ((bits >> 14) & 0x3fff) + 1 };
  }
  return null;
}

export function probeImageDimensions(bytes: Uint8Array): MediaDimensions | null {
  if (bytes.length >= 8 && bytes[0] === 0x89 && bytes[1] === 0x50) return probePng(bytes);
  if (bytes.length >= 3 && bytes[0] === 0xff && bytes[1] === 0xd8) return probeJpeg(bytes);
  if (bytes.length >= 12 && new TextDecoder().decode(bytes.slice(0, 4)) === "RIFF") return probeWebp(bytes);
  return null;
}

/** Durée d'un MP4, en secondes. Lue dans `moov/mvhd` (`duration / timescale`), avec repli sur les
 *  `mdhd` de pistes quand l'en-tête de film annonce 0. Les deux versions des boîtes sont gérées
 *  (v0 : 32 bits, v1 : 64 bits).
 *
 *  Renvoie `null` — et pas 0 — dès que la durée n'est réellement pas dans l'en-tête. C'est le cas
 *  des MP4 FRAGMENTÉS, dont la durée ne se connaît qu'en additionnant les fragments : deux fichiers
 *  du dépôt sont dans ce cas (media/videos/orbit-exterieur.mp4 et travelling.mp4). La médiathèque
 *  affiche alors simplement rien pour la durée, plutôt qu'un « 0 s » faux. */
export function probeMp4DurationSeconds(bytes: Uint8Array): number | null {
  const fromBox = (tag: string): number | null => {
    let best: number | null = null;
    const [a, b, c, d] = [...tag].map((character) => character.charCodeAt(0));
    for (let offset = 0; offset + 40 < bytes.length; offset += 1) {
      if (bytes[offset] !== a || bytes[offset + 1] !== b || bytes[offset + 2] !== c || bytes[offset + 3] !== d) continue;
      const version = bytes[offset + 4];
      let timescale = 0;
      let duration = 0;
      if (version === 0) {
        timescale = readUint32(bytes, offset + 16);
        duration = readUint32(bytes, offset + 20);
      } else if (version === 1) {
        timescale = readUint32(bytes, offset + 24);
        // Les 32 bits de poids fort d'une durée 64 bits : nuls pour toute vidéo réelle (ils
        // représenteraient des milliers d'années), mais lus quand même plutôt qu'ignorés.
        duration = readUint32(bytes, offset + 28) * 2 ** 32 + readUint32(bytes, offset + 32);
      } else continue;
      if (timescale <= 0 || duration <= 0) continue;
      const seconds = duration / timescale;
      if (best === null || seconds > best) best = seconds;
    }
    return best;
  };
  return fromBox("mvhd") ?? fromBox("mdhd");
}

/** « 1 min 24 s », « 12 s » — jamais « 0 s » pour une durée inconnue : l'appelant reçoit null. */
export function formatDuration(seconds: number | null): string | null {
  if (seconds === null || !Number.isFinite(seconds) || seconds <= 0) return null;
  const total = Math.round(seconds);
  return total < 60 ? `${total} s` : `${Math.floor(total / 60)} min ${String(total % 60).padStart(2, "0")} s`;
}
