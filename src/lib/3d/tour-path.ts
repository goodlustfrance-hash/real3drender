// LE PARCOURS DE CAMÉRA D'UNE VIDÉO DE VISITE.
//
// Une vidéo de présentation d'un bien se tourne autour du bâtiment : un tour complet, une plongée
// depuis le ciel, une approche. Ces mouvements se calculent entièrement sur le VOLUME du projet —
// sa boîte englobante — sans rien demander à un service extérieur : la vidéo est la maquette
// elle-même, filmée, et non une image réinventée.
//
// Ce module est pur (aucun accès au navigateur ni à three.js) : il rend, pour un instant t de 0 à
// 1, où est la caméra et ce qu'elle regarde. L'enregistrement est dans tour-video.ts.

export type TourKind = "orbit" | "reveal" | "approach" | "flyover";

export interface TourPoint { x: number; y: number; z: number }
/** Boîte englobante du bâtiment, en mètres, Y vers le haut. */
export interface TourBounds { min: TourPoint; max: TourPoint }
export interface TourPose { position: TourPoint; target: TourPoint }

export const TOUR_KINDS: Array<{ id: TourKind; name: string; description: string }> = [
  { id: "orbit", name: "Tour complet", description: "La caméra fait le tour du bâtiment. La vidéo boucle sans raccord." },
  { id: "reveal", name: "Survol plongeant", description: "Depuis le ciel, la caméra descend en spirale jusqu’à une vue de trois quarts." },
  { id: "approach", name: "Approche", description: "La caméra arrive de loin, presque à hauteur d’homme, et s’arrête devant le bâtiment." },
  { id: "flyover", name: "Survol intérieur", description: "La caméra passe juste au-dessus des murs et parcourt les pièces, toiture ôtée. La vidéo boucle sans raccord." },
];

/** Les parcours qui reviennent à leur point de départ : leur dernière image précède la première. */
export const loopingTour = (kind: TourKind): boolean => kind === "orbit" || kind === "flyover";

/** Marge autour du bâtiment : il ne touche jamais le bord de l'image. */
const FIT_MARGIN = 1.06;
/** La caméra ne descend jamais sous cette hauteur au-dessus du pied du bâtiment. */
const MIN_EYE_HEIGHT_M = 1.5;
/** Survol intérieur : part des dimensions de l'emprise que parcourt la boucle, de part et d'autre du
 *  centre ; avance du regard sur la boucle ; hauteur de la caméra au-dessus des têtes de murs. */
const FLYOVER_REACH = 0.32;
const FLYOVER_LOOK_AHEAD = (62 * Math.PI) / 180;
const FLYOVER_MIN_LIFT_M = 2.4, FLYOVER_MAX_LIFT_M = 5;
/** Le survol se filme au grand-angle : de si près, un objectif normal ne montrerait qu'un pan de mur. */
export const FLYOVER_FOV_DEGREES = 58;
const STOREY_HEIGHT_M = 3;

const radians = (degrees: number) => (degrees * Math.PI) / 180;
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);
const easeOut = (t: number) => 1 - Math.pow(1 - t, 3);
const mix = (from: number, to: number, t: number) => from + (to - from) * t;
const clamp = (value: number, low: number, high: number) => Math.min(high, Math.max(low, value));

/** Le volume que la caméra doit tenir dans l'image en TOURNANT autour du bâtiment : le cylindre
 *  vertical qui l'enveloppe. Une sphère est bien trop large pour un bâtiment bas — un plateau de
 *  28 m sur 3 m de haut n'occupait qu'un tiers de l'image. */
export function tourFraming(bounds: TourBounds, aspect: number, fovDegrees: number): { centre: TourPoint; radius: number; halfHeight: number; distanceAt: (elevation: number) => number } {
  const size = { x: bounds.max.x - bounds.min.x, y: bounds.max.y - bounds.min.y, z: bounds.max.z - bounds.min.z };
  if (![size.x, size.y, size.z, aspect, fovDegrees].every(Number.isFinite) || size.x < 0 || size.y < 0 || size.z < 0 || aspect <= 0 || fovDegrees <= 0 || fovDegrees >= 180) throw new Error("Volume du bâtiment invalide");
  const radius = Math.max(0.5, Math.hypot(size.x, size.z) / 2), halfHeight = Math.max(0.25, size.y / 2);
  const vertical = Math.tan(radians(fovDegrees) / 2), horizontal = vertical * aspect;
  const centre = { x: (bounds.min.x + bounds.max.x) / 2, y: (bounds.min.y + bounds.max.y) / 2, z: (bounds.min.z + bounds.max.z) / 2 };
  // Vu sous l'élévation e, la distance est celle qui tient dans l'image les points extrêmes du
  // cylindre. EN LARGEUR, le point du disque qui déborde le plus n'est pas son bord latéral mais un
  // point un peu en avant, plus proche de la caméra donc plus gros : rayon × √(1/h² + cos²e), sur
  // le disque du haut qui s'avance encore. EN HAUTEUR, les quatre points des deux disques dans le
  // plan de visée — le pied côté caméra de trois quarts, le faîte du fond quand on plonge.
  const distanceAt = (elevation: number) => {
    const sin = Math.sin(elevation), cos = Math.cos(elevation);
    let needed = radius * Math.sqrt((FIT_MARGIN / horizontal) ** 2 + cos * cos) + halfHeight * Math.abs(sin);
    for (const along of [radius, -radius]) for (const up of [halfHeight, -halfHeight]) {
      needed = Math.max(needed, (Math.abs(-along * sin + up * cos) * FIT_MARGIN) / vertical + along * cos + up * sin);
    }
    return needed;
  };
  return { centre, radius, halfHeight, distanceAt };
}

