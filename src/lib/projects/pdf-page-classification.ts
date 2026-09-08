// CLASSIFICATION D'UNE PAGE DE PDF ARCHITECTURAL (ticket « PDF MULTIPAGE : ERREUR AUCUN PLAN DE
// NIVEAU N'A PU ÊTRE ANALYSÉ »).
//
// LE DÉFAUT CORRIGÉ
//
// Un PDF de bureau d'études n'est pas « un plan » : c'est une liasse. Le dossier Villa Mimoun en
// est l'exemple exact — 22 pages réparties en 3 fichiers, dont deux commencent par une page de
// couverture SANS AUCUN TEXTE. Le pipeline ne regardait que la page 1 (prepareFirstPage) : il
// analysait donc une couverture vide, n'y trouvait aucun mur, marquait le document en échec, et
// affichait « Aucun plan de niveau n'a pu être analysé » alors que le RDC et l'étage étaient
// présents — pages 3 et 4 du même fichier.
//
// POURQUOI CE MODULE EST DÉTERMINISTE
//
// Ces PDF portent leur texte : le cartouche est extractible tel quel, sans OCR et sans modèle de
// vision. « Plan Maçonnerie » + « RDC » + « 1/100 » sont écrits noir sur blanc dans le coin bas du
// dessin. Classer ces pages par IA coûterait un appel par page pour un résultat MOINS sûr qu'une
// lecture directe. Ce module ne fait donc appel à rien : il lit ce qui est écrit.
//
// LE CARTOUCHE A UN POIDS FORT (exigence du ticket)
//
// La distinction ne peut pas se faire sur le texte de la page entière : la planche « Détail Loge
// Gardien » (Façades p.8) contient les mots « Façade Principale », « Façade Droite », « Coupe A-A »
// dans sa zone de dessin — la lire globalement en ferait une façade de la villa. Son CARTOUCHE, lui,
// dit « Détail Loge Gardien ». Sur les 22 pages réelles, le cartouche occupe la bande basse du
// dessin (y < 0,12 en coordonnées relatives) ; c'est cette bande qui décide, le reste de la page ne
// servant que de repli quand elle ne dit rien.
//
// CE QUE CE MODULE NE FAIT PAS : deviner. Une page dont le cartouche ne porte aucun mot connu
// ressort en `other` avec une confiance basse — « Type de document à confirmer » — jamais rangée au
// hasard dans une catégorie qui déclencherait une reconstruction fausse.
import type { ProjectDocumentLevel, ProjectDocumentType } from "./project-document.ts";
import type { RasterSignature } from "./pdf-raster-signature.ts";
import type { PageOcrRead } from "./pdf-page-ocr.ts";

/** Rôle architectural d'une page. La liste est celle du ticket, à laquelle s'ajoute `cover` : une
 *  page de garde n'est pas un « autre document », c'est une page à ignorer, et le dire permet de ne
 *  pas la compter comme une incertitude. */
export type PdfPageType =
  | "plan_maconnerie"
  | "plan_architectural"
  | "plan_fondation"
  | "plan_masse"
  | "plan_faux_plafond"
  | "facade_front"
  | "facade_rear"
  | "facade_left"
  | "facade_right"
  | "section"
  | "menuiserie_schedule"
  // Corps d'état du dossier d'exécution (ticket « CLASSIFICATION LOCALE DES PAGES RASTER OASIS ») :
  // ces planches sont de vraies pièces du dossier — elles ne fabriquent aucun mur, mais les ranger
  // dans « type à confirmer » obligeait à trancher 27 fois ce que le titre disait déjà.
  | "menuiserie_aluminium"
  | "plan_electricite"
  | "plan_plomberie"
  | "plan_peinture"
  | "plan_revetement"
  | "structural_detail"
  | "ceiling_detail"
  | "cover"
  | "other";

/** Ce qu'une page a le DROIT d'apporter à la reconstruction. C'est la traduction directe des règles
 *  métier du ticket : une fondation ne crée pas de murs habitables, une façade ne crée pas de
 *  niveau, un faux plafond ne remplace jamais la maçonnerie, un repérage menuiserie enrichit des
 *  ouvertures existantes sans jamais en dessiner le plan. */
