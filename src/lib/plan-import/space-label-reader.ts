// LES NOMS DE PIÈCES DU DOSSIER, RELUS SUR LA PLANCHE DÉJÀ IMPORTÉE.
//
// POURQUOI
//
// Une planche d'architecte ÉCRIT le nom de ses pièces : « Salon », « Cuisine », « Chambre 1 ». La
// chaîne d'import lisait déjà ces textes — pour vérifier l'échelle et pour diagnostiquer les
// cloisons manquantes — mais ne les gardait pas. Les projets importés avant ce module portent donc
// une géométrie juste et des pièces appelées « Pièce 1, 2, 3 », alors que leur propre dossier dit
// comment elles s'appellent.
//
// CE MODULE NE RÉIMPORTE RIEN. Il ne relit ni les traits, ni les cotes, ni les ouvertures : il
// ouvre la COUCHE TEXTE de la page déjà enregistrée, retient ce qui a la forme d'un nom d'espace, et
// le replace dans le repère du plan avec le calage que le projet porte déjà. Aucune IA, aucun appel
// réseau, aucune géométrie modifiée. Rejouable : deux exécutions rendent la même liste.
import type { ProjectPlan } from "../../types";
import type { ProjectDocument } from "../projects/project-document.ts";
import { pageNumberOf } from "../projects/pdf-pages.ts";
import { extractPdfPageTexts } from "./pdf-vector-extract.ts";
import { looksLikeSpaceLabel, type DocumentedSpace } from "./partition-recovery.ts";

/** Marge autour de l'emprise des murs d'un niveau : un nom est écrit DANS la pièce, mais le cartouche
 *  et les mentions d'agence sont posés à côté du dessin. Une demi-épaisseur de bâtiment suffit à les
 *  écarter sans jamais rejeter une étiquette de pièce périphérique. */
const ENVELOPE_MARGIN_M = 1;

/** Le nom d'une pièce est écrit horizontalement, à la taille du texte courant du plan. Au-delà, c'est
 *  un titre de planche (« Plan RDC », « ETAGE ») — posé hors du bâtiment, mais autant le dire. */
const MAX_LABEL_HEIGHT_PT = 14;

/** LA CASSE NE DÉCIDE PAS DE CE QU'EST UNE PIÈCE. La règle générique des noms d'espaces
 *  (looksLikeSpaceLabel) écarte les mots tout en minuscules — des morceaux de phrase coupés par
 *  l'extraction (« isolante », « ème »). Mais un architecte écrit aussi « buanderie ». Un mot en
 *  minuscules est donc repêché quand TROIS preuves indépendantes de sa casse concordent : il est
 *  écrit à la taille exacte des noms de pièces de la planche, il n'est pas la seconde ligne d'un
 *  autre nom, et c'est un mot du vocabulaire des espaces d'un logement. */
const SPACE_VOCABULARY = /^(salon|s[ée]jour|living|cuisine|kitchenette|chambre|suite|bureau|buanderie|lingerie|cellier|arri[èe]re-cuisine|office|d[ée]gagement|circulation|couloir|palier|hall|entr[ée]e|vestibule|sas|dressing|dress|placard|rangement|salle|sdb|wc|toilettes?|douche|bains?|garage|cave|local|chaufferie|atelier|biblioth[èe]que|v[ée]randa|loggia|patio|terrasse|balcon|piscine|jardin)$/i;
const capitalised = (text: string) => text.charAt(0).toLocaleUpperCase("fr") + text.slice(1);

export interface SpaceLabelReading {
  spaces: DocumentedSpace[];
  /** Ce qui a été lu, niveau par niveau — pour le rapport, jamais pour décider. */
  perLevel: Array<{ levelId: string; documentId: string; page: number; kept: number; read: number }>;
}

/** Les noms d'espaces des planches d'étage d'un projet, un par niveau calé.
 *
 *  Rend `null` quand rien n'est lisible : aucun calage enregistré, aucune planche PDF, ou pas un
 *  seul texte qui ressemble à un nom de pièce. L'appelant ne doit alors RIEN écrire dans le plan. */
