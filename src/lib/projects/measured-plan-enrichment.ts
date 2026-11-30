// L'IA QUALIFIE, ELLE NE MESURE PAS (ticket « REFAIRE LE PROMPT POUR UN PLAN 3D RÉALISTE »).
//
// MESURÉ en production : demander à un modèle de vision de rendre, de tête, les coordonnées de
// chaque mur d'un bâtiment donne une réponse coupée, vide (zéro mur devant trois vues d'un DWG) ou
// refusée. Un modèle COMPREND un plan ; il ne le mesure pas. Or la mesure, un DWG ou un PDF tracé
// la portent déjà, exacte.
//
// Les rôles sont donc inversés. La géométrie vient de la lecture locale. Le modèle reçoit le
// dessin, sur lequel chaque pièce sans nom porte un repère « R1 » et chaque ouverture non
// identifiée un repère « O1 », et ne répond qu'à deux questions, par repère : quel est ce local ?
// porte, fenêtre ou simple passage ? Sa réponse tient en quelques lignes — ni coupée, ni vide — et
// aucune coordonnée ne peut en sortir : elle ne déplace rien.
//
// CE QUI N'EST JAMAIS DEMANDÉ : ce que le dossier dit déjà. Une pièce nommée par son texte, une
// porte reconnue à son battant ou à sa fiche de menuiserie ne sont pas soumises au modèle.
// Rien à demander : aucun appel, donc aucun coût.
import type { Coordinate, Door, Opening, ProjectPlan, Room, Window } from "../../types/index.ts";

export interface EnrichmentImage { png: Uint8Array; width: number; height: number; toPixel: (point: Coordinate) => Coordinate }
export interface EnrichmentMarker { alias: string; kind: "room" | "opening"; at: Coordinate }

/** Ce que le modèle doit savoir de l'image qu'il reçoit : les repères, et ce qu'ils désignent. */
export const ENRICHMENT_MARKER_NOTE = "REPÈRES SUR L'IMAGE : chaque pièce à nommer porte une pastille BLEUE avec son id (R1, R2…), posée en son centre ; chaque ouverture à classer est marquée d'un POINT ORANGE, relié par un trait à son étiquette orange (O1, O2…) posée juste à côté pour ne pas cacher le dessin. Réponds uniquement avec ces id. Nomme une pièce d'après le texte écrit dedans s'il y en a un, sinon d'après ses équipements dessinés (lit, cuvette, évier, table) ; ne nomme pas une pièce dont rien ne dit l'usage. Une ouverture avec un arc de battant est une porte ; une ouverture en façade avec un vitrage dessiné est une fenêtre ; un simple vide entre deux murs reste une ouverture.";

const UNNAMED = /^(pi[èe]ce|room|espace|local)\s*\d*$/i;
/** Une pièce que le dossier n'a pas nommée : seule celle-là est soumise au modèle. */
export const isUnnamedRoom = (room: Pick<Room, "name" | "type">) => UNNAMED.test(room.name.trim()) || !room.name.trim();

const centroid = (room: Room): Coordinate => {
  const polygon = room.polygon ?? [];
  if (polygon.length < 3) return room.position;
  return { x: polygon.reduce((sum, point) => sum + point.x, 0) / polygon.length, y: polygon.reduce((sum, point) => sum + point.y, 0) / polygon.length };
};

/** Ce qui sera demandé, avec ses repères — ou rien. `levelId` restreint à un niveau d'un plan empilé. */
export function enrichmentQuestions(plan: ProjectPlan, levelId?: string): { rooms: Room[]; openings: Opening[]; markers: EnrichmentMarker[] } {
  const rooms = plan.rooms.filter((room) => (!levelId || room.levelId === levelId) && isUnnamedRoom(room) && (room.polygon?.length ?? 0) >= 3);
  const openings = plan.openings.filter((opening) => (!levelId || opening.levelId === levelId) && opening.position && opening.hostWallId);
  return {
    rooms, openings,
    markers: [...rooms.map((room, index) => ({ alias: `R${index + 1}`, kind: "room" as const, at: centroid(room) })), ...openings.map((opening, index) => ({ alias: `O${index + 1}`, kind: "opening" as const, at: opening.position }))],
  };
}

/** LE PLAN TEL QUE LE MODÈLE LE VOIT : les seuls éléments à qualifier, nommés par leur repère, dans
 *  le repère de l'image. Les murs n'y sont pas : il n'a pas à les connaître pour répondre. */
