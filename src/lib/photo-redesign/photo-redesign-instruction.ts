// Instruction système du redesign photo (étape "Photo → Imagine", puis "édition ciblée par
// zone") — même principe que FIDELITY_PREAMBLE (render-instruction.ts) : demande EXPLICITEMENT de
// préserver la structure réelle visible sur la photo, jamais de "réinventer" la pièce. Répétée en
// tête ET en fin d'instruction (redondance volontaire, même choix que render-instruction.ts) : c'est
// la règle la plus importante de ce prompt. Contrairement à FIDELITY_PREAMBLE (qui protège une
// architecture déjà CONNUE avec précision, issue d'un ProjectPlan), ici la structure n'est connue
// que par ce qui est VISIBLE sur la photo elle-même — d'où "géométrie générale visible"/"ouvertures
// visibles", jamais "les murs" au sens d'un ProjectPlan qui n'existe pas pour un projet photo (voir
// project-types.ts, ProjectSourceType "photo").
import type { PhotoZone, PhotoZoneAction } from "./photo-zone.ts";
import { describePhotoZonePosition, PHOTO_ZONE_ERASING_ACTIONS } from "./photo-zone.ts";
import type { PhotoProductReference } from "./types.ts";
import { MAX_PRODUCT_VIEWS, photoImageSlots } from "./types.ts";
import { naturalPlacementFor } from "./photo-product-selection.ts";

const FIDELITY_PREAMBLE_HEAD = `Tu reçois la photographie RÉELLE d'une pièce. Ta tâche est d'en produire une version transformée selon la demande de l'utilisateur, en conservant EXACTEMENT :
- la géométrie générale visible de la pièce (murs, plafond, sol tels que photographiés) ;
- la perspective ;
- les ouvertures visibles (portes, fenêtres) : nombre, position, taille ;
- le cadrage de la photo, à l'identique ;
- la structure architecturale visible.

N'ajoute, ne supprime et ne déplace AUCUN mur, AUCUNE ouverture. Ne modifie pas la géométrie de la pièce, la perspective ni le cadrage. Ce n'est PAS une tâche d'architecture.`;

const ZONE_ACTION_VERB: Record<PhotoZoneAction, string> = {
  change: "Remplace ou modifie ce qui se trouve dans cette zone selon la demande ci-dessous.",
  add: "Ajoute dans cette zone l'élément décrit ci-dessous, sans rien retirer de ce qui existe en dehors de la zone.",
  remove: "Supprime ce qui se trouve dans cette zone selon la demande ci-dessous, en comblant l'espace de façon cohérente avec son environnement immédiat.",
  material: "Change UNIQUEMENT la matière, la couleur ou la finition de la surface qui occupe cette zone. Sa forme, sa position, ses limites et tout ce qui repose dessus restent exactement identiques : ne retire aucun meuble, aucun objet, aucune ombre portée.",
};

function formatPercent(value: number): string { return `${Math.round(value * 100)}%`; }

/** Rectangle normalisé décrit en pourcentages — une seule formulation pour la zone globale comme
 *  pour la zone propre d'une référence, afin que le fournisseur lise toujours le même format. */
function describeZoneRect(zone: PhotoZone): string {
  return `de (${formatPercent(zone.x)}, ${formatPercent(zone.y)}) à (${formatPercent(zone.x + zone.width)}, ${formatPercent(zone.y + zone.height)}) (coordonnées en pourcentage de la largeur/hauteur de l'image entière, origine en haut à gauche)`;
}

/** Paragraphe qui borne l'étendue de la transformation autorisée : librement sur toute l'image en
 *  l'absence de zone (comportement historique, inchangé), ou strictement bornée à la zone
 *  sélectionnée sinon (étape "édition ciblée par zone") — AUCUN masque pixel réel n'existe (audit :
 *  l'API du fournisseur, modalities:["image","text"], n'expose aucun paramètre de masque explicite),
 *  uniquement une description textuelle des coordonnées normalisées de la zone : une approximation
 *  documentée, jamais présentée comme une précision garantie (voir le rapport d'étape). */