export type PageContribution =
  /** Murs, pièces et ouvertures en plan. */
  | "xy"
  /** Hauteurs, altitudes, dalles, toiture. */
  | "z"
  /** Contrôle du nombre et de la position des ouvertures. */
  | "openings_control"
  /** Référence, largeur, hauteur, allège, linteau, matériau, type d'ouvrant. */
  | "openings_detail"
  /** Hauteur sous plafond. */
  | "ceiling_height"
  /** Implantation, terrain, extérieurs. */
  | "site"
  /** Aménagement extérieur RÉELLEMENT dessiné : piscine, terrasses, cheminements, plantations
   *  (ticket « PLAN DE MASSE / AMÉNAGEMENT »). Distinct de "site", qui ne dit que « où » : un plan
   *  de fondation situe l'ouvrage, un plan d'aménagement dessine le jardin. */
  | "exterior"
  /** Donnée locale seulement. */
  | "local_detail";

export interface PdfPageClassification {
  type: PdfPageType;
  /** L'ouvrage concerné quand la page le nomme — « Loge Gardien » face à la villa. `null` = l'ouvrage
   *  principal du dossier. Sert à ne JAMAIS fusionner deux bâtiments distincts. */
  structure: string | null;
  level: ProjectDocumentLevel;
  /** Échelle lue telle quelle (« 1/100 »), jamais recalculée. */
  scale: string | null;
  confidence: number;
  /** D'où vient la décision : le cartouche, le contenu de la page, ou rien. */
  sourceKind: "cartouche" | "content" | "none";
  contributionAllowed: PageContribution[];
  /** Nom affiché de la page (« Maçonnerie RDC », « Façade principale », « Couverture »). */
  label: string;
  /** Les mots qui ont conduit à la décision : le ticket exige de pouvoir la vérifier. */
  reason: string;
  /** La lecture OCR qui a servi, quand la page n'avait pas de texte : texte BRUT, zone lue et
   *  confiance du moteur. Conservée telle quelle — une décision prise sur une lecture incertaine
   *  doit pouvoir être relue par l'utilisateur, pas seulement subie. */
  ocr?: PageOcrRead;
}

export interface PdfTextItem { text: string; x: number; y: number }
export interface PdfPageText { pageNumber: number; width: number; height: number; items: PdfTextItem[] }

/** Bande basse du dessin où se trouve le cartouche, en fraction de la hauteur de page. Mesurée sur
 *  les 22 pages réelles du dossier Villa Mimoun : l'objet, le niveau et l'échelle y sont tous entre
 *  y = 0,03 et y = 0,08 ; le premier texte de la zone de dessin apparaît à 0,15. */
export const CARTOUCHE_BAND = 0.12;

/** Comparaison insensible à la casse, aux accents et aux espaces multiples : « Maçonnerie »,
 *  « MACONNERIE » et « Maconnerie » sont le même mot sur un plan. */
export function normalise(text: string): string {
  return text.normalize("NFD").replace(/[\u0300-\u036f]/g, "").toLowerCase().replace(/\s+/g, " ").trim();
}

/** Le texte du cartouche : la bande basse, dans l'ordre de lecture. */
export function cartoucheText(page: PdfPageText): string {
  return normalise(page.items.filter((item) => item.y <= CARTOUCHE_BAND).map((item) => item.text).join(" "));
}
export function pageText(page: PdfPageText): string {
  return normalise(page.items.map((item) => item.text).join(" "));
}

const CONTRIBUTIONS: Record<PdfPageType, PageContribution[]> = {
  plan_maconnerie: ["xy"],
  plan_architectural: ["xy"],
  // Une fondation NE CRÉE PAS les murs habitables : elle situe l'ouvrage, rien de plus.
  plan_fondation: ["site"],
  plan_masse: ["site", "exterior"],
  // Un faux plafond renseigne la hauteur sous plafond et ne remplace JAMAIS la maçonnerie.
  plan_faux_plafond: ["ceiling_height"],
  facade_front: ["z", "openings_control"],
  facade_rear: ["z", "openings_control"],
  facade_left: ["z", "openings_control"],
  facade_right: ["z", "openings_control"],
  section: ["z"],
  // Un repérage menuiserie enrichit des ouvertures existantes ; il ne dessine aucun mur.
  menuiserie_schedule: ["openings_detail"],
  // Un repérage aluminium décrit les MÊMES ouvrages qu'un repérage menuiserie : références,
  // dimensions, types d'ouvrant. Il enrichit donc les ouvertures, sans jamais dessiner un mur.
  menuiserie_aluminium: ["openings_detail"],
  // Électricité, plomberie, peinture, calepinage : données locales. Elles n'entrent ni dans la
  // géométrie ni dans les hauteurs — les y laisser entrer déformerait le bâtiment.
  plan_electricite: ["local_detail"],
  plan_plomberie: ["local_detail"],
  plan_peinture: ["local_detail"],
  plan_revetement: ["local_detail"],
  structural_detail: ["local_detail"],
  ceiling_detail: ["local_detail"],
  cover: [],
  other: [],
};

