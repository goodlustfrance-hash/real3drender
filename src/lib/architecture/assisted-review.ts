// PARCOURS ASSISTÉ : QUELQUES QUESTIONS UTILES, DANS LA LANGUE DE TOUT LE MONDE.
//
// LA DÉCISION PRODUIT QUE CE MODULE APPLIQUE (ticket « LIVRAISON PRODUIT », §14 et §34)
//
//   « Automatique 85 % + 2 corrections utilisateur = bonne 3D » vaut mieux que « 98 % de
//   confiance » + une mauvaise maison. Ce module est la moitié « corrections » de cette phrase.
//
//   Il existe DÉJÀ une résolution assistée dans le produit (user-resolution.ts) : elle demande une
//   SURFACE PORTEUSE et une ALTITUDE. C'est une vraie question, elle fonctionne, et elle reste — au
//   mode Pro, où ce vocabulaire est chez lui. Elle ne convient simplement pas à quelqu'un qui veut
//   savoir si ce trait est un mur : on ne répond pas « altitude 2,80 m » à « est-ce un mur ? ».
//
//   Ce module pose donc l'autre question, la simple, et seulement elle :
//     • une LIMITE  → Mur / Pas un mur
//     • une OUVERTURE → Porte / Fenêtre / Pas une ouverture
//     • une ZONE    → Pièce / Pas une pièce
//   plus « Je ne sais pas », qui est une réponse honnête et doit donc être acceptée.
//
// CE QU'IL NE FAIT PAS
//
//   Il ne devine rien de plus que le moteur. Il ne relit pas le PDF, n'ajoute aucun seuil de vision
//   par ordinateur, n'invente aucun élément. Il LIT le plan déjà reconstruit, repère ce qui y est
//   marqué comme incertain, écarte ce qui n'est pas structurant, regroupe ce qui n'est qu'un même
//   trait coupé en morceaux, et s'arrête. Tout le reste est du travail du moteur automatique.
//
// POURQUOI LES DÉCISIONS NE SONT PAS RANGÉES PAR IDENTIFIANT
//
//   Une reconstruction régénère les identifiants. Une décision rangée sous `wall-3f2a…` serait
//   perdue au rebuild suivant — silencieusement, ce que §4 interdit. Chaque décision porte donc une
//   SIGNATURE GÉOMÉTRIQUE stable (coordonnées arrondies au centimètre) : le même trait, reconstruit,
//   retrouve sa décision. C'est le seul moyen de tenir « réappliquées lors d'une reconstruction ».
import type { Coordinate, Door, Opening, ProjectPlan, Room, Wall, Window } from "../../types/index.ts";

/** Seuil d'incertitude. 0,8 n'est pas choisi ici : c'est celui que le reste du produit emploie déjà
 *  pour décider qu'une donnée est digne de confiance (voir SiteGroup.tsx, DocumentedFacadeElements).
 *  En employer un autre ferait diverger l'interface et le moteur. */
export const UNCERTAIN_BELOW = 0.8;

/** Un trait plus court que cela ne structure rien : ni une pièce ni une circulation. Le demander
 *  serait transformer le produit en questionnaire (§2). En mètres. */
const MIN_STRUCTURING_WALL_LENGTH = 0.5;

/** Une ouverture plus étroite que cela n'est pas « une ouverture importante » au sens de §2. */
const MIN_STRUCTURING_OPENING_WIDTH = 0.4;

// EXISTENCE ≠ COTE COMPLÈTE (§8). Une ouverture dont le plan prouve la présence, la position, le
// mur porteur et la largeur, mais PAS la hauteur, était purement et simplement absente de la 3D :
// segmentWallWithOpenings l'écarte — à juste titre, car la géométrie ne doit RIEN inventer (voir
// tests/opening-height-safety.test.ts, règle délibérée qui reste intacte). Sauf que personne ne le
// disait, et l'élément documenté disparaissait en silence. Sur le dossier Nighty Nine : 5 des 15
// ouvertures, alors que tout le reste de leur définition est prouvé.
//
// Ces cotes-ci ne sont donc pas inventées PAR LE MOTEUR : elles sont CONFIRMÉES PAR L'UTILISATEUR au
// moment où il répond « Porte » ou « Fenêtre ». Et elles restent marquées `heightStatus:
// "preview-default"` — la convention que le produit emploie déjà pour les murs et les niveaux : une
// valeur d'affichage, jamais une donnée relevée. Rien ne prétendra jamais qu'elles viennent du plan.
const CONFIRMED_DOOR_HEIGHT_M = 2.04;
const CONFIRMED_WINDOW_HEIGHT_M = 1.2;
const CONFIRMED_WINDOW_SILL_M = 0.9;