export function proxyPlan(plan: ProjectPlan, image: Pick<EnrichmentImage, "width" | "height" | "toPixel">, levelId?: string): { proxy: ProjectPlan; markers: EnrichmentMarker[]; rooms: Room[]; openings: Opening[] } {
  const { rooms, openings, markers } = enrichmentQuestions(plan, levelId);
  const proxy: ProjectPlan = {
    ...plan,
    walls: [], doors: [], windows: [], stairs: [], detectedElements: [],
    rooms: rooms.map((room, index) => ({ ...room, id: `R${index + 1}`, position: image.toPixel(centroid(room)), polygon: room.polygon!.map(image.toPixel) })),
    openings: openings.map((opening, index) => ({ ...opening, id: `O${index + 1}`, hostWallId: opening.hostWallId, position: image.toPixel(opening.position) })),
    coordinateSystem: { ...plan.coordinateSystem, sourceDimensions: { width: image.width, height: image.height }, imageToPlan: { scaleX: 1, scaleY: 1, offsetX: 0, offsetY: 0, rotationDegrees: 0 } },
  };
  return { proxy, markers, rooms, openings };
}

/** REPORTE LES RÉPONSES sur le plan mesuré : un nom, un type, la nature d'une ouverture. Aucune
 *  coordonnée, aucun mur, aucune dimension ne vient du modèle. */
export function applyEnrichment(plan: ProjectPlan, asked: { rooms: Room[]; openings: Opening[] }, answered: ProjectPlan): { plan: ProjectPlan; named: number; classified: number } {
  const roomAnswers = new Map(answered.rooms.map((room) => [room.id, room]));
  const roomIds = new Map(asked.rooms.map((room, index) => [room.id, `R${index + 1}`]));
  let named = 0;
  const rooms = plan.rooms.map((room) => {
    const answer = roomAnswers.get(roomIds.get(room.id) ?? "");
    if (!answer || isUnnamedRoom(answer) || !answer.name.trim()) return room;
    named += 1;
    return { ...room, name: answer.name.trim().slice(0, 60), ...(answer.type && answer.type !== "unknown" ? { type: answer.type } : {}), provenance: { source: "ai" as const, provider: "semantic-enrichment" } };
  });
  const openingIds = new Map(asked.openings.map((opening, index) => [`O${index + 1}`, opening.id]));
  const asDoor = new Set(answered.doors.map((door) => openingIds.get(door.id)).filter(Boolean));
  const asWindow = new Set(answered.windows.map((window) => openingIds.get(window.id)).filter(Boolean));
  const doors: Door[] = [...plan.doors], windows: Window[] = [...plan.windows], openings: Opening[] = [];
  for (const opening of plan.openings) {
    // La nature vient du modèle ; tout le reste — hôte, position, largeur, hauteur — reste mesuré.
    if (asDoor.has(opening.id)) doors.push({ ...opening, type: "door", elevationZ: 0 } as unknown as Door);
    else if (asWindow.has(opening.id)) windows.push({ ...opening, type: "window" } as unknown as Window);
    else openings.push(opening);
  }
  const classified = asDoor.size + asWindow.size;
  return named + classified === 0 ? { plan, named, classified } : { plan: { ...plan, rooms, doors, windows, openings }, named, classified };
}

/** L'ENRICHISSEMENT COMPLET d'un plan mesuré. `enrich` est l'appel payant existant (phase sémantique
 *  seule) ; `annotate` pose les repères sur l'image. Rien à demander : le plan revient tel quel,
 *  sans appel. */
export async function enrichMeasuredPlan(input: {
  plan: ProjectPlan;
  image: EnrichmentImage;
  levelId?: string;
  annotate: (image: EnrichmentImage, markers: EnrichmentMarker[]) => Promise<Uint8Array>;
  enrich: (request: { png: Uint8Array; plan: ProjectPlan }) => Promise<ProjectPlan>;
}): Promise<{ plan: ProjectPlan; asked: number; named: number; classified: number }> {
  const { proxy, markers, rooms, openings } = proxyPlan(input.plan, input.image, input.levelId);
  if (markers.length === 0) return { plan: input.plan, asked: 0, named: 0, classified: 0 };
  const png = await input.annotate(input.image, markers);
  const answered = await input.enrich({ png, plan: proxy });
  return { ...applyEnrichment(input.plan, { rooms, openings }, answered), asked: markers.length };
}