/** Type de document du dossier correspondant à une page. C'est la charnière avec tout le pipeline
 *  déjà en place (empilement des niveaux, coupes/façades) : une page classée devient un document
 *  ordinaire, et rien en aval n'a besoin de savoir qu'elle vient d'un PDF. */
export function documentTypeOf(type: PdfPageType, level: ProjectDocumentLevel): ProjectDocumentType {
  if (type === "plan_maconnerie" || type === "plan_architectural") return level === "roof" || level === "roof_terrace" ? "roof_plan" : "floor_plan";
  if (type === "plan_masse") return "site_plan";
  if (type === "section") return "section";
  if (type === "facade_front" || type === "facade_rear" || type === "facade_left" || type === "facade_right") return "elevation";
  // Fondation, faux plafond, coupes de faux plafond, menuiseries, détails : `other`, C'EST-À-DIRE
  // « pièce du dossier qui ne fabrique aucune géométrie ». Le vocabulaire des documents n'a pas de
  // catégorie pour chacun, et les ranger dans la catégorie voisine la plus proche serait pire que
  // de ne pas les ranger : une fondation classée « plan masse » ou une coupe de faux plafond
  // classée « coupe » entrerait dans les contraintes verticales du bâtiment, alors que sa
  // contribution déclarée est purement locale (voir CONTRIBUTIONS). Le rôle exact reste porté par
  // la page elle-même — c'est lui qui s'affiche sur sa carte.
  return "other";
}

/** Toutes les valeurs de `PdfPageType`, pour valider un rôle relu depuis le disque. Dérivée des
 *  libellés : ajouter un rôle sans l'ajouter ici est impossible — le typage l'exige. */
export const PDF_PAGE_TYPES: PdfPageType[] = ["plan_maconnerie", "plan_architectural", "plan_fondation", "plan_masse", "plan_faux_plafond", "facade_front", "facade_rear", "facade_left", "facade_right", "section", "menuiserie_schedule", "menuiserie_aluminium", "plan_electricite", "plan_plomberie", "plan_peinture", "plan_revetement", "structural_detail", "ceiling_detail", "cover", "other"];

export const PAGE_TYPE_LABELS: Record<PdfPageType, string> = {
  plan_maconnerie: "Plan de maçonnerie",
  plan_architectural: "Plan architectural",
  plan_fondation: "Plan de fondation",
  plan_masse: "Plan de masse / aménagement",
  plan_faux_plafond: "Plan de faux plafond",
  facade_front: "Façade principale",
  facade_rear: "Façade arrière",
  facade_left: "Façade latérale gauche",
  facade_right: "Façade latérale droite",
  section: "Coupe",
  menuiserie_schedule: "Repérage menuiserie",
  menuiserie_aluminium: "Menuiserie aluminium",
  plan_electricite: "Plan électricité",
  plan_plomberie: "Plan plomberie",
  plan_peinture: "Peinture / surfaces",
  plan_revetement: "Calepinage / revêtements",
  structural_detail: "Détail constructif",
  ceiling_detail: "Coupes de faux plafond",
  cover: "Couverture",
  other: "Type de document à confirmer",
};

// --- Lecture du niveau ---------------------------------------------------------------------------

interface LevelMatch { level: ProjectDocumentLevel; word: string }

/** Le NIVEAU tel que le cartouche le nomme. « Terrasse » est un niveau de toiture, pas un étage :
 *  le confondre poserait un plancher habitable au-dessus du dernier étage. */