function buildScopeParagraph(zone?: PhotoZone, zoneAction?: PhotoZoneAction): string {
  if (!zone) {
    return `Tu PEUX en revanche transformer librement :
- le mobilier ;
- la décoration ;
- les couleurs ;
- les matériaux visibles (sols, murs, surfaces) ;
- l'éclairage ;
- l'ambiance générale.`;
  }
  const position = describePhotoZonePosition(zone);
  const rect = `de (${formatPercent(zone.x)}, ${formatPercent(zone.y)}) à (${formatPercent(zone.x + zone.width)}, ${formatPercent(zone.y + zone.height)})`;
  const verb = ZONE_ACTION_VERB[zoneAction ?? "change"];
  return `Une ZONE PRÉCISE de la photo a été sélectionnée par l'utilisateur, ${position}, délimitée approximativement par le rectangle ${rect} (coordonnées en pourcentage de la largeur/hauteur de l'image entière, origine en haut à gauche). ${verb}

En dehors de cette zone, ne modifie RIEN autant que possible : conserve le mobilier, la décoration, les couleurs, les matériaux visibles et l'éclairage global déjà présents, sauf si la demande ci-dessous porte explicitement sur l'éclairage global de la pièce.`;
}

/** L'ENCOMBREMENT RÉEL du produit, en toutes lettres. C'est la seule donnée qui empêche un modèle
 *  d'image de poser un canapé de 2,20 m à la taille d'un fauteuil : sans elle, l'échelle n'est
 *  déduite que de la vignette, qui ne porte aucune unité. Renvoie une chaîne vide si le catalogue
 *  ne déclare rien — jamais une dimension inventée. */
function describeDimensions(product: PhotoProductReference): string {
  const dimensions = product.dimensions;
  if (!dimensions) return "";
  const unit = dimensions.unit;
  const parts = ([["largeur", dimensions.width], ["profondeur", dimensions.depth], ["hauteur", dimensions.height]] as const)
    .filter(([, value]) => typeof value === "number" && Number.isFinite(value) && value > 0)
    .map(([label, value]) => `${label} ${value} ${unit}`);
  return parts.length > 0 ? ` Encombrement réel : ${parts.join(" × ")} — respecte ce gabarit par rapport aux éléments déjà visibles dans la pièce.` : "";
}

/** Vues supplémentaires RÉELLES du produit, quand le catalogue en contient. Elles suivent
 *  immédiatement l'image principale du produit (voir photoImageSlots) : la numérotation écrite ici
 *  et l'ordre des blocs image envoyés dérivent de la même liste. */
function describeViews(product: PhotoProductReference, firstViewNumber: number): string {
  if (product.glb) return ` La référence principale est le RGB du modèle 3D RÉEL, à ses dimensions catalogue. Image ${firstViewNumber} : sa silhouette blanche sur fond noir, et non un second produit. Verrouille la forme, le nombre de places, les accoudoirs, le dossier, les pieds, les proportions, le matériau principal et la couleur de référence. Ne redessine pas ce produit. Seuls lumière, ombres, contact au sol, colorimétrie d'intégration et occlusions par les objets existants sont autorisés. Conserve la caméra du rendu fourni.`;
  const views = (product.views ?? []).slice(0, MAX_PRODUCT_VIEWS);
  if (views.length === 0) return "";
  const numbers = views.map((_, index) => `image ${firstViewNumber + index}`).join(", ");
  return ` Autre(s) vue(s) du MÊME produit : ${numbers} — utilise-les pour ses faces que la vue principale ne montre pas ; ce n'est pas un second produit.`;
}

/** LE MASQUE. La deuxième image est la photo de la pièce recouverte d'un aplat magenta sur la zone
 *  choisie (voir photo-mask.ts). C'est ce paragraphe qui transforme une zone décrite en une zone
 *  OPPOSABLE : ce qui est sous le magenta doit disparaître, et le fond doit être reconstruit. */
