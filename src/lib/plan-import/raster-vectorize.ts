// VECTORISATION ARCHITECTURALE D'UNE PAGE DE PLAN SCANNÉE (mission « RASTER → VRAI PLAN
// VECTORISÉ »).
//
// Ce module est la chaîne de NETTOYAGE qui précède toute interprétation architecturale. Il ne
// connaît ni projet ni compteur : il transforme des pixels d'encre en TRAITS nets et droits,
// puis sépare la menuiserie de la maçonnerie. Déterministe et local (canvas + arithmétique),
// sans service ni IA.
//
//   1. BINARISATION ADAPTATIVE — un scan compressé dessine ses traits fins en gris pâle qu'un
//      seuil global rate (mesuré : hachuris d'eau à 192/256) et ses fonds en gris lourd qu'il
//      sur-détecte. Chaque pixel est comparé à la moyenne de son voisinage (image intégrale,
//      coût linéaire) : l'encre est ce qui est SOUS son fond local.
//   2. DESKEW — un scan penche d'un demi-degré ; l'extracteur orthogonal fragmente alors chaque
//      mur en escalier et l'appariement de faces décroche. L'angle est mesuré par variance des
//      profils de projection (la projection d'un plan droit a des lignes de murs CONTRASTÉES),
//      puis le masque est redressé d'un seul cisaillement.
//   3. TRAITS — runs de longueur (rasterSegments) sur le masque net, textes effacés.
//   4. MENUISERIE (stripJoineryRuns) — une paire de lignes fines à 4-12 cm D'ÉCARTE qui court
//      LE LONG de la ligne d'un mur (paire plus large, 15-60 cm) est un dormant/vantail dessiné
//      DANS la baie : ce n'est pas de la maçonnerie. Retirer ces runs ROUVRE l'intervalle de
//      baie entre les jambages — c'est cet intervalle que le rapprochement documentaire
//      (fiche de même largeur) transforme en ouverture. Sans ce retrait, un coulissant de 7 m
//      se refermait en mur plein : mesuré sur le vrai RDC scanné.
import type { VectorSegment } from "./pdf-vector-walls.ts";
import { segmentsFromMask, type RasterText } from "./pdf-raster-extract.ts";

export interface VectorizedPlan {
  /** Traits candidats, en points de page, sur l'image redressée. */
  segments: VectorSegment[];
  /** Masque binaire après nettoyage (textes effacés) — pour l'extraction des traits. */
  binary: Uint8Array;
  /** Masque binaire AVANT effacement des textes : la texture d'eau est un MOTIF, pas un mot —
   *  l'effacement, qui protège le dessin mais pas le hachuris, ne doit pas la raturer. */
  textured: Uint8Array;
  width: number;
  height: number;
  /** Angle de redressement appliqué, en degrés. */
  deskewDegrees: number;
}

/** Image intégrale → moyenne locale en O(1) par pixel. */
function localMeans(gray: Uint8Array, width: number, height: number, window: number): Float32Array {
  const integral = new Float64Array((width + 1) * (height + 1));
  for (let y = 0; y < height; y += 1) {
    let rowSum = 0;
    for (let x = 0; x < width; x += 1) {
      rowSum += gray[y * width + x];
      integral[(y + 1) * (width + 1) + (x + 1)] = integral[y * (width + 1) + (x + 1)] + rowSum;
    }
  }
  const means = new Float32Array(width * height);
  const half = window >> 1;
  for (let y = 0; y < height; y += 1) {
    for (let x = 0; x < width; x += 1) {
      const x0 = Math.max(0, x - half), y0 = Math.max(0, y - half);
      const x1 = Math.min(width, x + half + 1), y1 = Math.min(height, y + half + 1);
      const area = (x1 - x0) * (y1 - y0);
      const sum = integral[y1 * (width + 1) + x1] - integral[y0 * (width + 1) + x1] - integral[y1 * (width + 1) + x0] + integral[y0 * (width + 1) + x0];
      means[y * width + x] = sum / area;
    }
  }
  return means;
}

/** L'encre est SOUS son fond local (marge fixe) : ni bruit de fond blanc, ni gris pâle raté. */
export function binarizeAdaptive(pixels: Uint8ClampedArray, width: number, height: number, scale: number): Uint8Array {
  const gray = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    const k = i * 4;
    const saturation = Math.max(pixels[k], pixels[k + 1], pixels[k + 2]) - Math.min(pixels[k], pixels[k + 1], pixels[k + 2]);
    gray[i] = saturation >= 45 ? 255 : Math.round(pixels[k] * 0.299 + pixels[k + 1] * 0.587 + pixels[k + 2] * 0.114);
  }
  const means = localMeans(gray, width, height, Math.max(15, 8 * scale));
  const binary = new Uint8Array(width * height);
  for (let i = 0; i < width * height; i += 1) {
    binary[i] = gray[i] < Math.min(means[i] - 8, 215) ? 1 : 0;
  }
  return binary;
}