/** La hauteur de cette ouverture est-elle absente du dossier ? Si oui, elle existe sur le plan mais
 *  ne peut pas être représentée telle quelle. */
export function openingHeightUndocumented(opening: Opening): boolean {
  return !(typeof opening.height === "number" && Number.isFinite(opening.height) && opening.height > 0);
}

/** Complète UNIQUEMENT ce qui manque, jamais ce qui est documenté. Une allège relevée à 1,10 m reste
 *  à 1,10 m. Pure. */
function withConfirmedDimensions(opening: Opening, kind: "door" | "window"): Opening {
  if (!openingHeightUndocumented(opening)) return opening;
  const height = kind === "door" ? CONFIRMED_DOOR_HEIGHT_M : CONFIRMED_WINDOW_HEIGHT_M;
  const elevationZ = kind === "door" ? 0 : (opening.elevationZ ?? CONFIRMED_WINDOW_SILL_M);
  return { ...opening, height, elevationZ, heightStatus: "preview-default" };
}

/** Plafond de questions posées d'un coup. Au-delà, le reste est COMPTÉ et annoncé, jamais caché :
 *  « quelques décisions utiles, pas des centaines de segments ». */
export const MAX_ASSISTED_QUESTIONS = 12;

export type AssistedKind = "limit" | "opening" | "zone";
export type AssistedAnswer =
  | "wall" | "not-wall"
  | "door" | "window" | "not-opening"
  | "room" | "not-room"
  | "unknown";

/** Réponses ACCEPTÉES pour chaque type de question. Autorité unique : l'interface les affiche et le
 *  serveur les valide depuis cette même table, elles ne peuvent donc pas diverger. */
export const ASSISTED_ANSWERS: Record<AssistedKind, AssistedAnswer[]> = {
  limit: ["wall", "not-wall", "unknown"],
  opening: ["door", "window", "not-opening", "unknown"],
  zone: ["room", "not-room", "unknown"],
};

export const ASSISTED_ANSWER_LABELS: Record<AssistedAnswer, string> = {
  wall: "Mur", "not-wall": "Pas un mur",
  door: "Porte", window: "Fenêtre", "not-opening": "Pas une ouverture",
  room: "Pièce", "not-room": "Pas une pièce",
  unknown: "Je ne sais pas",
};

export const ASSISTED_QUESTION_LABELS: Record<AssistedKind, string> = {
  limit: "Ce trait est-il un mur ?",
  opening: "Qu'est-ce que cette ouverture ?",
  zone: "Cet espace est-il une pièce ?",
};

export interface AssistedQuestion {
  /** Stable d'une reconstruction à l'autre : c'est la signature géométrique, pas un identifiant. */
  id: string;
  kind: AssistedKind;
  /** Identifiants COURANTS visés — volatils, utilisés pour surligner à l'écran, jamais pour ranger. */
  targetIds: string[];
  /** Ce qui doit être surligné sur le plan : une polyligne pour une limite, un point pour une
   *  ouverture, un contour pour une zone. Coordonnées du plan, jamais des pixels. */
  outline: Coordinate[];
  /** Phrase affichée. Aucun identifiant, aucun seuil, aucun mot de métier. */
  label: string;
  /** Combien d'éléments cette seule question tranche (segments regroupés). */
  covers: number;
  /** Plus c'est haut, plus la réponse change la reconstruction. Sert à choisir les questions
   *  posées quand il y en a plus que le plafond — jamais affiché. */
  weight: number;
  /** Ouverture dont la hauteur n'est PAS sur le plan : elle existe, mais rien ne la représente tant
   *  qu'une cote n'est pas confirmée (§8). L'écran le dit, plutôt que de la laisser disparaître. */
  heightUndocumented?: boolean;
}

export interface AssistedDecision {
  questionId: string;
  kind: AssistedKind;
  answer: AssistedAnswer;
  actor: string;
  decidedAt: string;
}