function buildMaskParagraph(erase: boolean): string {
  return `IMAGE 2 — MASQUE. La deuxième image est la MÊME photo de la pièce, recouverte d'un aplat MAGENTA opaque bordé de noir. Ce magenta n'existe pas dans la pièce réelle : il désigne, au pixel près, la région concernée. ${erase
    ? "Supprime intégralement l'objet qui occupe cette région dans la première image, puis reconstitue ce qui se trouvait derrière lui — sol, plinthe, mur, fenêtre, tapis — dans la continuité exacte de ce qui reste visible autour. Aucun fragment, aucune ombre, aucun contour de l'objet retiré ne doit subsister."
    : "C'est la région où intervenir."} Ne reproduis JAMAIS le magenta lui-même dans l'image finale : c'est un repère, pas une matière. En dehors de cette région, l'image finale doit rester identique à la première image.`;
}

/** NUMÉROTATION DES IMAGES, dérivée de photoImageSlots — la MÊME liste que celle réellement
 *  envoyée au fournisseur (voir photo-redesign-provider.ts). Les images de placeholder ne servent
 *  qu'à compter : seul l'ORDRE compte ici, et il ne peut donc pas diverger de l'appel. */
function imageNumbering(list: PhotoProductReference[], hasMask: boolean): Map<PhotoProductReference, { main: number; firstView: number }> {
  const slots = photoImageSlots({ photo: "room", mask: hasMask ? "mask" : null, products: list.map((product) => ({ ...product, image: "product" })) });
  const numbers = new Map<PhotoProductReference, { main: number; firstView: number }>();
  slots.forEach((slot, index) => {
    if (slot.role !== "product") return;
    // `slot.product` est l'objet enrichi ; on retrouve l'original par sa position dans la liste.
    const original = list[numbers.size];
    if (original) numbers.set(original, { main: index + 1, firstView: index + 2 });
  });
  return numbers;
}

/** Paragraphe du parcours "Produit → Pièce" : le produit réel fourni par l'utilisateur accompagne
 *  la photo de la pièce. Règle fondamentale : le produit est la RÉFÉRENCE VISUELLE PRIORITAIRE,
 *  jamais redessiné ni réinventé — seules perspective/échelle/orientation/ombres/lumière sont
 *  adaptées pour l'intégrer.
 *
 *  `erase` (parcours « remplacer un meuble ») : l'utilisateur a tracé une zone ET choisi Changer ou
 *  Supprimer. C'est un REMPLACEMENT, pas un ajout — le paragraphe ordonne alors explicitement de
 *  retirer d'abord l'objet en place et de reconstruire le fond. Sans ce passage, le modèle recevait
 *  « pose ce produit ici » suivi de « ne modifie rien d'autre » et posait le nouveau canapé À CÔTÉ
 *  de l'ancien : c'est le défaut mesuré du parcours prioritaire. */
