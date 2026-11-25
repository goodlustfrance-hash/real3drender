/** Shared, versioned design brief: validated before billing, sent to the provider and saved
 * with the result. These are image transformations, never editable building geometry. */
export type PhotoDesignWorkflow = "interior" | "staging" | "exterior" | "landscape" | "enhance";
export interface DesignOption { id: string; fr: string; en: string }
export const DESIGN_WORKFLOWS = [
  { id: "interior", fr: "Réinventer l’intérieur", en: "Redesign an interior", hint: "Matières, mobilier et ambiance", hintEn: "Materials, furniture and atmosphere", image: "/media/home/real-photo-studio-result.webp" },
  { id: "staging", fr: "Meubler une pièce vide", en: "Stage an empty room", hint: "Valoriser un bien, garder ses finitions", hintEn: "Show its potential, retain its finishes", image: "/media/tools/photo-piece-vide.webp" },
  { id: "exterior", fr: "Rénover une façade", en: "Refresh an exterior", hint: "Finitions et couleurs, volumes conservés", hintEn: "New finishes, same building shape", image: "/media/tools/rendu-exterieur-premium.webp" },
  { id: "landscape", fr: "Imaginer un jardin", en: "Design a garden", hint: "Plantations, allées et espace détente", hintEn: "Planting, paths and outdoor living", image: "/media/tools/paysagisme-premium.webp" },
  { id: "enhance", fr: "Sublimer une photo", en: "Enhance a photo", hint: "Lumière et clarté, décor conservé", hintEn: "Light and clarity, same setting", image: "/media/tools/rendu-interieur.webp" },
] as const;
export const DESIGN_SPACES: DesignOption[] = [
  { id: "as-is", fr: "Conserver l’usage visible", en: "Keep the visible room use" },
  { id: "living", fr: "Salon", en: "Living room" }, { id: "bedroom", fr: "Chambre", en: "Bedroom" },
  { id: "kitchen", fr: "Cuisine", en: "Kitchen" }, { id: "bathroom", fr: "Salle de bain", en: "Bathroom" },
  { id: "office", fr: "Bureau", en: "Office" }, { id: "dining", fr: "Salle à manger", en: "Dining room" },
];
export const DESIGN_STYLES: DesignOption[] = [
  { id: "existing", fr: "Respecter le style actuel", en: "Keep the current style" },
  { id: "contemporary", fr: "Contemporain", en: "Contemporary" }, { id: "japandi", fr: "Japandi", en: "Japandi" },
  { id: "mediterranean", fr: "Méditerranéen", en: "Mediterranean" }, { id: "minimal", fr: "Minimaliste", en: "Minimalist" },
  { id: "classic", fr: "Classique élégant", en: "Elegant classic" }, { id: "natural", fr: "Naturel chaleureux", en: "Warm natural" },
];
export const DESIGN_PALETTES: DesignOption[] = [
  { id: "existing", fr: "Couleurs actuelles", en: "Current colours" },
  { id: "sand", fr: "Sable & bois", en: "Sand & wood" }, { id: "sage", fr: "Sauge & pierre", en: "Sage & stone" },
  { id: "contrast", fr: "Ivoire & charbon", en: "Ivory & charcoal" }, { id: "earth", fr: "Terre & terracotta", en: "Earth & terracotta" },
];
export const DESIGN_LIGHTS: DesignOption[] = [
  { id: "existing", fr: "Lumière actuelle", en: "Current lighting" }, { id: "day", fr: "Jour lumineux", en: "Bright daylight" },
  { id: "golden", fr: "Fin d’après-midi", en: "Golden hour" }, { id: "evening", fr: "Soirée chaleureuse", en: "Warm evening" },
];
export const DESIGN_ELEMENTS: Record<PhotoDesignWorkflow, DesignOption[]> = {
  interior: [{ id: "furniture", fr: "Mobilier", en: "Furniture" }, { id: "surfaces", fr: "Revêtements", en: "Finishes" }, { id: "decor", fr: "Décoration", en: "Decor" }],
  staging: [{ id: "furniture", fr: "Mobilier essentiel", en: "Essential furniture" }, { id: "textiles", fr: "Tapis & textiles", en: "Rugs & textiles" }, { id: "decor", fr: "Décoration légère", en: "Light decoration" }],
  exterior: [{ id: "cladding", fr: "Enduit & bardage", en: "Render & cladding" }, { id: "joinery-finish", fr: "Couleur des menuiseries", en: "Window & door finishes" }, { id: "exterior-lights", fr: "Appliques extérieures", en: "Exterior lighting" }],
  landscape: [{ id: "planting", fr: "Massifs & plantations", en: "Beds & planting" }, { id: "paths", fr: "Allées", en: "Paths" }, { id: "outdoor-furniture", fr: "Salon de jardin", en: "Outdoor furniture" }, { id: "garden-lights", fr: "Éclairage du jardin", en: "Garden lighting" }],
  enhance: [{ id: "exposure", fr: "Exposition équilibrée", en: "Balanced exposure" }, { id: "clarity", fr: "Clarté & détails", en: "Clarity & detail" }, { id: "colour", fr: "Balance des blancs", en: "White balance" }],
};
export interface PhotoDesignBrief {
  version: 1; workflow: PhotoDesignWorkflow; space: string; style: string;
  palette: string; lighting: string; elements: string[];
}
export function newPhotoDesignBrief(workflow: PhotoDesignWorkflow): PhotoDesignBrief {
  return { version: 1, workflow, space: "as-is", style: workflow === "enhance" ? "existing" : "contemporary", palette: "existing", lighting: "existing", elements: DESIGN_ELEMENTS[workflow].map(item => item.id) };
}
const inOptions = (options: readonly DesignOption[], value: unknown) => options.some(item => item.id === value);
export function isPhotoDesignBrief(value: unknown): value is PhotoDesignBrief {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const v = value as Record<string, unknown>;
  if (v.version !== 1 || !inOptions(DESIGN_WORKFLOWS, v.workflow)) return false;
  if (!inOptions(DESIGN_SPACES, v.space) || !inOptions(DESIGN_STYLES, v.style) || !inOptions(DESIGN_PALETTES, v.palette) || !inOptions(DESIGN_LIGHTS, v.lighting)) return false;
  const workflow = v.workflow as PhotoDesignWorkflow;
  if (workflow === "enhance" && (v.style !== "existing" || v.palette !== "existing")) return false;
  if (!["interior", "staging"].includes(workflow) && v.space !== "as-is") return false;
  return Array.isArray(v.elements) && v.elements.length > 0 && v.elements.length <= DESIGN_ELEMENTS[workflow].length
    && new Set(v.elements).size === v.elements.length && v.elements.every(id => inOptions(DESIGN_ELEMENTS[workflow], id));
}
export function copyPhotoDesignBrief(brief: PhotoDesignBrief): PhotoDesignBrief {
  return { version: 1, workflow: brief.workflow, space: brief.space, style: brief.style, palette: brief.palette, lighting: brief.lighting, elements: [...brief.elements] };
}
const RULES: Record<PhotoDesignWorkflow, string> = {
  interior: "Transforme uniquement les catégories choisies pour cet intérieur. Conserve les murs, portes, fenêtres et équipements fixes. Un usage demandé concerne le mobilier, jamais le déplacement des réseaux ou des cloisons.",
  staging: "HOME STAGING : meuble les espaces libres de cette pièce pour une présentation immobilière. Conserve STRICTEMENT les revêtements actuels du sol, des murs, du plafond et les équipements fixes. Ne masque pas les fenêtres ni les accès. La palette s'applique uniquement au mobilier ajouté. Ne supprime aucun meuble existant.",
  exterior: "RÉNOVATION DE FAÇADE : la source est une photographie extérieure. Change uniquement les finitions des catégories choisies. Conserve les volumes, le nombre de niveaux, les hauteurs, la forme de la toiture et toutes les portes, fenêtres et garages à leur emplacement et leurs dimensions. Ne transforme pas le jardin ni la piscine.",
  landscape: "PAYSAGE : la source est un jardin ou un espace extérieur. Aménage uniquement les catégories choisies sur les zones extérieures visibles. Conserve intégralement les bâtiments, ouvertures, toiture, piscine, clôtures, limites du terrain, arbres existants et relief. Les allées peuvent changer de finition mais conservent leur tracé. Garde libres les accès et les portes. Ne prétends pas connaître les dimensions, le climat ou les espèces adaptées si le dossier ne les indique pas.",
  enhance: "RETOUCHE PHOTOGRAPHIQUE : corrige uniquement lumière, exposition, balance des blancs et clarté selon les catégories choisies. Conserve tous les objets, leur identité, les matériaux, les couleurs réelles et toute l'architecture. N'ajoute ni meuble, ni plante, ni détail inventé. Pas de changement de décoration. Aucun agrandissement de résolution n'est garanti.",
};
export function photoDesignInstruction(brief: PhotoDesignBrief): string {
  const label = (options: DesignOption[], id: string) => options.find(o => o.id === id)!.fr;
  return ["BRIEF DE CONCEPTION — les limites de ce mode priment sur la demande libre.", RULES[brief.workflow],
    `Usage : ${label(DESIGN_SPACES, brief.space)}. Style : ${label(DESIGN_STYLES, brief.style)}. Palette : ${label(DESIGN_PALETTES, brief.palette)}. Lumière : ${label(DESIGN_LIGHTS, brief.lighting)}.`,
    `Seules catégories à transformer : ${DESIGN_ELEMENTS[brief.workflow].filter(e => brief.elements.includes(e.id)).map(e => e.fr).join(", ")}. Tout le reste doit rester en place.`,
    "Produis une seule photographie cohérente, sans texte ni montage avant/après. Perspective, cadrage et ouvertures restent ceux de la source."
  ].join("\n");
}