const round = (value: number): number => Math.round(value * 100) / 100;
const point = (c: Coordinate): string => `${round(c.x)}:${round(c.y)}`;
const length = (a: Coordinate, b: Coordinate): number => Math.hypot(b.x - a.x, b.y - a.y);

/** Signature d'une limite : ses deux extrémités, ORDONNÉES — un mur tracé dans l'autre sens est le
 *  même mur, et doit retrouver la même décision. */
export function limitSignature(points: Coordinate[]): string {
  const ends = [points[0], points[points.length - 1]].map(point).sort();
  return `limit:${ends.join("|")}`;
}
export function openingSignature(opening: Opening): string {
  return `opening:${point(opening.position)}:${round(opening.width ?? opening.estimatedWidth ?? 0)}`;
}
export function zoneSignature(room: Room): string {
  return `zone:${point(room.position)}`;
}

// --- REGROUPEMENT : UN TRAIT COUPÉ EN MORCEAUX RESTE UN TRAIT ------------------------------------
//
// C'est ce qui fait la différence entre « 2 limites à confirmer » et « 57 segments à trancher ».
// Deux segments sont fondus quand ils se touchent ET qu'ils vont dans la même direction. Rien de
// plus : aucune tolérance d'angle généreuse qui fondrait deux murs perpendiculaires en un seul.

const COLLINEAR_EPSILON = 0.02;   // ~1,1° — un dessin, pas un relevé topographique
const JOIN_EPSILON = 0.05;        // 5 cm : deux segments qui se touchent, aux arrondis près

function sameDirection(a: Wall, b: Wall): boolean {
  const ax = a.end.x - a.start.x, ay = a.end.y - a.start.y;
  const bx = b.end.x - b.start.x, by = b.end.y - b.start.y;
  const na = Math.hypot(ax, ay), nb = Math.hypot(bx, by);
  if (na === 0 || nb === 0) return false;
  return Math.abs((ax * by - ay * bx) / (na * nb)) < COLLINEAR_EPSILON;
}
function touches(a: Wall, b: Wall): boolean {
  return [a.start, a.end].some((p) => [b.start, b.end].some((q) => length(p, q) <= JOIN_EPSILON));
}

/** Fond les murs incertains en chaînes colinéaires contiguës. Chaque chaîne devient UNE question. */
function groupWalls(walls: Wall[]): Wall[][] {
  const groups: Wall[][] = [];
  const taken = new Set<string>();
  for (const wall of walls) {
    if (taken.has(wall.id)) continue;
    const chain = [wall];
    taken.add(wall.id);
    let grew = true;
    while (grew) {
      grew = false;
      for (const candidate of walls) {
        if (taken.has(candidate.id)) continue;
        if (chain.some((member) => touches(member, candidate) && sameDirection(member, candidate))) {
          chain.push(candidate);
          taken.add(candidate.id);
          grew = true;
        }
      }
    }
    groups.push(chain);
  }
  return groups;
}

/** Les deux extrémités les plus éloignées d'une chaîne : la polyligne à surligner. */
function chainExtent(chain: Wall[]): Coordinate[] {
  const points = chain.flatMap((wall) => [wall.start, wall.end]);
  let best: [Coordinate, Coordinate] = [points[0], points[0]];
  let bestLength = -1;
  for (const a of points) for (const b of points) {
    const d = length(a, b);
    if (d > bestLength) { bestLength = d; best = [a, b]; }
  }
  return best;
}

// --- CE QUI EST STRUCTURANT, ET CE QUI NE L'EST PAS ----------------------------------------------

/** Distance d'un point au SEGMENT (pas à la droite qui le porte) : une cloison qui s'arrête à
 *  cinquante centimètres du mur n'y est pas rattachée. */
function distanceToSegment(p: Coordinate, a: Coordinate, b: Coordinate): number {
  const dx = b.x - a.x, dy = b.y - a.y;
  const squared = dx * dx + dy * dy;
  if (squared === 0) return length(p, a);
  const t = Math.max(0, Math.min(1, ((p.x - a.x) * dx + (p.y - a.y) * dy) / squared));
  return length(p, { x: a.x + t * dx, y: a.y + t * dy });
}