function readLevel(text: string): LevelMatch | null {
  if (/\bsous[ -]?sol\b|\br-1\b/.test(text)) return { level: -1, word: "sous-sol" };
  if (/\brdc\b|rez[ -]de[ -]chauss|\br\+?0\b/.test(text)) return { level: 0, word: "RDC" };
  if (/\betage\b|\br\+?1\b|1er etage/.test(text)) return { level: 1, word: "étage" };
  if (/\betage 2\b|\br\+?2\b/.test(text)) return { level: 2, word: "étage 2" };
  if (/\bterrasse\b/.test(text)) return { level: "roof_terrace", word: "terrasse" };
  if (/\btoiture\b|\bcouverture du batiment\b/.test(text)) return { level: "roof", word: "toiture" };
  return null;
}

function readScale(text: string): string | null {
  const match = /\b1\s*[/:]\s*(\d{2,4})\b/.exec(text);
  return match ? `1/${match[1]}` : null;
}

/** L'ouvrage nommé par la page, quand ce n'est PAS l'ouvrage principal. Le dossier Villa Mimoun
 *  contient une planche « Détail Loge Gardien » : la loge est un second bâtiment, et ses façades ne
 *  doivent jamais contraindre la villa (exigence explicite du ticket). */
function readStructure(text: string): string | null {
  if (/\bloge (du )?gardien\b/.test(text)) return "Loge gardien";
  if (/\bgarage\b/.test(text) && /\bplan\b/.test(text) && !/\bvilla\b/.test(text)) return "Garage";
  return null;
}

// --- Classement ----------------------------------------------------------------------------------

interface Rule { test: (text: string) => boolean; type: PdfPageType; word: string }

// L'ORDRE EST LA RÈGLE MÉTIER. Une page porte souvent plusieurs mots ; c'est l'OBJET du cartouche
// qui tranche, et l'objet le plus spécifique gagne. « Repérage Menuiserie » l'emporte sur le
// « Plan RDC » écrit juste à côté (c'est le niveau que ce repérage concerne, pas un plan de murs) ;
// « Plan aménagement jardin » l'emporte sur le « Plan Maçonnerie » du même cartouche ; un faux
// plafond COUPÉ est une coupe de faux plafond, pas un plan de faux plafond.
const RULES: Rule[] = [
  { test: (t) => /reperage aluminium|plan aluminium/.test(t), type: "menuiserie_aluminium", word: "aluminium" },
  { test: (t) => /reperage menuiserie|\bmenuiserie\b|les fenetres\b/.test(t), type: "menuiserie_schedule", word: "repérage menuiserie" },
  { test: (t) => /amenagement jardin|plan de masse|\bplan masse\b|\bimplantation\b/.test(t), type: "plan_masse", word: "aménagement / masse" },
  { test: (t) => /faux plafond/.test(t), type: "plan_faux_plafond", word: "plan faux plafond" },
  { test: (t) => /\bfondation/.test(t), type: "plan_fondation", word: "fondation" },
  { test: (t) => /\bdetail\b/.test(t), type: "structural_detail", word: "détail" },
  { test: (t) => /\belectricite\b|\belectricit|\bluminaire/.test(t), type: "plan_electricite", word: "électricité" },
  { test: (t) => /\bplomberie\b/.test(t), type: "plan_plomberie", word: "plomberie" },
  { test: (t) => /\bpeinture\b/.test(t), type: "plan_peinture", word: "peinture" },
  { test: (t) => /\bcalepinage\b|\brevetement/.test(t), type: "plan_revetement", word: "calepinage / revêtement" },
  { test: (t) => /facade (laterale )?droite|facade est\b/.test(t), type: "facade_right", word: "façade droite" },
  { test: (t) => /facade (laterale )?gauche|facade ouest\b/.test(t), type: "facade_left", word: "façade gauche" },
  { test: (t) => /facade arriere|facade nord\b|\bpignon arriere/.test(t), type: "facade_rear", word: "façade arrière" },
  // Le PLURIEL compte : une planche s'intitule « Façades » ou « ELEVATIONS », jamais « Façade ».
  // Villa Mimoun titrait ses planches au singulier, ce qui masquait le trou.
  { test: (t) => /facade principale|facade avant|facade sud\b|\bfacades?\b|\belevations?\b/.test(t), type: "facade_front", word: "façade principale" },
  { test: (t) => /\bcoupe\b|\bcoupes\b/.test(t), type: "section", word: "coupe" },
  { test: (t) => /plan macon|\bmaconnerie\b/.test(t), type: "plan_maconnerie", word: "plan maçonnerie" },
  { test: (t) => /\btoiture\b/.test(t), type: "plan_architectural", word: "plan toiture" },
  // « PLAN REZ-DE-CHAUSSÉE » écrit en toutes lettres est un plan de niveau au même titre que
  // « Plan RDC » : readLevel le comprenait déjà, la règle d'objet non — c'est ce décalage qui
  // laissait la première planche d'Oasis sans rôle.
  { test: (t) => /plan (rdc|etage|niveau)|plan architectural|\bniveau\b|rez[ -]?de[ -]?chauss/.test(t), type: "plan_architectural", word: "plan de niveau" },
];

