// DÉCORER — lecture de l'intention (ticket « SIMPLIFIER REAL3DRENDER », points 2 et 3).
//
// Le ticket demande UN seul grand outil, piloté par une phrase : « Décore ce salon en contemporain »,
// « Remplace ce canapé par le canapé Mira », « Change le sol en parquet clair », « Crée un jardin
// méditerranéen »… et « Le système doit comprendre quelle fonction interne appeler ».
//
// Ce que ce module fait : traduire une phrase en un AIGUILLAGE vers une fonction qui existe déjà
// dans le produit. Il ne génère rien, n'appelle aucune IA, ne devine aucun paramètre — c'est un
// routeur pur, donc testable et prévisible.
//
// Ce qu'il ne fait PAS, volontairement : deviner en silence. Le résultat porte toujours
// `explanation` et `matched` (les mots réellement reconnus), affichés à l'utilisateur AVANT toute
// action, et la sous-section reste changeable d'un clic. Une phrase mal comprise coûte alors un
// clic, jamais une génération payante partie dans la mauvaise direction.
import { AMBIANCE_PRESETS } from "../3d/ambiance-presets.ts";
import { materialCatalog } from "../3d/material-catalog.ts";
import { STAGING_PRESETS } from "../render/staging-catalog.ts";

/** Les sous-sections de DÉCORER (point 3). Ce sont des onglets d'un même outil, plus jamais cinq
 *  outils de la barre principale. */
export type DecorSection = "all" | "furniture" | "materials" | "exterior" | "light" | "style";

export const DECOR_SECTION_LABELS: Record<DecorSection, string> = {
  all: "Tout",
  furniture: "Mobilier",
  materials: "Couleurs & matières",
  exterior: "Extérieur",
  light: "Lumière",
  style: "Style",
};

export type DecorIntentKind = "furniture" | "material" | "light" | "exterior" | "staging" | "style" | "render";

export interface DecorIntent {
  kind: DecorIntentKind;
  furnitureAction?: "add" | "replace" | "delete";
  productQuery?: string;
  materialId?: string;
  ambianceId?: string;
  /** Onglet à ouvrir pour exécuter cette intention. */
  section: DecorSection;
  /** Mise en situation reconnue dans la phrase (staging-catalog.ts), le cas échéant. */
  stagingId?: string;
  /** Ce que le système a compris, en une phrase affichable. */
  explanation: string;
  /** Les mots RÉELLEMENT reconnus. Affichés : l'utilisateur voit sur quoi repose la décision. */
  matched: string[];
}

function normalise(text: string): string {
  return text.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "");
}

/** Un mot-clé se reconnaît sur ses BORNES, pas par simple inclusion. Sans cela « décore » (un
 *  verbe de style) contenait « décor » (un mot d'environnement) et basculait « Décore ce salon en
 *  contemporain » vers une génération de paysage — défaut réellement mesuré sur la phrase du
 *  ticket. Le pluriel courant reste accepté : « plantes » vaut « plante ». */
