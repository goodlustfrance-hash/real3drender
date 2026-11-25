// ProjectDocument (ticket « PATCH PRODUIT COMPLET », points 4 et 5).
//
// Le problème corrigé : un projet architectural n'était qu'UN plan. Or un vrai projet, c'est un
// DOSSIER — RDC, étages, toiture, plan masse, façades, coupes, images de référence. Les déposer un
// par un dans des projets séparés produisait autant de bâtiments distincts : exactement ce que le
// point 5 interdit.
//
// Ce module est PUR : aucune lecture disque, aucun appel réseau, aucune dépendance React. Il définit
// la forme d'un document et la façon dont son type est DEVINÉ — jamais imposé. La devinette est
// toujours accompagnée de sa confiance, parce que le point 7 exige que l'utilisateur puisse
// corriger avant génération plutôt que de subir une invention silencieuse.

/** Ce qu'un document représente dans le dossier. `other` est un aveu d'ignorance assumé : mieux
 *  vaut le dire que de ranger un document au hasard dans une catégorie qui déclencherait une
 *  reconstruction fausse. */
export type ProjectDocumentType =
  | "floor_plan"      // plan d'un niveau habitable
  | "roof_plan"       // plan de toiture ou de terrasse sur toit
  | "site_plan"       // plan masse / plan de situation
  | "elevation"       // façade
  | "section"         // coupe
  | "reference_image" // photo d'ambiance, référence de style
  | "bim_model"       // maquette BIM complète (IFC) : elle porte À ELLE SEULE tous les niveaux
  | "other";

export const PROJECT_DOCUMENT_TYPES: ProjectDocumentType[] = ["floor_plan", "roof_plan", "site_plan", "elevation", "section", "reference_image", "bim_model", "other"];

export const DOCUMENT_TYPE_LABELS: Record<ProjectDocumentType, string> = {
  floor_plan: "Plan de niveau",
  roof_plan: "Plan de toiture / terrasse",
  site_plan: "Plan masse",
  elevation: "Façade",
  section: "Coupe",
  reference_image: "Image de référence",
  bim_model: "Maquette BIM (IFC)",
  other: "Autre document",
};

/** Niveau visé par un document. `null` = le document ne concerne aucun niveau en particulier
 *  (plan masse, façade, coupe, référence). Les niveaux habitables sont numérotés à partir de 0
 *  (RDC = 0) ; la toiture porte `roof`, la terrasse de toit `roof_terrace`. */
export type ProjectDocumentLevel = number | "roof" | "roof_terrace" | null;

export const LEVEL_CHOICES: Array<{ value: string; label: string; level: ProjectDocumentLevel; type: ProjectDocumentType }> = [
  { value: "0", label: "RDC", level: 0, type: "floor_plan" },
  { value: "1", label: "Étage 1", level: 1, type: "floor_plan" },
  { value: "2", label: "Étage 2", level: 2, type: "floor_plan" },
  { value: "3", label: "Étage 3", level: 3, type: "floor_plan" },
  { value: "-1", label: "Sous-sol", level: -1, type: "floor_plan" },
  { value: "roof", label: "Toiture", level: "roof", type: "roof_plan" },
  { value: "roof_terrace", label: "Terrasse toiture", level: "roof_terrace", type: "roof_plan" },
  { value: "site", label: "Plan masse", level: null, type: "site_plan" },
  { value: "elevation", label: "Façade", level: null, type: "elevation" },
  { value: "section", label: "Coupe", level: null, type: "section" },
  { value: "reference", label: "Référence", level: null, type: "reference_image" },
  { value: "bim", label: "Maquette BIM", level: null, type: "bim_model" },
];

import type { PdfPageType } from "./pdf-page-classification.ts";

export type DocumentAnalysisStatus = "pending" | "analyzing" | "analyzed" | "failed" | "skipped";

