// Image guide for conversational image editors: the source photo with magenta target regions.
// This is not a provider-native inpainting mask. protected-photo-zone.ts enforces the
// unchanged pixels outside those same regions after the provider returns.
import type { PhotoZone, PhotoZoneAction } from "./photo-zone.ts";
import { PHOTO_ZONE_ERASING_ACTIONS } from "./photo-zone.ts";

/** Colour reserved for the placement guide, never part of the requested result. */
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

/** Returns null on decode failure; the provider rejects the request before a paid call. */
export async function buildZoneMask(photo: string, zone: PhotoZone | PhotoZone[]): Promise<string | null> {
  const match = /^data:(image\/[a-z+]+);base64,([\s\S]+)$/.exec(photo);
  if (!match) return null;
  try {
    const { createCanvas, loadImage } = await import("@napi-rs/canvas");
    const image = await loadImage(Buffer.from(match[2], "base64"));
    if (!(image.width > 0) || !(image.height > 0)) return null;
    const canvas = createCanvas(image.width, image.height);
    const context = canvas.getContext("2d");
    context.drawImage(image, 0, 0);
    for (const target of Array.isArray(zone) ? zone : [zone]) {
    const rect = zoneMaskRect(target, image.width, image.height);
    context.fillStyle = MASK_COLOUR;
    context.fillRect(rect.x, rect.y, rect.width, rect.height);
    // Liseré noir : sur un aplat clair, le bord exact du masque reste lisible même après la
    // compression que subit l'image en transit.
    context.strokeStyle = "#000000";
    context.lineWidth = Math.max(2, Math.round(Math.min(image.width, image.height) / 300));
    context.strokeRect(rect.x, rect.y, rect.width, rect.height);
    }
    return `data:image/png;base64,${canvas.toBuffer("image/png").toString("base64")}`;
  } catch {
    return null;
  }
}