/** Un trait structure quelque chose s'il est assez long ET rattaché au reste du dessin — un segment
 *  isolé d'un mètre au milieu de rien ne ferme aucune pièce et ne connecte aucun mur.
 *
 *  RATTACHÉ SE MESURE AU SEGMENT, PAS AUX EXTRÉMITÉS. Écrit d'abord bout-à-bout, ce test ne voyait
 *  aucune cloison intérieure : une cloison rejoint presque toujours un mur porteur EN T, au milieu
 *  de sa longueur, jamais sur son coin. Constaté par les tests, qui ne trouvaient aucune question
 *  sur un plan qui en comptait. */
function structuringWall(chain: Wall[], all: Wall[]): boolean {
  const [a, b] = chainExtent(chain);
  if (length(a, b) < MIN_STRUCTURING_WALL_LENGTH) return false;
  const ids = new Set(chain.map((wall) => wall.id));
  const others = all.filter((wall) => !ids.has(wall.id));
  return [a, b].some((end) => others.some((other) => distanceToSegment(end, other.start, other.end) <= JOIN_EPSILON));
}

function uncertain(confidence: number | undefined): boolean {
  return typeof confidence === "number" && Number.isFinite(confidence) && confidence < UNCERTAIN_BELOW;
}

/** Une ouverture DÉJÀ tranchée par l'utilisateur n'est plus une question. Même règle partout : une
 *  provenance « user » sort du parcours assisté, quel que soit le score du moteur. */
function decidedByUser(provenance: { source?: string } | undefined): boolean {
  return provenance?.source === "user";
}

// --- LES QUESTIONS -------------------------------------------------------------------------------

/** Construit TOUTES les questions structurantes, sans plafond. Écrit une seule fois : `assistedQuestions`
 *  n'en est que la version coupée, et `assistedQuestionCount` la version comptée. Fonction PURE. */
function buildQuestions(plan: ProjectPlan): AssistedQuestion[] {
  const questions: AssistedQuestion[] = [];

  const uncertainWalls = plan.walls.filter((wall) => uncertain(wall.confidence) && !decidedByUser(wall.provenance));
  for (const chain of groupWalls(uncertainWalls)) {
    if (!structuringWall(chain, plan.walls)) continue;
    const outline = chainExtent(chain);
    questions.push({
      id: limitSignature(outline), kind: "limit", targetIds: chain.map((wall) => wall.id), outline,
      label: ASSISTED_QUESTION_LABELS.limit, covers: chain.length,
      // Un trait long, fait de plusieurs segments, pèse plus qu'un bout isolé : c'est lui qui ferme
      // ou ne ferme pas une pièce.
      weight: length(outline[0], outline[1]) * chain.length,
    });
  }

  const allOpenings: Opening[] = [...plan.doors, ...plan.windows, ...plan.openings];
  for (const opening of allOpenings) {
    if (decidedByUser(opening.provenance)) continue;
    const width = opening.width ?? opening.estimatedWidth ?? 0;
    if (width < MIN_STRUCTURING_OPENING_WIDTH) continue;
    // DEUX raisons d'être une question, et une seule suffit : un score bas, OU un type « opening »
    // générique — un trou dont le dossier ne dit ni porte ni fenêtre EST l'ambiguïté même, quel que
    // soit le score avec lequel il a été détecté.
    if (!uncertain(opening.confidence) && opening.type !== "opening") continue;
    questions.push({
      id: openingSignature(opening), kind: "opening", targetIds: [opening.id], outline: [opening.position],
      label: ASSISTED_QUESTION_LABELS.opening, covers: 1,
      // Une ouverture absente de la 3D pèse plus qu'une ouverture déjà visible mais mal nommée :
      // c'est elle qui manque au dessin.
      weight: openingHeightUndocumented(opening) ? width * 4 : width * 2,
      heightUndocumented: openingHeightUndocumented(opening),
    });
  }

  for (const room of plan.rooms) {
    if (!uncertain(room.confidence) || decidedByUser(room.provenance)) continue;
    questions.push({
      id: zoneSignature(room), kind: "zone", targetIds: [room.id],
      outline: room.polygon && room.polygon.length >= 3 ? room.polygon : [room.position],
      label: ASSISTED_QUESTION_LABELS.zone, covers: 1, weight: (room.estimatedArea ?? 1) / 2,
    });
  }

  // Une signature identique ne doit produire qu'une question, même si deux familles la génèrent.
  const unique = new Map<string, AssistedQuestion>();
  for (const question of questions) if (!unique.has(question.id)) unique.set(question.id, question);
  return [...unique.values()].sort((a, b) => b.weight - a.weight);
}