function containsWord(haystack: string, needle: string): boolean {
  const escaped = normalise(needle).replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(?<![a-z0-9])${escaped}(?:s|es|x)?(?![a-z0-9])`).test(haystack);
}

function hits(haystack: string, needles: string[]): string[] {
  return needles.filter((needle) => containsWord(haystack, needle));
}

// Les mots-clés de mise en situation ne sont PAS écrits ici : ils sont dérivés du catalogue de
// décors réel (point 18, « conserver le staging-catalog déjà implémenté »). Ajouter un décor au
// catalogue le rend donc reconnaissable ici sans toucher à ce fichier.
//
// Un mot n'est retenu que s'il DÉSIGNE UN SEUL décor. « Jardin » ouvre trois presets et
// « contemporain » deux : les laisser déclencher ferait gagner le premier de la liste, c'est-à-dire
// n'importe lequel — « Crée un jardin méditerranéen » ouvrait ainsi le jardin contemporain. Les
// mots ambigus sont donc écartés, et seul le NOM COMPLET les départage.
const NAME_WORDS = STAGING_PRESETS.map((preset) => normalise(preset.name).split(/[\s/]+/).filter((word) => word.length >= 5));
const WORD_OWNERS = new Map<string, number>();
for (const words of NAME_WORDS) for (const word of new Set(words)) WORD_OWNERS.set(word, (WORD_OWNERS.get(word) ?? 0) + 1);

const STAGING_KEYWORDS = STAGING_PRESETS.map((preset, index) => ({
  id: preset.id,
  name: preset.name,
  fullName: normalise(preset.name),
  words: NAME_WORDS[index].filter((word) => WORD_OWNERS.get(word) === 1),
}));

const FURNITURE_WORDS = ["canape", "canapé", "fauteuil", "table", "chaise", "lit", "meuble", "mobilier", "commode", "buffet", "etagere", "étagère", "bureau", "tapis", "luminaire", "lampe", "suspension", "plante", "decoration", "décoration", "accessoire", "rideau", "armoire"];
const MATERIAL_WORDS = ["sol", "mur", "murs", "plafond", "parquet", "carrelage", "beton", "béton", "peinture", "couleur", "matiere", "matière", "materiau", "matériau", "texture", "revetement", "revêtement", "carreau", "faience", "faïence", "moquette", "lambris"];
const LIGHT_WORDS = ["lumiere", "lumière", "eclairage", "éclairage", "ambiance", "soiree", "soirée", "nuit", "golden hour", "chaleureux", "chaleureuse", "tamise", "tamisé", "plein jour", "coucher de soleil", "saison"];
const EXTERIOR_WORDS = ["jardin", "piscine", "terrasse", "arbre", "arbuste", "vegetation", "végétation", "pelouse", "gazon", "haie", "terrain", "exterieur", "extérieur", "palmier", "paysage", "cloture", "clôture", "allee", "allée"];
const STYLE_WORDS = ["style", "japandi", "scandinave", "minimaliste", "contemporain", "industriel", "boheme", "bohème", "luxe", "rustique", "decore", "décore", "redessine", "redesign", "ambiance generale", "inspiration"];
const REPLACE_WORDS = ["remplace", "remplacer", "change ce", "change le canape", "echange", "échange", "substitue"];

/** Verbes qui désignent une CRÉATION d'environnement plutôt qu'une modification de la scène. Sans
 *  eux, « méditerranéen » seul reste un style d'intérieur, pas une mise en situation extérieure. */
const STAGING_VERBS = ["jardin", "decor", "décor", "mise en situation", "environnement", "paysage", "autour", "contexte", "exterieur", "extérieur"];

/** Lit une demande en langage naturel et renvoie la fonction interne à ouvrir. Fonction PURE.
 *  Une phrase vide, ou qu'aucune règle ne reconnaît, tombe sur "render" : la demande est alors
 *  transmise telle quelle au moteur de rendu, ce qui est le comportement le moins destructif —
 *  aucune modification de la scène n'est déclenchée sur une phrase mal comprise. */
export function readDecorIntent(text: string): DecorIntent {
  const value = normalise(text.trim());
  if (value.length === 0) {
    return { kind: "render", section: "all", explanation: "Aucune demande écrite : le rendu partira de la scène telle qu'elle est composée.", matched: [] };
  }

  // 1. MISE EN SITUATION. Un décor du catalogue nommé dans la phrase gagne sur tout le reste : c'est
  //    l'intention la plus explicite qu'un utilisateur puisse formuler (« Crée un jardin
  //    méditerranéen »). Le décor n'est reconnu que si la phrase parle bien d'environnement — sinon
  //    « contemporain » seul basculerait un simple choix de style en génération de paysage.
  const stagingContext = hits(value, STAGING_VERBS);
  const staged = (preset: (typeof STAGING_KEYWORDS)[number], matched: string[]): DecorIntent => ({
    kind: "staging", section: "all", stagingId: preset.id,
    explanation: `Mise en situation « ${preset.name} » : le décor est composé autour du bâtiment, l'architecture reste verrouillée.`,
    matched: [...new Set([...matched, ...stagingContext])],
  });
  // 1a. Le NOM COMPLET d'un décor est l'intention la moins ambiguë qui soit : elle se suffit.
  const named = STAGING_KEYWORDS.find((preset) => value.includes(preset.fullName));
  if (named) return staged(named, [named.fullName]);
  // 1b. Un mot propre à UN SEUL décor, à condition que la phrase parle bien d'environnement.
  if (stagingContext.length > 0) {
    for (const preset of STAGING_KEYWORDS) {
      const matched = preset.words.filter((word) => containsWord(value, word));
      if (matched.length > 0) return staged(preset, matched);
    }
  }

  // 2. MATÉRIAUX avant mobilier : « change le sol », « passe les murs en beige » nomment une SURFACE,
  //    et ces phrases contiennent souvent aussi un mot de mobilier (« mur derrière le canapé »).
  const material = hits(value, MATERIAL_WORDS);
  const replace = hits(value, REPLACE_WORDS);
  const furniture = hits(value, FURNITURE_WORDS);
  if (material.length > 0 && (replace.length === 0 || furniture.length === 0)) {
    const words = value.replace(/\bbeige\b/g, "sable").split(/[^a-z0-9]+/).filter(w => w.length > 2);
    // À score égal, le nom le plus précis l'emporte : celui qui porte le moins de mots non demandés
    // (« Sable » plutôt que « Sable (extérieur) » pour des murs beige).
    const ranked = materialCatalog.map(m => { const nameWords = normalise(m.name).split(/[^a-z0-9]+/).filter(w => w.length > 2), score = nameWords.filter(w => words.includes(w)).length; return { material: m, score, extra: nameWords.length - score }; }).sort((a, b) => b.score - a.score || a.extra - b.extra);
    const top = ranked[0], next = ranked[1];
    const suggested = top && top.score > 0 && (!next || top.score > next.score || top.extra < next.extra) ? top.material : undefined;
    return { kind: "material", section: "materials", ...(suggested ? { materialId: suggested.id } : {}), explanation: "Matériaux : sélectionnez la surface dans la scène, puis le matériau à appliquer.", matched: material };
  }

  // 3. LUMIÈRE / AMBIANCE.
  const light = hits(value, LIGHT_WORDS);
  if (light.length > 0 && furniture.length === 0) {
    const wording = value.replace(/\bsoiree\b/g, "soir").replace(/\bchaleureu(?:x|se)\b/g, "chaud");
    const candidates = AMBIANCE_PRESETS.filter(p => containsWord(wording, p.label));
    const chosen = candidates.find(p => p.id === "evening") ?? (candidates.length === 1 ? candidates[0] : undefined);
    return { kind: "light", section: "light", ...(chosen ? { ambianceId: chosen.id } : {}), explanation: chosen ? `Appliquer l'ambiance « ${chosen.label} » à la scène. Les matériaux et l'architecture sont conservés.` : "Lumière et ambiance : choisissez l'éclairage à appliquer à la scène.", matched: light };
  }

  // 4. EXTÉRIEUR contre MOBILIER. « Plante des arbres sur le terrain » contient « plante », qui est
  //    aussi un objet du catalogue mobilier : c'est le poids de la phrase qui tranche, pas l'ordre
  //    des règles. À égalité (« ajoute un canapé sur la terrasse »), le mobilier gagne — c'est
  //    l'objet nommé, la terrasse n'est que son emplacement.
  const exterior = hits(value, EXTERIOR_WORDS);
  if (exterior.length > furniture.length) {
    return { kind: "exterior", section: "exterior", explanation: "Extérieur : terrain, végétation, piscine et terrasses sont de vrais objets de la scène.", matched: exterior };
  }

  // 5. MOBILIER (ajouter, remplacer, supprimer un meuble).
  if (furniture.length > 0) {
    const action = hits(value, ["supprime", "supprimer", "retire", "retirer", "enleve", "enlever"]).length > 0 ? "delete" : replace.length > 0 ? "replace" : "add";
    const requested = action === "replace" && /\bpar\b/i.test(text) ? text.split(/\bpar\b/i).slice(1).join("par") : text;
    const productQuery = requested.trim().replace(/[.!?]+$/g, "").replace(/^(?:ajoute(?:r)?|mets|pose|place|remplace(?:r)?)\s+/i, "").replace(/^(?:un|une|des|le|la|les|ce|cette)\s+/i, "").replace(/\s+(?:dans|sur|a cote|à côté|contre)\s+.*$/i, "").trim();
    return { kind: "furniture", section: "furniture", furnitureAction: action, ...(action !== "delete" && (action !== "replace" || /\bpar\b/i.test(text)) ? { productQuery } : {}), explanation: action === "delete" ? "Supprimer le meuble sélectionné après confirmation. Cette modification reste annulable." : action === "replace" ? "Remplacer le meuble sélectionné par un produit de votre bibliothèque ou du catalogue commun, en conservant sa position." : "Mobilier : choisissez l'objet à poser dans la scène.", matched: [...new Set([...furniture, ...replace])] };
  }

  if (exterior.length > 0) {
    return { kind: "exterior", section: "exterior", explanation: "Extérieur : terrain, végétation, piscine et terrasses sont de vrais objets de la scène.", matched: exterior };
  }

  // 6. STYLE d'ensemble d'une pièce.
  const style = hits(value, STYLE_WORDS);
  if (style.length > 0) {
    return { kind: "style", section: "style", explanation: "Style : plusieurs directions sont proposées pour la pièce choisie, à prévisualiser avant d'appliquer.", matched: style };
  }

  return { kind: "render", section: "all", explanation: "Demande transmise telle quelle au rendu photoréaliste. L'architecture reste verrouillée.", matched: [] };
}