/** L'élévation d'où le bâtiment remplit le mieux l'image. De trois quarts (24°) en format paysage ;
 *  dans un format carré ou vertical, un bâtiment BAS se regarde de plus haut, sinon il n'est qu'un
 *  trait au milieu de l'image. Une tour, elle, garde sa vue de trois quarts. */
function restingElevation(aspect: number, radius: number, halfHeight: number): number {
  const flatness = clamp(1 - halfHeight / radius / 0.8, 0, 1);
  return radians(24 + clamp((16 / 9 - aspect) * 20, 0, 26) * flatness);
}

/** La caméra à l'instant `t` (0 → 1). `startAzimuth` : l'angle, autour de la verticale, d'où part le
 *  mouvement — celui de la vue que l'utilisateur a cadrée. */
export function tourPose(kind: TourKind, t: number, bounds: TourBounds, aspect: number, fovDegrees: number, startAzimuth = Math.PI / 4): TourPose {
  const { centre, radius, halfHeight, distanceAt } = tourFraming(bounds, aspect, fovDegrees);
  const time = Math.min(1, Math.max(0, Number.isFinite(t) ? t : 0));
  if (kind === "flyover") {
    // LE SURVOL INTÉRIEUR. La caméra ne regarde plus le bâtiment de dehors : elle le parcourt, juste
    // au-dessus de ses murs, sur une boucle qui reste à l'intérieur de son emprise (une ellipse aux
    // deux tiers de ses demi-dimensions). Elle regarde DEVANT elle, vers le sol des pièces qu'elle
    // va survoler — c'est l'aménagement qu'on voit défiler, pas un volume qui tourne.
    const reachX = (bounds.max.x - bounds.min.x) * FLYOVER_REACH, reachZ = (bounds.max.z - bounds.min.z) * FLYOVER_REACH;
    const at = (angle: number) => ({ x: centre.x + reachX * Math.sin(angle), z: centre.z + reachZ * Math.cos(angle) });
    const angle = startAzimuth + time * Math.PI * 2;
    const here = at(angle), ahead = at(angle + FLYOVER_LOOK_AHEAD);
    const lift = clamp(halfHeight * 1.4, FLYOVER_MIN_LIFT_M, FLYOVER_MAX_LIFT_M);
    // Le regard descend vers le sol du niveau survolé : le dernier, sous les têtes de murs.
    const floor = Math.max(bounds.min.y, bounds.max.y - Math.min(halfHeight * 2, STOREY_HEIGHT_M));
    return { position: { x: here.x, y: bounds.max.y + lift, z: here.z }, target: { x: ahead.x, y: floor, z: ahead.z } };
  }
  const resting = restingElevation(aspect, radius, halfHeight);
  let azimuth = startAzimuth, elevation = resting, zoom = 1;
  if (kind === "orbit") {
    // Vitesse CONSTANTE : la dernière image précède exactement la première, la vidéo boucle.
    azimuth = startAzimuth + time * Math.PI * 2;
  } else if (kind === "reveal") {
    const eased = easeInOut(time);
    azimuth = startAzimuth - radians(150) * (1 - eased);
    elevation = mix(radians(78), resting, eased);
    zoom = mix(1.25, 1, eased);
  } else {
    const eased = easeOut(time);
    azimuth = startAzimuth - radians(28) * (1 - eased);
    elevation = mix(radians(9), Math.min(resting, radians(16)), eased);
    zoom = mix(1.9, 1, eased);
  }
  const range = distanceAt(elevation) * zoom;
  const flat = Math.cos(elevation) * range;
  const position = { x: centre.x + flat * Math.sin(azimuth), y: centre.y + Math.sin(elevation) * range, z: centre.z + flat * Math.cos(azimuth) };
  position.y = Math.max(position.y, bounds.min.y + MIN_EYE_HEIGHT_M);
  return { position, target: centre };
}

/** L'angle, autour de la verticale, sous lequel un point voit le centre du bâtiment. */
export function azimuthFrom(position: TourPoint, bounds: TourBounds): number {
  const dx = position.x - (bounds.min.x + bounds.max.x) / 2, dz = position.z - (bounds.min.z + bounds.max.z) / 2;
  return Math.hypot(dx, dz) < 1e-6 ? Math.PI / 4 : Math.atan2(dx, dz);
}

/** Les formats proposés. Les dimensions sont paires : le H.264 l'exige. */
export const TOUR_FORMATS = [
  { id: "landscape", name: "Paysage 16:9", detail: "Site web, YouTube, écran", width: 16, height: 9 },
  { id: "portrait", name: "Vertical 9:16", detail: "Stories, Reels, TikTok", width: 9, height: 16 },
  { id: "square", name: "Carré 1:1", detail: "Publication, annonce", width: 1, height: 1 },
] as const;
export type TourFormatId = (typeof TOUR_FORMATS)[number]["id"];

/** Dimensions en pixels d'un format, pour un grand côté donné — toujours paires. */
export function tourDimensions(format: TourFormatId, longEdge: number): { width: number; height: number } {
  const ratio = TOUR_FORMATS.find((entry) => entry.id === format) ?? TOUR_FORMATS[0];
  const scale = longEdge / Math.max(ratio.width, ratio.height);
  const even = (value: number) => Math.max(2, Math.round((value * scale) / 2) * 2);
  return { width: even(ratio.width), height: even(ratio.height) };
}