/** Les questions à POSER : structurantes, non déjà répondues, les plus décisives d'abord, plafonnées.
 *  Une question à laquelle on a répondu « je ne sais pas » ne revient pas : c'est une réponse.
 *  Fonction PURE. */
export function assistedQuestions(plan: ProjectPlan, decisions: AssistedDecision[] = []): AssistedQuestion[] {
  return remainingQuestions(plan, decisions).slice(0, MAX_ASSISTED_QUESTIONS);
}

/** Les mêmes, SANS plafond — pour dire « 12 affichées sur 31 » plutôt que laisser croire qu'il n'en
 *  reste que 12. */
export function remainingQuestions(plan: ProjectPlan, decisions: AssistedDecision[] = []): AssistedQuestion[] {
  const answered = new Set(decisions.map((decision) => decision.questionId));
  return buildQuestions(plan).filter((question) => !answered.has(question.id));
}

// --- APPLIQUER UNE DÉCISION ----------------------------------------------------------------------
//
// Une décision fait DEUX choses, jamais une seule : elle change le plan, et elle se garde. Changer
// le plan sans se garder, c'est une correction perdue au prochain rebuild (§4). Se garder sans
// changer le plan, c'est un bouton sans effet.
//
// Ce qu'une décision écrit sur l'élément : `provenance.source = "user"` et `confidence = 1`. Ces
// deux marques ensemble disent « tranché par l'utilisateur » — et c'est la MÊME lecture qui, en
// haut de ce fichier, sort l'élément des questions suivantes (decidedByUser). Une décision ne peut
// donc pas être reposée, et la couverture (plan-coverage.ts) la compte comme acquise.

/** État ANTÉRIEUR des seuls éléments touchés — de quoi annuler exactement, sans copier tout le plan.
 *  Une erreur ne doit jamais obliger à recommencer le projet (§5). */
export interface AssistedUndo {
  /** Murs AJOUTÉS par cette décision, à retirer pour l'annuler. Les autres champs restaurent ce qui
   *  existait déjà ; celui-ci retire ce qui n'existait pas — une addition ne s'annule pas en
   *  remettant un état, mais en enlevant ce qu'on a posé. */
  addedWallIds?: string[];
  /** Suggestions dont la réponse est effacée par cette annulation : sans cela, annuler rendait le
   *  mur mais la question restait « déjà répondue », donc invisible pour toujours. */
  suggestionIds?: string[];
  walls?: Wall[];
  doors?: Door[];
  windows?: Window[];
  openings?: Opening[];
  rooms?: Room[];
}

export interface StoredAssistedDecision extends AssistedDecision {
  undo: AssistedUndo;
}

const confirmed = <T extends { confidence: number; provenance?: { source: string } }>(element: T): T =>
  ({ ...element, confidence: 1, provenance: { ...(element.provenance ?? {}), source: "user" as const } });

/** Applique UNE réponse au plan et empile la décision. Refuse une réponse qui n'appartient pas au
 *  type de question : l'interface et le serveur lisent la même table ASSISTED_ANSWERS, mais une
 *  requête forgée ne doit pas pouvoir transformer une zone en porte. Fonction PURE. */
