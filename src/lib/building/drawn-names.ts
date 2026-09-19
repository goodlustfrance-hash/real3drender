import type { Room } from "../../types";

/** LES NOMS QUE LE DESSIN DONNE — et qui restent à confirmer, parce que le dossier ne les écrit pas.
 *  Module minuscule et sans dépendance : il est lu aussi par l'interface (sélecteur de pièces). */
export const FIXTURE_NAME_NOTE = "nom déduit des appareils sanitaires dessinés sur le plan — à confirmer";
export const CORRIDOR_NAME_NOTE = "nom déduit de la forme : passage étroit qui dessert plusieurs portes — à confirmer";
/** Vrai quand le nom d'une pièce vient du dessin et non d'un texte. */
export const hasDrawnName = (room: Pick<Room, "reconstructionNote">): boolean =>
  room.reconstructionNote === FIXTURE_NAME_NOTE || room.reconstructionNote === CORRIDOR_NAME_NOTE;
