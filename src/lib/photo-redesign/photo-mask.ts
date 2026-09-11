// MASQUE PIXEL RÉEL DU PHOTO STUDIO (parcours « remplacer un meuble »).
//
// Jusqu'ici la zone tracée par l'utilisateur n'était qu'une PHRASE : « le rectangle de (20 %, 40 %)
// à (60 %, 75 %) ». Un modèle d'édition d'image la situe approximativement, et surtout rien ne lui
// disait que ce qui s'y trouve devait DISPARAÎTRE — il ajoutait donc le nouveau canapé à côté de
// l'ancien. C'est le défaut mesuré du parcours prioritaire.
//
// Ce module produit une VRAIE image de masque : la photo de la pièce, recouverte d'un aplat
// magenta opaque exactement sur la zone. Elle est envoyée au fournisseur en DEUXIÈME image, à côté
// de la photo intacte. Le modèle voit alors, au pixel près, la région à vider — et il voit dans la
// première image ce qu'il y a autour pour la reconstruire.
//
// Pourquoi pas un paramètre `mask` de l'API ? Parce qu'aucun des quatre clients d'édition d'image
// réellement branchés (OpenRouter, Google, Replicate, fal.ai — voir image-edit-core.ts) n'expose de
// champ de masque pour les modèles d'édition conversationnelle utilisés ici. Une image de masque
// explicite est la forme de masque que TOUS acceptent, sans supposer de capacité qu'aucun ne
// déclare. Le jour où un modèle d'inpainting à masque natif est configuré, `zoneMaskRect` fournit
// déjà le rectangle en pixels qu'il attend.
//
// Magenta pur : aucune photographie d'intérieur ne contient cette teinte par accident, elle ne peut
// donc pas être confondue avec un objet réel de la pièce.
import type { PhotoZone, PhotoZoneAction } from "./photo-zone.ts";
import { PHOTO_ZONE_ERASING_ACTIONS } from "./photo-zone.ts";

/** Couleur d'aplat du masque. Pure, saturée, absente de tout intérieur photographié. */
export const MASK_COLOUR = "#FF00FF";

/** Rectangle du masque en PIXELS de l'image source, borné au cadre. Fonction pure — c'est aussi ce
 *  qu'attendrait un modèle d'inpainting à masque natif. */
export function zoneMaskRect(zone: PhotoZone, width: number, height: number): { x: number; y: number; width: number; height: number } {
  const x = Math.max(0, Math.min(width, Math.round(zone.x * width)));
  const y = Math.max(0, Math.min(height, Math.round(zone.y * height)));
  return {
    x, y,
    width: Math.max(1, Math.min(width - x, Math.round(zone.width * width))),
    height: Math.max(1, Math.min(height - y, Math.round(zone.height * height))),
  };
}

/** Une action de zone qui EFFACE quelque chose. « Ajouter » ne retire rien : lui joindre un masque
 *  demanderait au modèle de supprimer un objet que l'utilisateur veut garder. */
export function maskAppliesTo(zoneAction: string | undefined): boolean {
  // Une seule autorité, partagée avec l'instruction : un masque n'est dessiné que pour les actions
  // qui effacent réellement le contenu de la zone. « Modifier » (matière/couleur) ne doit surtout
  // pas en recevoir un — il ferait disparaître la surface au lieu de la repeindre.
  return PHOTO_ZONE_ERASING_ACTIONS.includes(zoneAction as PhotoZoneAction);
}

/** Construit l'image de masque. Renvoie `null` — jamais une exception — si l'image ne peut pas être
 *  décodée ou si le moteur de rendu n'est pas disponible : une génération ne doit pas échouer parce
 *  qu'un masque n'a pas pu être dessiné, elle repart alors sur la seule description textuelle. */
export async function buildZoneMask(photo: string, zone: PhotoZone): Promise<string | null> {
  const match = /^data:(image\/[a-z+]+);base64,([\s\S]+)$/.exec(photo);
  if (!match) return null;
  try {
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(Buffer.from(match[2], "base64"));
    if (!(image.width > 0) || !(image.height > 0)) return null;
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    const rect = zoneMaskRect(zone, image.width, image.height);
    context.fillStyle = MASK_COLOUR;
    context.fillRect(rect.x, rect.y, rect.width, rect.height);
    // Liseré noir : sur un aplat clair, le bord exact du masque reste lisible même après la
    // compression que subit l'image en transit.
    context.strokeStyle = "#000000";
    context.lineWidth = Math.max(2, Math.round(Math.min(image.width, image.height) / 300));
    context.strokeRect(rect.x, rect.y, rect.width, rect.height);
    return `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`;
  } catch {
    return null;
  }
}