export function applyAssistedDecision(
  plan: ProjectPlan,
  question: AssistedQuestion,
  answer: AssistedAnswer,
  actor: string,
  at: string,
): ProjectPlan {
  if (!ASSISTED_ANSWERS[question.kind].includes(answer)) throw new Error("ANSWER_NOT_ALLOWED_FOR_QUESTION");
  if (!actor) throw new Error("ACTOR_REQUIRED");
  const targets = new Set(question.targetIds);
  const decisions = storedDecisions(plan);
  if (decisions.some((decision) => decision.questionId === question.id)) throw new Error("ALREADY_DECIDED");

  const undo: AssistedUndo = {};
  let next: ProjectPlan = plan;

  // « Je ne sais pas » EST une réponse : elle retire la question sans toucher au plan. Le moteur
  // garde son résultat automatique, et on cesse de redemander. Ne rien enregistrer reposerait la
  // même question à chaque ouverture du projet.
  if (answer !== "unknown") {
    if (question.kind === "limit") {
      undo.walls = plan.walls.filter((wall) => targets.has(wall.id));
      next = answer === "not-wall"
        ? { ...plan, walls: plan.walls.filter((wall) => !targets.has(wall.id)) }
        : { ...plan, walls: plan.walls.map((wall) => (targets.has(wall.id) ? confirmed(wall) : wall)) };
    } else if (question.kind === "opening") {
      undo.doors = plan.doors.filter((item) => targets.has(item.id));
      undo.windows = plan.windows.filter((item) => targets.has(item.id));
      undo.openings = plan.openings.filter((item) => targets.has(item.id));
      const found = [...plan.doors, ...plan.windows, ...plan.openings].find((item) => targets.has(item.id));
      const without = {
        doors: plan.doors.filter((item) => !targets.has(item.id)),
        windows: plan.windows.filter((item) => !targets.has(item.id)),
        openings: plan.openings.filter((item) => !targets.has(item.id)),
      };
      if (answer === "not-opening" || !found) {
        next = { ...plan, ...without };
      } else if (answer === "door") {
        // Le type CHANGE et l'élément change de liste : une porte rangée dans `windows` ne serait
        // pas une porte pour le moteur 3D, qui lit ces listes séparément.
        next = { ...plan, ...without, doors: [...without.doors, { ...withConfirmedDimensions(confirmed(found), "door"), type: "door" as const }] };
      } else {
        next = { ...plan, ...without, windows: [...without.windows, { ...withConfirmedDimensions(confirmed(found), "window"), type: "window" as const }] };
      }
    } else {
      undo.rooms = plan.rooms.filter((room) => targets.has(room.id));
      next = answer === "not-room"
        ? { ...plan, rooms: plan.rooms.filter((room) => !targets.has(room.id)) }
        : { ...plan, rooms: plan.rooms.map((room) => (targets.has(room.id) ? confirmed(room) : room)) };
    }
  }

  const stored: StoredAssistedDecision = { questionId: question.id, kind: question.kind, answer, actor, decidedAt: at, undo };
  return { ...next, assistedDecisions: [...decisions, stored] };
}

/** Décisions déjà prises sur ce plan. Tolère un plan qui n'en a jamais eu — tous les projets
 *  existants sont dans ce cas, et aucun ne doit se mettre à planter. */
export function storedDecisions(plan: ProjectPlan): StoredAssistedDecision[] {
  return Array.isArray(plan.assistedDecisions) ? plan.assistedDecisions : [];
}

/** Annule la DERNIÈRE décision : le plan retrouve exactement ce qu'il était, et la question revient.
 *  Renvoie le plan inchangé s'il n'y a rien à annuler — jamais une exception pour un bouton qu'on a
 *  cliqué une fois de trop. Fonction PURE. */
export function undoLastAssistedDecision(plan: ProjectPlan): ProjectPlan {
  const decisions = storedDecisions(plan);
  const last = decisions[decisions.length - 1];
  if (!last) return plan;
  const rest = decisions.slice(0, -1);
  const { undo } = last;
  const restore = <T extends { id: string }>(current: T[], previous: T[] | undefined): T[] => {
    if (!previous || previous.length === 0) return current;
    const ids = new Set(previous.map((item) => item.id));
    return [...current.filter((item) => !ids.has(item.id)), ...previous];
  };
  const removed = new Set(undo.addedWallIds ?? []);
  const reopened = new Set(undo.suggestionIds ?? []);
  // Changing an opening's type also moves it between collections. Remove the current
  // representation from ALL three collections before restoring its original family.
  // Otherwise an originally generic opening leaves a duplicate door/window after undo.
  const openingIds = new Set([...(undo.doors ?? []), ...(undo.windows ?? []), ...(undo.openings ?? [])].map(item => item.id));
  return {
    ...plan,
    suggestionDecisions: suggestionDecisions(plan).filter((decision) => !reopened.has(decision.id)),
    walls: restore(plan.walls, undo.walls).filter((wall) => !removed.has(wall.id)),
    doors: restore(plan.doors.filter(item => !openingIds.has(item.id)), undo.doors),
    windows: restore(plan.windows.filter(item => !openingIds.has(item.id)), undo.windows),
    openings: restore(plan.openings.filter(item => !openingIds.has(item.id)), undo.openings),
    rooms: restore(plan.rooms, undo.rooms),
    assistedDecisions: rest,
  };
}

