import type { DesignSuggestionInput } from "./types";

// Instruction système d'Imagine (même principe que buildRenderInstruction, render-instruction.ts,
// et FIDELITY_PREAMBLE) : demande EXPLICITEMENT de ne JAMAIS toucher l'architecture, répétée en
// tête ET en fin d'instruction (redondance volontaire — la règle la plus importante de ce prompt).
// N'énumère QUE des identifiants réellement disponibles pour CET appel (voir
// DesignSuggestionCatalog) : le modèle ne peut matériellement pas connaître un identifiant qui n'y
// figure pas — toute référence hors de cette liste est de toute façon rejetée après coup (voir
// design-variant.ts, validateDesignVariantAgainstCatalog), mais la lui interdire dès le prompt
// réduit déjà fortement le taux de refus.
const FIDELITY_PREAMBLE = `Tu proposes une AMBIANCE pour une pièce d'un projet d'architecture d'intérieur réel. Tu dois IMPÉRATIVEMENT conserver à l'identique :
- les murs, portes, fenêtres et toute dimension de la pièce ;
- la caméra et la disposition architecturale.

Tu ne dois JAMAIS proposer de déplacer un mur, une porte, une fenêtre, ni de modifier une dimension. Ce n'est PAS une tâche d'architecture : uniquement des suggestions de matériaux, de mobilier, de lumière et d'ambiance, à partir des options RÉELLEMENT disponibles listées ci-dessous.

N'utilise QUE les identifiants listés ci-dessous. N'invente JAMAIS un identifiant de matériau, de meuble, de variante ou de préréglage qui n'y figure pas.`;

function listOrNone(label: string, items: string[]): string { return items.length > 0 ? `${label} : ${items.join(", ")}.` : `${label} : aucun disponible pour le moment.`; }

/** Construit l'instruction envoyée au fournisseur pour une DesignSuggestionInput donnée —
 *  fonction pure, aucun appel réseau. Le prompt utilisateur (`input.prompt`) n'est JAMAIS envoyé
 *  ailleurs qu'ici (jamais journalisé, voir design-handler.ts) : c'est le seul endroit du code où
 *  il apparaît en clair, par nécessité (c'est la donnée que le fournisseur doit interpréter). */
export function buildDesignSuggestionInstruction(input: DesignSuggestionInput): string {
  const { room, catalog } = input;
  const sections = [
    FIDELITY_PREAMBLE,
    `Pièce ciblée : ${room.roomName} (type : ${room.roomType}, identifiant : ${room.roomId})${room.estimatedArea ? `, surface estimée ${room.estimatedArea.toFixed(1)} m²` : ""}.`,
    listOrNone("Murs éligibles à un matériau (identifiants)", catalog.wallIds),
    listOrNone("Matériaux de mur disponibles (identifiant — nom)", catalog.wallMaterials.map((material) => `${material.id} — ${material.name} (${material.category})`)),
    listOrNone("Matériaux de sol disponibles (identifiant — nom)", catalog.roomMaterials.map((material) => `${material.id} — ${material.name} (${material.category})`)),
    listOrNone("Mobilier disponible pour suggestion (identifiant — nom, variantes)", catalog.furnitureAssets.map((asset) => `${asset.id} — ${asset.name}${asset.variants.length > 0 ? ` [variantes : ${asset.variants.map((variant) => `${variant.id} (${variant.name})`).join(", ")}]` : ""}`)),
    listOrNone("Mobilier déjà présent, dont la variante (couleur/matière) peut être changée (identifiant — variantes disponibles)", catalog.existingFurniture.filter((item) => item.variants.length > 0).map((item) => `${item.entityId} — variantes : ${item.variants.map((variant) => `${variant.id} (${variant.name})`).join(", ")}`)),
    listOrNone("Préréglages de lumière disponibles (identifiant — nom)", catalog.lightingPresets.map((preset) => `${preset.id} — ${preset.name}`)),
    listOrNone("Préréglages d'environnement disponibles (identifiant — nom)", catalog.environmentPresets.map((preset) => `${preset.id} — ${preset.name}`)),
    `Ambiance décrite par l'utilisateur : ${input.prompt.trim()}`,
    `Propose exactement ${input.count} variantes DISTINCTES les unes des autres, chacune avec un nom court et un résumé clair (1 à 2 phrases, en français) expliquant le parti pris de cette proposition. Une variante peut légitimement ne rien proposer pour un aspect donné (liste vide / null) plutôt que de forcer un choix arbitraire.`,
    "Rappel final : ne propose jamais de changement d'architecture (murs, portes, fenêtres, dimensions, caméra). N'utilise que les identifiants listés ci-dessus, jamais un identifiant inventé.",
  ];
  return sections.join("\n\n");
}