export interface ProjectDocument {
  id: string;
  projectId: string;
  filename: string;
  mimeType: string;
  byteSize: number;
  /** Type DEVINÉ puis, le cas échéant, corrigé par l'utilisateur. */
  type: ProjectDocumentType;
  level: ProjectDocumentLevel;
  /** `true` dès que l'utilisateur a validé ou modifié le type : la devinette ne le réécrit plus. */
  confirmedByUser: boolean;
  /** Confiance de la devinette, 0 à 1. Sert à afficher « Nous pensons que… » plutôt qu'une
   *  affirmation (point 7) — jamais à décider seule. */
  confidence: number;
  /** Ce qui a produit la devinette : le nom du fichier, ou l'analyse du contenu. */
  source: "filename" | "ai" | "user";
  order: number;
  analysisStatus: DocumentAnalysisStatus;
  createdAt: string;
  /** VUE d'un fichier CAD multi-vues (ticket « DÉTECTION DES VUES / CALQUES »). Une planche
   *  d'architecte porte souvent plusieurs dessins ; chaque vue retenue devient un document LOGIQUE
   *  du même projet, qui pointe vers le fichier d'origine plutôt que d'en recopier une partie.
   *  Absents = document ordinaire, exactement comme avant. */
  sourceDocumentId?: string;
  viewId?: string;
  viewName?: string;
  /** Provenance CAD conservée telle quelle : espace, layout et calques réellement lus. Aucune
   *  information source n'est perdue en découpant une planche. */
  viewProvenance?: { space?: string; layout?: string; origin?: string; layers?: string[] };
  /** `true` pour le FICHIER d'origine dont des vues ont été extraites : il reste dans le dossier
   *  (c'est la pièce jointe réelle) mais n'est plus analysé comme un plan à lui seul. */
  isViewSource?: boolean;
  /** Les pages de cette liasse ÉCARTÉES VOLONTAIREMENT : décochées à l'import, ou supprimées après
   *  coup. La réconciliation des pages (voir pdf-page-reconciliation.ts) rattache tout ce qui est
   *  utile et absent — sauf cela : une page écartée est une décision, pas un oubli. */
  excludedViewIds?: string[];
  /** RÔLE ARCHITECTURAL de la page, tel que la classification l'a établi une fois pour toutes
   *  (voir pdf-page-classification.ts). Le type de document, lui, est plus grossier : un repérage
   *  menuiserie, un plan de faux plafond et un détail constructif sont tous « other », alors qu'ils
   *  n'apportent pas du tout la même chose. Conservé ici pour que l'enrichissement sache à quelle
   *  page demander quoi SANS reclasser le PDF. */
  pageType?: PdfPageType;
  /** L'ÉCHELLE DE CETTE PLANCHE, DÉCIDÉE PAR L'UTILISATEUR — le dénominateur seul (« 119 » pour
   *  1/119). Elle n'existe que s'il l'a donnée : la lecture prend le cartouche partout ailleurs, et
   *  n'en déduit jamais une.
   *
   *  Elle répond au seul cas qu'aucune mesure ne tranche : une planche RÉDUITE garde le cartouche
   *  de son original, et rien sur le tirage ne dit de combien. Le contrôle de surface prouve alors
   *  que l'échelle annoncée est impossible (voir scaleContradiction) sans pouvoir donner la vraie —
   *  et lire le bâtiment deux fois trop petit fait passer ses murs pour de la menuiserie. Seul
   *  l'utilisateur peut trancher ; sa décision est conservée ici et la reconstruction la reprend. */
  scaleDenominator?: number;
}

/** Les documents RÉELLEMENT exploitables pour la reconstruction : un fichier dont on a extrait des
 *  vues n'en fait plus partie — ce sont ses vues qui portent la géométrie. */
export function analysableDocuments(documents: ProjectDocument[]): ProjectDocument[] {
  return documents.filter((document) => document.isViewSource !== true);
}

// --- Devinette à partir du nom de fichier -------------------------------------------------------
//
// Première passe, gratuite et instantanée : les noms de fichiers d'un dossier d'architecte sont
// remarquablement réguliers ("PLAN_RDC.pdf", "R+1.pdf", "facade-nord.jpg", "coupe AA.pdf"). Elle ne
// remplace PAS l'analyse du contenu : elle donne un point de départ que l'utilisateur voit et peut
// corriger tout de suite, au lieu d'attendre une analyse pour découvrir une erreur.
interface Rule { pattern: RegExp; type: ProjectDocumentType; level: ProjectDocumentLevel; confidence: number }