/** RÉAPPLIQUE les décisions déjà prises à un plan FRAÎCHEMENT reconstruit. C'est la promesse de §4 :
 *  une reconstruction régénère les identifiants, mais pas la géométrie — les décisions retrouvent
 *  donc leurs éléments par SIGNATURE. Une décision dont l'élément a disparu du nouveau plan est
 *  conservée telle quelle (elle redeviendra applicable si l'élément revient), jamais effacée en
 *  silence. Fonction PURE. */
export function reapplyAssistedDecisions(plan: ProjectPlan, decisions: StoredAssistedDecision[]): ProjectPlan {
  let next: ProjectPlan = { ...plan, assistedDecisions: [] };
  for (const decision of decisions) {
    const question = buildQuestions(next).find((candidate) => candidate.id === decision.questionId);
    if (!question) {
      // L'élément n'est plus proposé : soit il a disparu, soit le moteur en est désormais sûr. La
      // décision est gardée — elle ne doit pas être perdue silencieusement — mais rien n'est forcé.
      next = { ...next, assistedDecisions: [...storedDecisions(next), decision] };
      continue;
    }
    next = applyAssistedDecision(next, question, decision.answer, decision.actor, decision.decidedAt);
  }
  return next;
}

// --- AJOUTER CE QUI N'A JAMAIS ÉTÉ EXTRAIT (ticket « LIVRAISON PRODUIT », §6) ---------------------
//
// Les questions ci-dessus portent sur ce que le moteur a PRODUIT : elles confirment ou refusent. Or
// une cloison que le moteur n'a jamais tracée n'est pas incertaine — elle est absente, et aucune
// confirmation ne peut la faire apparaître. C'est exactement le cas de la distribution que la
// planche Nighty Nine dessine en encre rouge : la passe de récupération (partition-recovery.ts) en
// retrouve une partie, le dossier prouve qu'il en manque d'autres (documentedSpaceGaps), et il faut
// bien un moyen de les poser.
//
// D'où ce filet de sécurité, et son ordre : automatique d'abord, correction manuelle SEULEMENT pour
// ce qui reste. Le mur ajouté est un mur comme les autres — même type, même géométrie — avec une
// provenance qui dit d'où il vient.

/** Épaisseur donnée à un mur ajouté : la MÉDIANE de celles déjà mesurées sur ce plan. Reprendre ce
 *  que la planche fait vaut mieux qu'une valeur d'usage, et une médiane résiste aux murs extrêmes
 *  mieux qu'une moyenne. Repli sur 0,10 m — une cloison — si le plan n'en mesure aucune. */
export function medianWallThickness(plan: ProjectPlan): number {
  const values = plan.walls.map((wall) => wall.thickness).filter((value): value is number => typeof value === "number" && value > 0).sort((a, b) => a - b);
  if (values.length === 0) return 0.1;
  return values[Math.floor(values.length / 2)];
}

/** Longueur minimale d'un mur ajouté : en dessous, c'est un clic qui a glissé, pas un ouvrage. */
export const MIN_ADDED_WALL_LENGTH_M = 0.3;

/** Ajoute un mur TRACÉ PAR L'UTILISATEUR. Il porte `provenance.source = "user"` et `confidence = 1`
 *  — les deux mêmes marques qu'une décision assistée, donc le parcours ne le remettra jamais en
 *  question. Reprend l'épaisseur et la hauteur de la planche plutôt que d'en inventer. PURE : le
 *  recalcul des pièces est fait par l'appelant, avec le moteur qui en a déjà la charge. */
