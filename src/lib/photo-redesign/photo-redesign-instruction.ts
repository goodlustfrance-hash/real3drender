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
import { describePhotoZonePosition } from "./photo-zone.ts";
import type { PhotoProductReference } from "./types.ts";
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

/** Paragraphe du parcours "Produit → Pièce" : une SECONDE image (le produit réel fourni par
 *  l'utilisateur) accompagne la photo de la pièce — voir photo-redesign-provider.ts, deux blocs
 *  image_url dans le même message. Règle fondamentale de l'étape : le produit est la RÉFÉRENCE
 *  VISUELLE PRIORITAIRE, jamais redessiné ni réinventé — seules perspective/échelle/orientation/
 *  ombres/lumière sont adaptées pour l'intégrer. `zone` (facultative) précise où le placer ; sans
 *  zone, un emplacement cohérent est laissé au choix du fournisseur. */
function buildProductParagraph(zone?: PhotoZone, ownZone?: PhotoZone): string {
  // La zone PROPRE de la référence prime sur la zone globale : c'est ce qui rend chaque objet
  // plaçable indépendamment des autres (ticket « PHOTO STUDIO MULTI-RÉFÉRENCES »).
  const effective = ownZone ?? zone;
  const placement = effective
    ? `Place ce produit précisément dans la zone suivante de la PREMIÈRE image (la pièce), ${describePhotoZonePosition(effective)}, délimitée approximativement par le rectangle ${describeZoneRect(effective)}.`
    : `Place ce produit à un emplacement cohérent et réaliste de la pièce montrée en première image.`;
  return `Tu reçois une SECONDE image : un produit réel (meuble, luminaire, tapis, décoration ou revêtement) fourni par l'utilisateur. Ce produit est la RÉFÉRENCE VISUELLE PRIORITAIRE : ne le redessine pas, ne le réinvente pas. Préserve au maximum sa forme, ses proportions, sa couleur, sa matière, ses détails et son logo/sa marque si visible.

${placement}

Tu peux seulement adapter, sur ce produit : sa perspective, son échelle, son orientation, ses ombres et la lumière qu'il reçoit, afin de l'intégrer naturellement dans la pièce. En dehors de cette intégration, ne modifie rien d'autre dans la pièce.`;
}

/** Variante MULTI-PRODUITS (étape "CONSOLIDATION PRODUIT", points 11-14) : chaque produit occupe sa
 *  propre image de référence, numérotée dans le MÊME ordre que les blocs `image_url` envoyés au
 *  fournisseur (voir photo-redesign-provider.ts et photoProductList) — l'image 1 reste toujours la
 *  pièce. Nom et catégorie ne sont écrits que lorsqu'ils viennent réellement d'un catalogue (voir
 *  PhotoProductReference, renseignée côté serveur par photo-product-resolver.ts) — jamais un nom
 *  inventé pour une image simplement importée. Sans zone tracée, l'emplacement naturel de chaque
 *  produit est déduit de sa catégorie RÉELLE (naturalPlacementFor) ; avec une zone, la zone prime
 *  pour tous, exactement comme au singulier. */
function buildProductsParagraph(products: PhotoProductReference[], zone?: PhotoZone): string {
  // Chaque référence décide de son propre emplacement, dans cet ordre de priorité : sa zone PROPRE
  // (tracée pour cet objet), puis la zone globale, puis l'emplacement naturel déduit de sa
  // catégorie réelle. Un objet sans zone reste donc en placement automatique même si ses voisins
  // en ont une — c'est exactement ce que « zone optionnelle indépendante » veut dire.
  const lines = products.map((product, index) => {
    const label = product.name ? `${product.name}${product.category ? ` (${product.category})` : ""}` : "produit fourni par l'utilisateur";
    const own = product.zone;
    if (own) return `- Image ${index + 2} : ${label} — à placer précisément dans la zone ${describePhotoZonePosition(own)}, délimitée approximativement par le rectangle ${describeZoneRect(own)}.`;
    if (zone) return `- Image ${index + 2} : ${label} — à placer dans la zone commune décrite ci-dessous.`;
    const placement = naturalPlacementFor(product.category, product.name);
    return `- Image ${index + 2} : ${label}${placement ? ` — à placer ${placement}` : ""}.`;
  });
  const withoutOwnZone = products.filter((product) => !product.zone);
  const placementParagraph = zone && withoutOwnZone.length > 0
    ? `Place ${withoutOwnZone.length === products.length ? "TOUS ces produits" : "les produits sans zone propre indiquée ci-dessus"} dans la zone commune suivante de la PREMIÈRE image (la pièce), ${describePhotoZonePosition(zone)}, délimitée approximativement par le rectangle ${describeZoneRect(zone)}, en les disposant de façon cohérente les uns par rapport aux autres.`
    : `Place chaque produit à l'emplacement indiqué ci-dessus, de façon cohérente entre eux et avec la circulation réelle de la pièce : aucun produit ne doit en traverser un autre, ni bloquer une porte ou un passage visible.`;
  return `Tu reçois ${products.length} images de produits RÉELS en plus de la photo de la pièce (première image) :
${lines.join("\n")}

Chacun de ces produits est une RÉFÉRENCE VISUELLE PRIORITAIRE : ne les redessine pas, ne les réinvente pas, n'en remplace aucun par un équivalent. Préserve au maximum, pour chacun, sa forme, ses proportions, sa couleur, sa matière, ses détails, ses pieds et son logo/sa marque si visible. Tous doivent être présents et reconnaissables dans l'image finale.

${placementParagraph}

Tu peux seulement adapter, sur chaque produit : sa perspective, son échelle, son orientation, ses ombres et la lumière qu'il reçoit, afin de l'intégrer naturellement dans la pièce. En dehors de cette intégration, ne modifie rien d'autre dans la pièce.`;
}