function buildProductParagraph(product: PhotoProductReference | undefined, zone: PhotoZone | undefined, ownZone: PhotoZone | undefined, erase: boolean, numbering: number): string {
  // La zone PROPRE de la référence prime sur la zone globale : c'est ce qui rend chaque objet
  // plaçable indépendamment des autres (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES »).
  const effective = ownZone ?? zone;
  const placement = effective
    ? `${erase ? "Retire d'abord entièrement le meuble ou l'objet qui occupe cette zone, reconstitue le sol, la plinthe et le mur derrière lui, puis place le produit à sa place" : "Place ce produit"} précisément dans la zone suivante de la PREMIÈRE image (la pièce), ${describePhotoZonePosition(effective)}, délimitée approximativement par le rectangle ${describeZoneRect(effective)}.`
    : `Place ce produit à un emplacement cohérent et réaliste de la pièce montrée en première image.`;
  const identity = product ? `${describeDimensions(product)}${describeViews(product, numbering + 1)}` : "";
  return `Tu reçois une AUTRE image (image ${numbering}) : un produit réel (meuble, luminaire, tapis, décoration ou revêtement) fourni par l'utilisateur. Ce produit est la RÉFÉRENCE VISUELLE PRIORITAIRE : ne le redessine pas, ne le réinvente pas. Préserve au maximum sa forme, ses proportions, sa couleur, sa matière, ses détails et son logo/sa marque si visible.${identity}

N'en place qu'UN SEUL EXEMPLAIRE. Une zone large ne veut pas dire plusieurs objets : elle indique où poser CE produit, une seule fois, à son encombrement réel — le reste de la zone libérée redevient du sol.

${placement}

${product?.glb ? "Sur ce rendu GLB, conserve la perspective, les proportions, les matériaux et la couleur de référence. Adapte seulement ses ombres et la lumière reçue," : "Tu peux seulement adapter, sur ce produit : sa perspective, son échelle, son orientation, ses ombres et la lumière qu’il reçoit,"} afin de l'intégrer naturellement dans la pièce — il doit poser au sol de façon crédible, avec une ombre de contact cohérente avec la lumière de la photo. ${erase
    ? "En dehors de la zone traitée, ne modifie rien d'autre dans la pièce."
    : "En dehors de cette intégration, ne modifie rien d'autre dans la pièce."}`;
}

/** Variante MULTI-PRODUITS : chaque produit occupe sa propre image de référence, numérotée dans le
 *  MÊME ordre que les blocs image envoyés au fournisseur (voir photoImageSlots) — l'image 1 reste
 *  toujours la pièce, l'image 2 le masque quand il existe. Nom et catégorie ne sont écrits que
 *  lorsqu'ils viennent réellement d'un catalogue (voir photo-product-resolver.ts) — jamais un nom
 *  inventé pour une image simplement importée. */
function buildProductsParagraph(products: PhotoProductReference[], zone: PhotoZone | undefined, erase: boolean, numbering: Map<PhotoProductReference, { main: number; firstView: number }>): string {
  const lines = products.map((product) => {
    const numbers = numbering.get(product);
    const main = numbers?.main ?? 0;
    const label = product.name ? `${product.name}${product.category ? ` (${product.category})` : ""}` : "produit fourni par l'utilisateur";
    const identity = `${describeDimensions(product)}${describeViews(product, numbers?.firstView ?? main + 1)}`;
    const own = product.zone;
    if (own) return `- Image ${main} : ${label} — à placer précisément dans la zone ${describePhotoZonePosition(own)}, délimitée approximativement par le rectangle ${describeZoneRect(own)}.${identity}`;
    if (zone) return `- Image ${main} : ${label} — à placer dans la zone commune décrite ci-dessous.${identity}`;
    const placement = naturalPlacementFor(product.category, product.name);
    return `- Image ${main} : ${label}${placement ? ` — à placer ${placement}` : ""}.${identity}`;
  });
  const withoutOwnZone = products.filter((product) => !product.zone);
  const placementParagraph = zone && withoutOwnZone.length > 0
    ? `${erase ? "Retire d'abord entièrement le mobilier qui occupe la zone commune ci-dessous et reconstitue le fond, puis place " : "Place "}${withoutOwnZone.length === products.length ? "TOUS ces produits" : "les produits sans zone propre indiquée ci-dessus"} dans la zone commune suivante de la PREMIÈRE image (la pièce), ${describePhotoZonePosition(zone)}, délimitée approximativement par le rectangle ${describeZoneRect(zone)}, en les disposant de façon cohérente les uns par rapport aux autres.`
    : `Place chaque produit à l'emplacement indiqué ci-dessus, de façon cohérente entre eux et avec la circulation réelle de la pièce : aucun produit ne doit en traverser un autre, ni bloquer une porte ou un passage visible.`;
  return `Tu reçois ${products.length} produits RÉELS en plus de la photo de la pièce (image 1) :
${lines.join("\n")}

Chacun de ces produits est une RÉFÉRENCE VISUELLE PRIORITAIRE : ne les redessine pas, ne les réinvente pas, n'en remplace aucun par un équivalent. Préserve au maximum, pour chacun, sa forme, ses proportions, sa couleur, sa matière, ses détails, ses pieds et son logo/sa marque si visible. Tous doivent être présents et reconnaissables dans l'image finale, chacun en UN SEUL EXEMPLAIRE — jamais dupliqué pour remplir une zone large.

${placementParagraph}

Pour les références photographiques, adapte la perspective et l’échelle. Pour les rendus GLB, conserve strictement caméra, proportions, matériaux et couleur de référence ; adapte seulement les ombres, la lumière et les occlusions, afin de l'intégrer naturellement dans la pièce — chacun doit poser au sol de façon crédible. En dehors de cette intégration, ne modifie rien d'autre dans la pièce.`;
}