/** Angle de penchement par VARIANCE DU PROFIL DE PROJECTION : un plan droit projette ses murs
 *  horizontaux en lignes nettes — le profil est contrasté. Penché, tout s'étale. */
export function estimateSkew(binary: Uint8Array, width: number, height: number): number {
  const ink: Array<[number, number]> = [];
  const step = 3;
  for (let y = 0; y < height; y += step) for (let x = 0; x < width; x += step) if (binary[y * width + x]) ink.push([x, y]);
  if (ink.length < 100) return 0;
  let best = 0, bestVariance = -1;
  for (let degrees = -2.5; degrees <= 2.5; degrees += 0.1) {
    const shear = Math.tan((degrees * Math.PI) / 180);
    const bins = new Float64Array(height + Math.ceil(Math.abs(shear) * width) + 2);
    for (const [x, y] of ink) bins[Math.round(y - x * shear) + 1] += 1;
    let mean = 0;
    for (const count of bins) mean += count;
    mean /= bins.length;
    let variance = 0;
    for (const count of bins) variance += (count - mean) * (count - mean);
    if (variance > bestVariance) { bestVariance = variance; best = degrees; }
  }
  return Math.abs(best) < 0.15 ? 0 : best;
}

/** Redressement par cisaillement : les verticales restent verticales, les horizontales
 *  penchées redeviennent horizontales (l'angle mesuré compense exactement le penchement). */
export function deskewMask(binary: Uint8Array, width: number, height: number, degrees: number): Uint8Array {
  const shear = Math.tan((degrees * Math.PI) / 180);
  const shifted = new Uint8Array(width * height);
  for (let y = 0; y < height; y += 1) {
    const offset = Math.round(y * shear);
    for (let x = 0; x < width; x += 1) {
      const source = x + offset;
      if (source >= 0 && source < width) shifted[y * width + x] = binary[y * width + source];
    }
  }
  return shifted;
}

/** Les textes détectés par OCR sont effacés du masque : un mot n'est pas un trait de plan.
 *  Une boîte plus haute que 30 pt de page est une hallucination recouvrant le dessin — mesuré :
 *  « LT », 291 × 99 pt, sur un vrai RDC ; l'effacer aurait supprimé le bâtiment. Les lettres
 *  réellement imprimées grandes qui survivent ne deviennent jamais des murs : la vérification
 *  d'espaces fermés (pdf-vector-walls) refuse la page si rien n'est enfermé. */
function blankTexts(binary: Uint8Array, width: number, height: number, scale: number, texts: RasterText[]): void {
  for (const { bounds } of texts) {
    if (bounds.y1 - bounds.y0 > 30) continue;
    for (let y = Math.max(0, Math.floor(bounds.y0 * scale) - 1); y < Math.min(height, Math.ceil(bounds.y1 * scale) + 1); y += 1) {
      for (let x = Math.max(0, Math.floor(bounds.x0 * scale) - 1); x < Math.min(width, Math.ceil(bounds.x1 * scale) + 1); x += 1) binary[y * width + x] = 0;
    }
  }
}

/** Chaîne complète : pixels → traits nets et droits, textes effacés. */
export function vectorizeRasterPlan(pixels: Uint8ClampedArray, width: number, height: number, scale: number, texts: RasterText[]): VectorizedPlan {
  let binary = binarizeAdaptive(pixels, width, height, scale);
  const skew = estimateSkew(binary, width, height);
  if (skew !== 0) binary = deskewMask(binary, width, height, skew);
  const textured = Uint8Array.from(binary);
  blankTexts(binary, width, height, scale, texts);
  return { segments: segmentsFromMask(binary, width, height, scale), binary, textured, width, height, deskewDegrees: skew };
}

/** LES RUNS DE MENUISERIE, en MÈTRES (l'échelle est connue de l'appelant).
 *
 *  Une paire de lignes à 4-12 cm d'écart, longue d'au moins une baie, qui court LE LONG de la
 *  ligne d'un mur (paire de faces à 15-60 cm) : dormant et vantail d'une menuiserie dessinés
 *  dans sa baie. Les traits de ce run sont retirés de la maçonnerie — l'intervalle rouvre entre
 *  les jambages, et le rapprochement documentaire en fait une ouverture. Renvoie les traits de
 *  maçonnerie restants et la description des runs écartés (visualisables). */