export function addUserWall(plan: ProjectPlan, start: Coordinate, end: Coordinate, actor: string, at: string, options: { thickness?: number; suggestionId?: string } = {}): ProjectPlan {
  if (!actor) throw new Error("ACTOR_REQUIRED");
  for (const value of [start.x, start.y, end.x, end.y]) if (!Number.isFinite(value)) throw new Error("INVALID_GEOMETRY");
  if (Math.hypot(end.x - start.x, end.y - start.y) < MIN_ADDED_WALL_LENGTH_M) throw new Error("WALL_TOO_SHORT");
  const reference = plan.walls[0];
  const wall: Wall = {
    id: `wall-user-${at}-${plan.walls.length}`,
    start: { x: start.x, y: start.y },
    end: { x: end.x, y: end.y },
    // Épaisseur MESURÉE quand elle l'a été (une séparation confirmée porte la sienne), sinon la
    // médiane de la planche. Jamais une valeur d'usage.
    thickness: options.thickness ?? medianWallThickness(plan),
    thicknessStatus: "known",
    height: reference?.height ?? plan.levels[0]?.height ?? 2.5,
    heightStatus: reference?.heightStatus ?? "derived-from-level",
    baseElevationZ: reference?.baseElevationZ ?? 0,
    levelId: reference?.levelId ?? plan.levels[0]?.id,
    confidence: 1,
    provenance: { source: "user", analyzedAt: at },
  };
  // UN MUR POSÉ S'ANNULE COMME UNE RÉPONSE. Sans décision empilée, « Annuler » ne voyait rien à
  // annuler : le mur restait, et la topologie ne revenait jamais à son état d'avant. La décision
  // porte l'identifiant du mur posé — c'est ce que l'annulation retire.
  const decision: StoredAssistedDecision = {
    questionId: `add-wall:${wall.id}`, kind: "limit", answer: "wall", actor, decidedAt: at,
    undo: { addedWallIds: [wall.id], rooms: plan.rooms, ...(options.suggestionId ? { suggestionIds: [options.suggestionId] } : {}) },
  };
  return { ...plan, walls: [...plan.walls, wall], assistedDecisions: [...storedDecisions(plan), decision] };
}

// --- LES SÉPARATIONS PROPOSÉES À LA CONFIRMATION (ticket « corrections assistées ») --------------
//
// Entre « prouvé » et « bruit », il y a le cas fréquent : un trait bien dessiné, raccordé, à
// l'épaisseur d'une cloison, passant entre deux pièces que le dossier nomme séparément — mais qui
// ne referme pas l'espace à lui seul. Le moteur ne peut pas trancher ; l'utilisateur, oui. Ce qui
// suit n'est que la mémoire de ses réponses : la géométrie vient du document, jamais d'ici.

export type SuggestionAnswer = "yes" | "no" | "unknown";

export interface StoredSuggestionDecision { id: string; answer: SuggestionAnswer; actor: string; decidedAt: string }

export function suggestionDecisions(plan: ProjectPlan): StoredSuggestionDecision[] {
  return Array.isArray(plan.suggestionDecisions) ? plan.suggestionDecisions : [];
}

/** Les suggestions ENCORE À POSER : celles auxquelles personne n'a répondu. Un refus ne revient
 *  jamais ; un « je ne sais pas » non plus, sans quoi la même question tournerait en boucle. Le
 *  rapprochement se fait par SIGNATURE géométrique, donc il survit à une reconstruction du plan. */
export function pendingSuggestions(plan: ProjectPlan) {
  const answered = new Set(suggestionDecisions(plan).map((decision) => decision.id));
  return (plan.partitionSuggestions ?? []).filter((suggestion) => !answered.has(suggestion.id));
}

/** Enregistre la réponse à UNE suggestion. « Oui » pose le mur — avec l'épaisseur mesurée du trait
 *  et une provenance utilisateur, comme un mur tracé à la main. « Non » et « Je ne sais pas » ne
 *  touchent à aucune géométrie : ils ne font que retenir la réponse. PURE : le recalcul des pièces
 *  appartient à l'appelant. */
export function answerSuggestion(plan: ProjectPlan, suggestionId: string, answer: SuggestionAnswer, actor: string, at: string): ProjectPlan {
  if (!actor) throw new Error("ACTOR_REQUIRED");
  if (!["yes", "no", "unknown"].includes(answer)) throw new Error("ANSWER_NOT_ALLOWED_FOR_QUESTION");
  const suggestion = (plan.partitionSuggestions ?? []).find((item) => item.id === suggestionId);
  if (!suggestion) throw new Error("QUESTION_UNKNOWN");
  if (suggestionDecisions(plan).some((decision) => decision.id === suggestionId)) throw new Error("ALREADY_DECIDED");
  const decision: StoredSuggestionDecision = { id: suggestionId, answer, actor, decidedAt: at };
  const remembered = (next: ProjectPlan): ProjectPlan =>
    ({ ...next, suggestionDecisions: [...suggestionDecisions(plan), decision] });
  if (answer !== "yes") return remembered(plan);
  return remembered(addUserWall(plan, suggestion.start, suggestion.end, actor, at, { thickness: suggestion.thickness, suggestionId }));
}