export async function readSpaceLabels(input: {
  plan: ProjectPlan;
  documents: ProjectDocument[];
  bytesOf: (documentId: string) => Promise<Buffer | null>;
}): Promise<SpaceLabelReading | null> {
  // Un projet multi-planches porte un calage PAR NIVEAU ; un projet mono-planche n'en a qu'un, celui
  // du plan lui-même. Les deux se lisent de la même façon, sans cas particulier plus loin.
  const sources = input.plan.architecturalSources?.levels
    ?? (input.plan.pdfEvidence && input.plan.levels.length === 1
      ? [{ levelId: input.plan.levels[0].id, offset: { x: 0, y: 0 }, plan: { pdfEvidence: input.plan.pdfEvidence } as unknown as ProjectPlan }]
      : []);
  if (sources.length === 0) return null;
  const spaces: DocumentedSpace[] = [];
  const perLevel: SpaceLabelReading["perLevel"] = [];

  for (const source of sources) {
    const level = input.plan.levels.find((candidate) => candidate.id === source.levelId);
    const metresPerPoint = source.plan.pdfEvidence?.metresPerPoint;
    if (!level || !metresPerPoint || !Number.isFinite(metresPerPoint)) continue;

    // La planche de CE niveau, telle que le dossier l'a rangée : un plan d'étage dont l'indice de
    // niveau est celui-ci. C'est la seule correspondance enregistrée, et elle ne se devine pas.
    const sheet = input.documents.find((document) => document.type === "floor_plan" && document.level === level.index);
    const page = pageNumberOf(sheet?.viewId) ?? source.plan.pdfEvidence?.page ?? null;
    if (!sheet || !page) continue;
    const bytes = await input.bytesOf(sheet.sourceDocumentId ?? sheet.id);
    if (!bytes) continue;

    let texts: Awaited<ReturnType<typeof extractPdfPageTexts>>;
    try {
      texts = await extractPdfPageTexts(bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) as ArrayBuffer, page);
    } catch { continue; }

    // L'emprise du niveau, prise sur ses murs : elle sépare le dessin du cartouche.
    const walls = input.plan.walls.filter((wall) => !wall.levelId || wall.levelId === level.id);
    if (walls.length === 0) continue;
    const xs = walls.flatMap((wall) => [wall.start.x, wall.end.x]);
    const ys = walls.flatMap((wall) => [wall.start.y, wall.end.y]);
    const envelope = { minX: Math.min(...xs) - ENVELOPE_MARGIN_M, maxX: Math.max(...xs) + ENVELOPE_MARGIN_M, minY: Math.min(...ys) - ENVELOPE_MARGIN_M, maxY: Math.max(...ys) + ENVELOPE_MARGIN_M };
    const kept = spaceLabelsFromPage(texts, { metresPerPoint, offset: source.offset ?? { x: 0, y: 0 }, envelope, levelId: level.id });
    perLevel.push({ levelId: level.id, documentId: sheet.sourceDocumentId ?? sheet.id, page, kept: kept.length, read: texts.length });
    spaces.push(...kept);
  }

  return spaces.length > 0 ? { spaces, perLevel } : null;
}

type PageText = Awaited<ReturnType<typeof extractPdfPageTexts>>[number];

/** LES NOMS D'ESPACES D'UNE PAGE, replacés dans le repère du plan. Pure : textes de la page (en
 *  points, y vers le bas) et calage du niveau en entrée, fiches d'espaces en sortie. */
export function spaceLabelsFromPage(texts: PageText[], frame: {
  metresPerPoint: number;
  offset: { x: number; y: number };
  envelope: { minX: number; maxX: number; minY: number; maxY: number };
  levelId: string;
}): DocumentedSpace[] {
  // UN NOM DE PIÈCE TIENT PARFOIS SUR DEUX LIGNES — « Suite » / « parentale », « Coin » / « feu ».
  // La seconde ligne est un mot en minuscules, que le vocabulaire des noms d'espaces écarte à
  // juste titre quand il est seul : posée SOUS un nom retenu et centrée sur lui, elle en fait
  // partie. Géométrique, sans liste de mots.
  const continuationOf = (label: PageText): string => {
    const height = label.height ?? 0;
    const centre = label.x + (label.width ?? 0) / 2;
    const next = texts.find((other) => other !== label
      && other.y > label.y && other.y - label.y <= Math.max(height, 4) * 1.8
      && Math.abs(other.x + (other.width ?? 0) / 2 - centre) <= Math.max(label.width ?? 0, other.width ?? 0) * 0.6
      && /^\p{Ll}[\p{L}'-]{2,}$/u.test(other.text));
    return next ? ` ${next.text}` : "";
  };

  // La taille des noms de pièces de CETTE planche : la plus fréquente parmi les noms retenus.
  const heights = texts.filter((entry) => looksLikeSpaceLabel(entry.text) && (entry.height ?? 0) <= MAX_LABEL_HEIGHT_PT).map((entry) => Math.round((entry.height ?? 0) * 10) / 10);
  const labelHeight = heights.sort((a, b) => heights.filter((h) => h === b).length - heights.filter((h) => h === a).length)[0];
  const continuations = new Set(texts.flatMap((label) => looksLikeSpaceLabel(label.text) ? [continuationOf(label).trim()] : []).filter(Boolean));
  const lowercaseRoom = (entry: PageText) => /^\p{Ll}[\p{L}'’-]{2,}$/u.test(entry.text) && SPACE_VOCABULARY.test(entry.text)
    && labelHeight !== undefined && Math.abs((entry.height ?? 0) - labelHeight) <= 0.3 && !continuations.has(entry.text);

  const kept: DocumentedSpace[] = [];
  for (const entry of texts) {
    if (!looksLikeSpaceLabel(entry.text) && !lowercaseRoom(entry)) continue;
    if ((entry.height ?? 0) > MAX_LABEL_HEIGHT_PT) continue;
    // Le CENTRE du texte, pas son coin : « Chambre 3 » écrit au bord d'une pièce a son coin
    // gauche dans le mur et son centre dans la pièce.
    const x = (entry.x + (entry.width ?? 0) / 2) * frame.metresPerPoint + frame.offset.x;
    const y = (entry.y - (entry.height ?? 0) / 2) * frame.metresPerPoint + frame.offset.y;
    const { envelope } = frame;
    if (x < envelope.minX || x > envelope.maxX || y < envelope.minY || y > envelope.maxY) continue;
    kept.push({ label: capitalised(entry.text + continuationOf(entry)), point: { x, y }, levelId: frame.levelId, spaceId: null, represented: false, sharedWith: [], reason: null });
  }
  return kept;
}