/** Nom affiché : le rôle, complété par le niveau ou le repère de coupe quand la page en porte un. */
function labelFor(type: PdfPageType, level: ProjectDocumentLevel, text: string): string {
  if (type === "section") {
    const marks = [...text.matchAll(/\bcoupe ([a-z])-\1\b/g)].map((match) => match[1].toUpperCase());
    const unique = [...new Set(marks)];
    if (unique.length === 1) return `Coupe ${unique[0]}-${unique[0]}`;
    if (unique.length > 1) return `Coupes ${unique.map((mark) => `${mark}-${mark}`).join(", ")}`;
  }
  const base = PAGE_TYPE_LABELS[type];
  if (level === null || level === undefined) return base;
  const suffix = level === "roof_terrace" ? "terrasse" : level === "roof" ? "toiture" : level === 0 ? "RDC" : level === -1 ? "sous-sol" : `étage ${level}`;
  // Le rôle nomme déjà son niveau (« Façade principale ») : ne pas le répéter.
  if (type.startsWith("facade")) return base;
  return `${base} — ${suffix}`;
}

/** Ce que la page ne peut pas dire d'elle-même, et qui vient du DOCUMENT ou de ses pixels.
 *  Optionnel : sans lui, le classement reste exactement celui d'avant (Villa Mimoun inchangé). */
export interface PdfPageContext {
  /** `false` quand AUCUNE page du PDF ne porte de texte extractible. C'est un fait du DOCUMENT, pas
   *  de la page : c'est précisément ce qui distingue « page de garde vide dans une liasse
   *  vectorielle » de « liasse entièrement scannée ». */
  documentHasTextLayer: boolean;
  /** Ce que les pixels de CETTE page montrent, lorsqu'elle a été rendue. Absent = non rendue. */
  raster?: RasterSignature | null;
  /** Ce que l'OCR a lu dans le bandeau de titre ou le cartouche. Absent = pas de lecture. */
  ocr?: PageOcrRead | null;
}

/** UNE PAGE SANS TEXTE DANS UNE LIASSE SANS TEXTE N'EST PAS UNE COUVERTURE.
 *
 *  Villa Oasis : 33 pages, aucune police, 66 images. L'ancienne règle « pas de texte = page de
 *  garde » y voyait 33 couvertures à 0,75 de confiance — une certitude fausse, et les 33 pages
 *  disparaissaient du dossier. Ici on dit ce qu'on voit et RIEN de plus : le rôle reste à préciser,
 *  la confiance reste basse, et la page rejoint le dossier au lieu d'être jetée. */