export function stripJoineryRuns(segments: VectorSegment[], metresPerPoint: number): { masonry: VectorSegment[]; runs: Array<{ axis: "h" | "v"; fixed: number; lo: number; hi: number; gap: number }> } {
  const M = 1 / metresPerPoint;
  interface Line { fixed: number; lo: number; hi: number; segments: VectorSegment[] }
  const linesOf = (axis: "h" | "v"): Line[] => {
    const buckets = new Map<number, VectorSegment[]>();
    for (const segment of segments) {
      const horizontal = Math.abs(segment.by - segment.ay) <= Math.abs(segment.bx - segment.ax) * 0.08;
      if ((axis === "h") !== horizontal) continue;
      const fixed = axis === "h" ? (segment.ay + segment.by) / 2 : (segment.ax + segment.bx) / 2;
      const key = Math.round(fixed / 2);
      const entry = buckets.get(key) ?? [];
      entry.push(segment);
      buckets.set(key, entry);
    }
    const lines: Line[] = [];
    for (const entry of buckets.values()) {
      const sorted = [...entry].sort((first, second) =>
        (axis === "h" ? Math.min(first.ax, first.bx) - Math.min(second.ax, second.bx) : Math.min(first.ay, second.ay) - Math.min(second.ay, second.ay)));
      const fixed = sorted.reduce((total, segment) => total + (axis === "h" ? (segment.ay + segment.by) / 2 : (segment.ax + segment.bx) / 2), 0) / sorted.length;
      const spans = sorted.map((segment) => axis === "h"
        ? [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)] as [number, number]
        : [Math.min(segment.ay, segment.by), Math.max(segment.ay, segment.by)] as [number, number]).sort((first, second) => first[0] - second[0]);
      let current = spans[0].slice() as [number, number];
      const merged: Array<[number, number]> = [];
      for (const span of spans.slice(1)) {
        if (span[0] <= current[1] + 4) current[1] = Math.max(current[1], span[1]);
        else { merged.push(current); current = span.slice() as [number, number]; }
      }
      merged.push(current);
      for (const [lo, hi] of merged) lines.push({ fixed, lo, hi, segments: sorted.filter((segment) => ((axis === "h" ? Math.min(segment.ax, segment.bx) : Math.min(segment.ay, segment.by)) >= lo - 0.1 && (axis === "h" ? Math.max(segment.ax, segment.bx) : Math.max(segment.ay, segment.by)) <= hi + 0.1)) });
    }
    return lines;
  };

  const removed = new Set<VectorSegment>();
  const runs: Array<{ axis: "h" | "v"; fixed: number; lo: number; hi: number; gap: number }> = [];
  for (const axis of ["h", "v"] as const) {
    const lines = linesOf(axis);
    for (let i = 0; i < lines.length; i += 1) {
      for (let j = i + 1; j < lines.length && (lines[j].fixed - lines[i].fixed) * metresPerPoint <= 0.13; j += 1) {
        const pair = [lines[i], lines[j]];
        const gap = (pair[1].fixed - pair[0].fixed) * metresPerPoint;
        if (gap < 0.04) continue;
        const lo = Math.max(pair[0].lo, pair[1].lo), hi = Math.min(pair[0].hi, pair[1].hi);
        const length = (hi - lo) * metresPerPoint;
        if (length < 1.2) continue;
        // LA PREUVE DE MUR : une paire de faces plus large (0,15-0,60 m) sur la même ligne,
        // couvrant le run — la menuiserie vit DANS son mur, jamais seule.
        const host = lines.some((candidate) => {
          const other = lines.find((o) => o !== candidate
            && Math.abs(o.fixed - candidate.fixed) * metresPerPoint >= 0.15 && Math.abs(o.fixed - candidate.fixed) * metresPerPoint <= 0.6
            && Math.abs(o.fixed - candidate.fixed) > 0 && Math.min(o.fixed, candidate.fixed) < Math.min(pair[0].fixed, pair[1].fixed) + 0.01
            && Math.max(o.fixed, candidate.fixed) > Math.max(pair[0].fixed, pair[1].fixed) - 0.01
            && Math.min(candidate.hi, o.hi) - Math.max(candidate.lo, o.lo) > (hi - lo) * 0.8);
          return other !== undefined && Math.min(candidate.hi, hi) - Math.max(candidate.lo, lo) > (hi - lo) * 0.6;
        });
        if (!host) continue;
        runs.push({ axis, fixed: (pair[0].fixed + pair[1].fixed) / 2, lo, hi, gap });
        for (const line of pair) for (const segment of line.segments) {
          const along = axis === "h"
            ? [Math.min(segment.ax, segment.bx), Math.max(segment.ax, segment.bx)]
            : [Math.min(segment.ay, segment.by), Math.max(segment.ay, segment.by)];
          if (along[1] >= lo - 0.1 && along[0] <= hi + 0.1) removed.add(segment);
        }
      }
    }
  }
  void M;
  return { masonry: segments.filter((segment) => !removed.has(segment)), runs };
}