/** Construit l'instruction envoyée au fournisseur — fonction pure, aucun appel réseau.
 *
 *  `prompt` n'est facultatif QUE si au moins un produit est fourni. `zone`/`zoneAction` bornent la
 *  transformation, ou désignent la zone de DESTINATION des produits. `options.mask` indique qu'une
 *  image de masque accompagne réellement la photo (voir photo-mask.ts) : elle occupe alors l'image
 *  2 et décale la numérotation des produits, exactement comme photoImageSlots la décale côté appel.
 *
 *  `zoneAction` est désormais transmis AUSSI sur le chemin produit : c'est ce qui distingue
 *  « ajoute ce canapé ici » de « remplace le canapé qui est ici ». */
export function buildPhotoRedesignInstruction(prompt: string, zone?: PhotoZone, zoneAction?: PhotoZoneAction, products?: boolean | PhotoProductReference[], options?: { mask?: boolean; immutableProducts?: Array<{ product: PhotoProductReference; placement: { x: number; y: number; width: number; height: number } }>; sourceSize?: { width: number; height: number } }): string {
  const list = Array.isArray(products) ? products : [];
  const hasProduct = products === true || list.length > 0;
  const multiple = list.length > 1;
  const trimmedPrompt = prompt.trim();
  const hasMask = options?.mask === true;
  // Un remplacement : une zone tracée ET une action qui efface. « Ajouter » ne retire jamais rien.
  // « Ajouter » n'efface rien, « Modifier » non plus : repeindre une surface ne la supprime pas.
  // La liste fait autorité pour le masque comme pour l'instruction (voir PHOTO_ZONE_ERASING_ACTIONS).
  const erase = (Boolean(zone) || list.some(product => product.zone)) && PHOTO_ZONE_ERASING_ACTIONS.includes(zoneAction ?? "change");
  const numbering = imageNumbering(list, hasMask);
  const firstProductNumber = hasMask ? 3 : 2;
  if (options?.immutableProducts?.length) {
    const instructions = options.immutableProducts.map(({ product, placement }) => {
      const number = numbering.get(product)!.main;
      const target = product.zone ?? zone;
      return `Image ${number} : RGB du modèle réel ${product.name ?? "produit"}.${describeDimensions(product)} Image ${number + 1} : sa silhouette, pas un second objet. Ce produit figure DÉJÀ dans l'image 1 à son emplacement définitif : origine (${Math.round(placement.x / (options.sourceSize?.width ?? 1) * 100)} %, ${Math.round(placement.y / (options.sourceSize?.height ?? 1) * 100)} %), taille ${Math.round(placement.width / (options.sourceSize?.width ?? 1) * 100)} % × ${Math.round(placement.height / (options.sourceSize?.height ?? 1) * 100)} % du cadre. Conserve exactement sa position, sa forme et ses couleurs. ${target && erase ? `Retire les restes de l'ancien objet et de son ombre autour du produit déjà placé dans ${describeZoneRect(target)}, puis reconstruis le fond.` : "Conserve les objets existants."} Adapte les ombres de contact et le fond autour de ce produit. NE DESSINE PAS un second exemplaire et ne déplace pas le produit : le logiciel conservera son rendu exact après ta réponse.`;
    });
    const photographic = list.filter(p => !p.glb).map(p => buildProductParagraph(p, zone, p.zone, erase, numbering.get(p)!.main));
    return ["Finalise la photo de la pièce dans laquelle le logiciel a déjà placé les modèles 3D réels. L'image 1 montre leur position et leur perspective définitives : conserve exactement ces produits, le cadrage, les murs et les ouvertures. Ne produis ni collage, ni planche de références.", hasMask ? "L'image 2 marque en magenta les zones à reconstruire AUTOUR des produits ; les produits laissés visibles dans ce guide doivent rester intacts. Ne reproduis pas le magenta." : "", ...instructions, ...photographic, `Intention de l'utilisateur (les produits 3D sont déjà placés, ne les remplace pas) : ${trimmedPrompt}`, "Le résultat doit contenir uniquement les produits 3D déjà placés, avec le fond reconstitué et des ombres cohérentes. Aucun doublon, aucune trace des anciens objets remplacés. Ne change rien en dehors des zones indiquées."].filter(Boolean).join("\n\n");
  }

  const scopeParagraph = multiple
    ? buildProductsParagraph(list, zone, erase, numbering)
    : hasProduct
      ? buildProductParagraph(list[0], zone, list[0]?.zone, erase, numbering.get(list[0]) ? numbering.get(list[0])!.main : firstProductNumber)
      : buildScopeParagraph(zone, zoneAction);
  const requestLine = trimmedPrompt.length > 0
    ? `Demande de l'utilisateur : ${trimmedPrompt}`
    : (hasProduct ? `Aucune consigne supplémentaire de l'utilisateur : intègre ${multiple ? "tous les produits fournis tels quels" : "le produit fourni tel quel"}, du mieux possible, à l'emplacement indiqué ci-dessus.` : "");
  const replacementReminder = erase && hasProduct
    ? " L'objet qui occupait la zone ne doit plus être visible nulle part dans l'image finale, ni en entier, ni partiellement, ni par son ombre. Le produit fourni n'apparaît qu'une seule fois."
    : "";
  const reminder = multiple
    ? `Rappel final : ne modifie jamais la géométrie, la perspective d'ensemble, le cadrage ou les ouvertures visibles sur la photo de la pièce (image 1) ; chacun des produits fournis doit apparaître et rester reconnaissable tel quel — forme, proportions, couleur, matière, détails, logo/marque — seules sa perspective, son échelle, son orientation, ses ombres et sa lumière sont adaptées pour l'intégrer.${replacementReminder}`
    : hasProduct
    ? `Rappel final : ne modifie jamais la géométrie, la perspective d'ensemble, le cadrage ou les ouvertures visibles sur la photo de la pièce (image 1) ; le produit fourni doit rester reconnaissable tel quel — forme, proportions, couleur, matière, détails, logo/marque — seules sa perspective, son échelle, son orientation, ses ombres et sa lumière sont adaptées pour l'intégrer.${replacementReminder}`
    : zone
      ? "Rappel final : ne modifie jamais la géométrie, la perspective, le cadrage ou les ouvertures visibles sur la photo d'origine ; limite tes changements à la zone sélectionnée décrite ci-dessus et laisse le reste de l'image inchangé autant que possible."
      : "Rappel final : ne modifie jamais la géométrie, la perspective, le cadrage ou les ouvertures visibles sur la photo d'origine ; transforme uniquement le mobilier, la décoration, les couleurs, les matériaux visibles, l'éclairage et l'ambiance.";
  return [FIDELITY_PREAMBLE_HEAD, ...(hasMask ? [buildMaskParagraph(erase)] : []), scopeParagraph, requestLine, reminder].filter((part) => part.length > 0).join("\n\n");
}