function rasterClassification(signature: RasterSignature | null, read: PageOcrRead | null): PdfPageClassification {
  const base = { structure: null, level: null, scale: null, sourceKind: "none" as const, contributionAllowed: [] as PageContribution[] };

  // LE TITRE LU L'EMPORTE SUR LES PIXELS. Les mêmes règles que pour une planche vectorielle sont
  // appliquées au texte OCR : « PLAN REZ-DE-CHAUSSÉE » donne un plan de niveau RDC, exactement
  // comme s'il avait été extrait du cartouche. La zone lue est étroite (titre, puis cellule objet
  // du cartouche) : elle ne contient pas les mots de la zone de dessin, qui égareraient le
  // classement — c'est la même prudence que CARTOUCHE_BAND.
  if (read) {
    const text = normalise(read.text);
    const decided = decide(text, text);
    if (decided.type !== "other") {
      return { ...decided, confidence: ocrConfidence(decided.confidence, read), ocr: read,
        reason: `OCR ${read.zone} (${read.confidence} %) : « ${read.text.slice(0, 70)} » — ${decided.reason}` };
    }
  }

  if (!signature) {
    return { ...base, type: "other", confidence: 0.2, label: "Page image — rôle à préciser", ...(read ? { ocr: read } : {}),
      reason: read ? `OCR ${read.zone} : « ${read.text.slice(0, 70)} » — aucun objet reconnu, rôle à préciser.` : "Aucune couche texte dans ce PDF, et aucune lecture OCR : rôle à préciser." };
  }
  // Une page réellement vierge est une page de garde — c'est une mesure, pas une supposition.
  if (signature.kind === "blank") return { ...base, type: "cover", confidence: signature.confidence, label: PAGE_TYPE_LABELS.cover, reason: signature.reason, ...(read ? { ocr: read } : {}) };
  const label = signature.kind === "image" ? "Image / rendu — référence"
    : signature.kind === "dense" ? "Tableau ou nomenclature — rôle à préciser"
    : "Dessin technique — rôle à préciser";
  return { ...base, type: "other", confidence: signature.confidence, label, reason: read ? `${signature.reason} OCR ${read.zone} : « ${read.text.slice(0, 50)} » — aucun objet reconnu.` : signature.reason, ...(read ? { ocr: read } : {}) };
}

/** CONFIANCE D'UNE DÉCISION PRISE SUR DE L'OCR (§3 du ticket). Elle ne vaut JAMAIS celle d'un texte
 *  réellement extrait du PDF : 0,85 au mieux, contre 0,95 pour un cartouche vectoriel. Un titre net
 *  et sûr passe le seuil de confirmation ; une lecture partielle reste sous ce seuil et demande donc
 *  une correction — c'est exactement ce que le ticket exige, et jamais l'inverse. */
function ocrConfidence(base: number, read: PageOcrRead): number {
  const quality = read.confidence >= 80 ? 0.85 : read.confidence >= 55 ? 0.65 : 0.45;
  return Math.min(base, quality);
}

/** Classe UNE page. `page.items` porte des positions RELATIVES (0 à 1, origine en bas à gauche) :
 *  c'est ce qui permet au cartouche d'avoir le poids fort exigé par le ticket, indépendamment du
 *  format du dessin (A3, A1, paysage ou portrait). */
export function classifyPdfPage(page: PdfPageText, context?: PdfPageContext): PdfPageClassification {
  const cartouche = cartoucheText(page);
  const whole = pageText(page);

  // Une page sans le moindre texte est une page de garde : les deux PDF du dossier réel commencent
  // exactement comme cela. On le DIT plutôt que de l'analyser comme un plan — c'est très
  // précisément ce qui produisait « Aucun plan de niveau n'a pu être analysé ».
  if (whole.length === 0) {
    // ... SAUF si le PDF entier est un scan : voir rasterClassification ci-dessus. Sans contexte,
    // le comportement est celui d'origine — une liasse vectorielle commence bien par une couverture.
    if (context?.documentHasTextLayer === false) return rasterClassification(context.raster ?? null, context.ocr ?? null);
    return { type: "cover", structure: null, level: null, scale: null, confidence: 0.75, sourceKind: "none", contributionAllowed: [], label: "Couverture", reason: "Page sans aucun texte : page de garde." };
  }
  return decide(cartouche, whole);
}

/** Applique les règles d'objet à un couple (cartouche, page entière). Extrait de classifyPdfPage
 *  pour être réutilisé TEL QUEL sur un texte lu par OCR : une planche scannée est classée par les
 *  mêmes règles qu'une planche vectorielle. Il n'y a pas deux moteurs de classement — c'est la
 *  condition pour que Villa Mimoun et Villa Oasis ne divergent jamais. */