// Les libellés d'étage sont acceptés SANS accent et SANS séparateur (« ETAGE1.dwg », « etage 2 »)
// autant qu'avec : c'est la façon dont les fichiers sont réellement nommés par les bureaux d'études,
// et un plan d'étage mal classé poserait deux niveaux au même endroit.
const RULES: Rule[] = [
  { pattern: /terrasse[\s_-]*(de[\s_-]*)?toit|roof[\s_-]*terrace|toit[\s_-]*terrasse/i, type: "roof_plan", level: "roof_terrace", confidence: 0.9 },
  { pattern: /\btoiture\b|\bcouverture\b|roof[\s_-]*plan|\broof\b/i, type: "roof_plan", level: "roof", confidence: 0.85 },
  { pattern: /plan[\s_-]*(de[\s_-]*)?masse|site[\s_-]*plan|\bmasse\b|\bcadastre\b|\bsituation\b/i, type: "site_plan", level: null, confidence: 0.85 },
  { pattern: /fa[cç]ade|\belevation\b|\bpignon\b/i, type: "elevation", level: null, confidence: 0.85 },
  { pattern: /\bcoupe\b|\bsection\b(?!\s*plan)/i, type: "section", level: null, confidence: 0.85 },
  { pattern: /sous[\s_-]*sol|\bbasement\b|\bcave\b|\bR-1\b/i, type: "floor_plan", level: -1, confidence: 0.85 },
  { pattern: /\brdc\b|rez[\s_-]*de[\s_-]*chauss|ground[\s_-]*floor|\bR\+?0\b|niveau[\s_-]*0|level[\s_-]*0/i, type: "floor_plan", level: 0, confidence: 0.9 },
  { pattern: /\bR\+?1\b|1(er|re)?[\s_-]*[ée]tage|first[\s_-]*floor|niveau[\s_-]*1|level[\s_-]*1|[ée]tage[\s_-]*1\b/i, type: "floor_plan", level: 1, confidence: 0.9 },
  { pattern: /\bR\+?2\b|2(e|ème|eme|nd)?[\s_-]*[ée]tage|second[\s_-]*floor|niveau[\s_-]*2|level[\s_-]*2|[ée]tage[\s_-]*2\b/i, type: "floor_plan", level: 2, confidence: 0.9 },
  { pattern: /\bR\+?3\b|3(e|ème|eme|rd)?[\s_-]*[ée]tage|third[\s_-]*floor|niveau[\s_-]*3|level[\s_-]*3|[ée]tage[\s_-]*3\b/i, type: "floor_plan", level: 3, confidence: 0.9 },
  { pattern: /\bplan\b|\bniveau\b|\bfloor\b/i, type: "floor_plan", level: null, confidence: 0.4 },
];

export interface DocumentGuess { type: ProjectDocumentType; level: ProjectDocumentLevel; confidence: number }

/** Devine le rôle d'un document d'après son nom et son type MIME. La confiance renvoyée est
 *  volontairement basse quand rien ne ressort : c'est elle qui décide si l'interface affirme ou
 *  demande (point 7). */
export function guessDocumentRole(filename: string, mimeType = ""): DocumentGuess {
  // Les séparateurs de nom de fichier deviennent des espaces AVANT toute comparaison. Sans cela,
  // « PLAN_RDC.pdf » échoue : en expression régulière, `_` est un caractère de mot, donc `\brdc\b`
  // ne trouve aucune frontière dans « PLAN_RDC ». C'est le cas le plus courant en pratique.
  // Une maquette BIM se reconnaît à son FORMAT, pas à son nom : un .ifc porte tout le bâtiment,
  // tous niveaux compris. Le ranger comme « plan de niveau » ferait empiler un immeuble entier sur
  // un seul étage.
  if (/\.ifc$/i.test(filename.trim()) || mimeType === "model/ifc") return { type: "bim_model", level: null, confidence: 0.95 };
  const text = filename.replace(/\.[a-z0-9]+$/i, "").replace(/[_.]+/g, " ");
  // Une image sans indice dans son nom est bien plus souvent une référence d'ambiance qu'un plan :
  // les plans arrivent en PDF ou portent un nom explicite.
  for (const rule of RULES) {
    if (!rule.pattern.test(text)) continue;
    return { type: rule.type, level: rule.level, confidence: rule.confidence };
  }
  // Un DWG/DXF n'est jamais une photo d'ambiance, même quand le navigateur l'envoie en « image/vnd.dwg »
  // (c'est le type MIME enregistré pour cette extension) : c'est une planche dont les vues sont lues
  // ensuite (document-views-handler.ts). Sans nom ni rôle sûr, il reste à préciser — jamais deviné.
  if (/\.(dwg|dxf)$/i.test(filename.trim()) || /acad|vnd\.dwg|vnd\.dxf|application\/dxf/i.test(mimeType)) return { type: "other", level: null, confidence: 0.2 };
  if (mimeType.startsWith("image/")) return { type: "reference_image", level: null, confidence: 0.3 };
  if (mimeType === "application/pdf") return { type: "floor_plan", level: null, confidence: 0.35 };
  return { type: "other", level: null, confidence: 0.2 };
}