/** Construit l'instruction envoyée au fournisseur pour un PhotoRedesignInput donné — fonction pure,
 *  aucun appel réseau. `prompt` (voir PhotoRedesignInput, types.ts) n'est facultatif QUE si au moins
 *  un produit est fourni (étape "Produit → Pièce" : "consigne facultative") ; sinon c'est la demande
 *  de transformation elle-même, jamais une simple nuance. `zone`/`zoneAction` (facultatifs, étape
 *  "édition ciblée par zone") bornent la transformation à une zone précise de la photo, ou précisent
 *  la zone de DESTINATION des produits — voir buildScopeParagraph/buildProductParagraph pour la
 *  limite explicite (approximation textuelle, jamais un masque réel). `products` accepte encore un
 *  simple booléen (parcours historique à un seul produit, sans métadonnées catalogue) : le
 *  paragraphe au singulier reste alors mot pour mot celui de l'étape "Produit → Pièce". */
export function buildPhotoRedesignInstruction(prompt: string, zone?: PhotoZone, zoneAction?: PhotoZoneAction, products?: boolean | PhotoProductReference[]): string {
  const list = Array.isArray(products) ? products : [];
  const hasProduct = products === true || list.length > 0;
  const multiple = list.length > 1;
  const trimmedPrompt = prompt.trim();
  const scopeParagraph = multiple ? buildProductsParagraph(list, zone) : hasProduct ? buildProductParagraph(zone, list[0]?.zone) : buildScopeParagraph(zone, zoneAction);
  const requestLine = trimmedPrompt.length > 0
    ? `Demande de l'utilisateur : ${trimmedPrompt}`
    : (hasProduct ? `Aucune consigne supplémentaire de l'utilisateur : intègre ${multiple ? "tous les produits fournis tels quels" : "le produit fourni tel quel"}, du mieux possible, à l'emplacement indiqué ci-dessus.` : "");
  const reminder = multiple
    ? "Rappel final : ne modifie jamais la géométrie, la perspective d'ensemble, le cadrage ou les ouvertures visibles sur la photo de la pièce (première image) ; chacun des produits fournis doit apparaître et rester reconnaissable tel quel — forme, proportions, couleur, matière, détails, logo/marque — seules sa perspective, son échelle, son orientation, ses ombres et sa lumière sont adaptées pour l'intégrer."
    : hasProduct
    ? "Rappel final : ne modifie jamais la géométrie, la perspective d'ensemble, le cadrage ou les ouvertures visibles sur la photo de la pièce (première image) ; le produit fourni (seconde image) doit rester reconnaissable tel quel — forme, proportions, couleur, matière, détails, logo/marque — seules sa perspective, son échelle, son orientation, ses ombres et sa lumière sont adaptées pour l'intégrer."
    : zone
      ? "Rappel final : ne modifie jamais la géométrie, la perspective, le cadrage ou les ouvertures visibles sur la photo d'origine ; limite tes changements à la zone sélectionnée décrite ci-dessus et laisse le reste de l'image inchangé autant que possible."
      : "Rappel final : ne modifie jamais la géométrie, la perspective, le cadrage ou les ouvertures visibles sur la photo d'origine ; transforme uniquement le mobilier, la décoration, les couleurs, les matériaux visibles, l'éclairage et l'ambiance.";
  return [FIDELITY_PREAMBLE_HEAD, scopeParagraph, requestLine, reminder].filter((part) => part.length > 0).join("\n\n");
}