function decide(cartouche: string, whole: string): PdfPageClassification {
  // Le cartouche décide ; le reste de la page ne sert que s'il ne dit rien.
  const fromCartouche = RULES.find((rule) => rule.test(cartouche));
  const rule = fromCartouche ?? RULES.find((item) => item.test(whole)) ?? null;
  const sourceKind: PdfPageClassification["sourceKind"] = fromCartouche ? "cartouche" : rule ? "content" : "none";
  const scope = fromCartouche ? cartouche : whole;

  if (!rule) {
    return { type: "other", structure: readStructure(whole), level: null, scale: readScale(whole), confidence: 0.3, sourceKind: "none", contributionAllowed: [], label: PAGE_TYPE_LABELS.other, reason: "Aucun mot d'objet reconnu dans le cartouche ni dans la page." };
  }

  // L'OUVRAGE se lit dans le CARTOUCHE UNIQUEMENT. Le tableau des menuiseries de la villa
  // (Maçonnerie p.9) liste au passage les fenêtres de la loge du gardien : chercher le mot dans
  // toute la page ferait basculer une planche de la villa vers un autre bâtiment.
  const structure = readStructure(cartouche);

  // Un faux plafond COUPÉ n'est pas un plan de faux plafond. Le cartouche ne le dit pas (il porte la
  // famille — « Plan Faux Plafond » — sur les deux), mais la planche de coupes titre ses dessins
  // « COUPE A-A », « COUPE B-B ». C'est donc le contenu qui distingue, à l'intérieur d'une famille
  // déjà décidée par le cartouche — jamais l'inverse.
  const type: PdfPageType = rule.type === "plan_faux_plafond" && /\bcoupe [a-z]-[a-z]\b|\bcoupes\b/.test(whole) ? "ceiling_detail" : rule.type;

  // Une façade, une coupe, un détail ou un plan de masse ne portent AUCUN niveau : leur en donner un
  // les ferait empiler comme des étages.
  const keepsLevel = type === "plan_maconnerie" || type === "plan_architectural" || type === "plan_faux_plafond" || type === "menuiserie_schedule" || type === "ceiling_detail";
  // Le NIVEAU est un champ à part du cartouche, parfois imprimé hors de la bande basse (« Plan RDC »
  // en tête du tableau d'un repérage menuiserie). Il se lit donc dans le cartouche d'abord, puis
  // dans la page — un repli sans risque ici, puisque seuls les types ci-dessus portent un niveau.
  const level = keepsLevel ? readLevel(cartouche) ?? readLevel(whole) : null;
  const resolved = level ? level.level : null;

  // Confiance : le cartouche est une lecture directe, presque certaine. Un mot trouvé ailleurs dans
  // la page reste une déduction, et un plan de niveau dont le niveau n'est pas écrit doit être
  // confirmé — l'empiler au hasard produirait deux étages au même endroit.
  let confidence = fromCartouche ? 0.95 : 0.6;
  if ((type === "plan_maconnerie" || type === "plan_architectural") && resolved === null) confidence = 0.5;
  if (structure !== null) confidence = Math.min(confidence, 0.9);

  return {
    type,
    structure,
    level: resolved,
    scale: readScale(scope) ?? readScale(whole),
    confidence,
    sourceKind,
    contributionAllowed: CONTRIBUTIONS[type],
    label: labelFor(type, resolved, whole),
    reason: `${fromCartouche ? "Cartouche" : "Texte de la page"} : « ${rule.word} »${level ? ` · niveau « ${level.word} »` : ""}${structure ? ` · ouvrage « ${structure} »` : ""}.`,
  };
}

/** Une page mérite-t-elle de devenir un document du dossier ? Une couverture, non — elle n'apporte
 *  rien et la faire apparaître comme « à confirmer » ferait du bruit. Tout le reste, oui : même un
 *  détail constructif est une pièce du dossier, et c'est à l'utilisateur de décider s'il l'écarte. */
export function isUsefulPage(classification: PdfPageClassification): boolean {
  return classification.type !== "cover";
}

/** Pré-cochée à l'import : les pages dont le rôle est sûr ET qui apportent réellement quelque chose
 *  à la reconstruction. Une page appartenant à un AUTRE ouvrage (loge gardien) n'est jamais
 *  pré-cochée : l'importer par défaut fusionnerait deux bâtiments. */
export function isPreselected(classification: PdfPageClassification): boolean {
  if (!isUsefulPage(classification)) return false;
  if (classification.structure !== null) return false;
  if (classification.type === "other") return false;
  return classification.contributionAllowed.length > 0;
}