/** Seuil au-dessus duquel l'interface affirme le type plutôt que de le proposer. En dessous, elle
 *  écrit « Nous pensons que… » et attend une confirmation (point 7). */
export const CONFIDENT_ENOUGH = 0.8;

export function needsConfirmation(document: Pick<ProjectDocument, "confidence" | "confirmedByUser" | "level" | "type">): boolean {
  if (document.confirmedByUser) return false;
  if (document.confidence < CONFIDENT_ENOUGH) return true;
  // Un plan de niveau dont on ignore LEQUEL est inutilisable pour empiler les étages : il faut
  // demander, sinon la reconstruction poserait deux plans au même endroit.
  return document.type === "floor_plan" && document.level === null;
}

/** Les documents dont un niveau doit être construit, dans l'ordre vertical réel. Les façades,
 *  coupes, plans masse et références n'en font jamais partie : ce ne sont pas des niveaux. */
export function orderedFloorDocuments(documents: ProjectDocument[]): ProjectDocument[] {
  const rank = (level: ProjectDocumentLevel): number => {
    if (level === "roof_terrace") return 1000;
    if (level === "roof") return 1001;
    return typeof level === "number" ? level : 999;
  };
  const floors = documents
    .filter((document) => (document.type === "floor_plan" || document.type === "roof_plan") && document.level !== null)
    .sort((a, b) => rank(a.level) - rank(b.level) || a.order - b.order);
  // LE MÊME FICHIER DÉPOSÉ DEUX FOIS N'EST PAS DEUX ÉTAGES. Redéposer une planche dans un projet
  // qui la contient déjà recrée ses vues à l'identique : même nom, même taille, même niveau. Ce
  // n'est pas un conflit à faire trancher par l'utilisateur — il n'y a rien à choisir entre deux
  // copies exactes — et le dossier restait bloqué sur « deux documents désignent le même niveau ».
  // La première copie porte le niveau ; les suivantes sont ignorées ici, sans être supprimées.
  const seen = new Set<string>();
  return floors.filter((document) => {
    const key = `${String(document.level)}|${document.type}|${document.byteSize}|${document.filename}`;
    if (seen.has(key)) return false;
    seen.add(key);
    return true;
  });
}

/** Le dossier est-il prêt à être reconstruit ? Il faut au moins un plan de niveau, et plus aucune
 *  incertitude non levée. */
export function documentSetReadiness(all: ProjectDocument[]): { ready: boolean; reason?: string; pending: string[] } {
  // Un fichier dont les vues ont été extraites n'est plus jugé : ce sont ses vues qui doivent être
  // classées, et lui n'est plus qu'une pièce jointe.
  const documents = analysableDocuments(all);
  const pending = documents.filter(needsConfirmation).map((document) => document.id);
  const floors = orderedFloorDocuments(documents);
  // Une maquette BIM porte déjà tous ses niveaux : elle se suffit à elle-même, là où des plans
  // séparés doivent être empilés.
  const models = documents.filter((document) => document.type === "bim_model");
  if (floors.length === 0 && models.length === 0) return { ready: false, reason: "Aucun plan de niveau identifié : indiquez au moins un document comme RDC ou étage, ou déposez une maquette IFC.", pending };
  if (pending.length > 0) return { ready: false, reason: `${pending.length} document${pending.length > 1 ? "s" : ""} à confirmer avant la reconstruction.`, pending };
  if (models.length > 1) return { ready: false, reason: "Deux maquettes BIM dans le même dossier : gardez celle qui décrit ce bâtiment.", pending };
  // Deux plans sur le MÊME niveau produiraient deux étages superposés au même endroit.
  const seen = new Set<string>();
  for (const document of floors) {
    const key = String(document.level);
    if (seen.has(key)) return { ready: false, reason: "Deux documents désignent le même niveau : corrigez-en un.", pending };
    seen.add(key);
  }
  return { ready: true, pending: [] };
}
