// Mises en situation du Render Studio (étape "FINITION RENDU + CLÉS API UTILISATEURS", point 4).
//
// Ce qu'un preset EST : une description précise du CONTEXTE dans lequel le bâtiment est photographié
// — environnement, végétation, ciel, lumière, ambiance générale. Elle est injectée dans
// l'instruction envoyée au fournisseur (voir render-instruction.ts, stagingSummary), après le bloc
// ARCHITECTURE LOCKED et avant le rappel final, donc toujours encadrée par la contrainte de
// fidélité.
//
// Ce qu'un preset N'EST PAS : une modification de la scène 3D. Le rendu part d'une capture WebGL du
// projet réel (voir SceneCapture.tsx) ; un preset ne repeint jamais le modèle, ne déplace jamais un
// mur, n'ajoute jamais une piscine. Chaque `instruction` ci-dessous se termine donc par une
// contrainte explicite : la végétation et le ciel décrits vivent AUTOUR du bâtiment, jamais à sa
// place. C'est la règle la plus importante de ce fichier.
//
// `scope` distingue les presets qui n'ont de sens qu'en extérieur (jardin, piscine, terrain) de
// ceux utilisables partout : l'interface les regroupe, elle ne les cache jamais — un rendu
// d'intérieur avec vue sur un jardin méditerranéen reste un usage légitime.
export interface StagingPreset {
  id: string;
  name: string;
  group: "Jardins" | "Contextes bâtis" | "Terrains & terrasses" | "Neutre";
  summary: string;
  instruction: string;
  /** Indicateur d'ambiance (capture ou illustration), jamais une promesse de résultat généré. */
  thumbnail: string;
}

const ARCHITECTURE_GUARD = "Ce décor est un CONTEXTE ajouté autour du bâtiment existant : n'ajoute, ne déplace et ne redimensionne aucun mur, aucune ouverture, aucun élément de toiture, aucune piscine ni terrasse qui ne soit déjà visible sur l'image de référence.";

function preset(id: string, name: string, group: StagingPreset["group"], summary: string, body: string): StagingPreset {
  return { id, name, group, summary, instruction: `${body} ${ARCHITECTURE_GUARD}`, thumbnail: `/media/paysages/${id}.webp` };
}

export const STAGING_PRESETS: StagingPreset[] = [
  { ...preset('landscape-natural', 'Paysage continu', 'Jardins',
    'Le projet entier dans un paysage, avec un sol et un horizon naturels.',
    "Intègre le terrain du projet dans un paysage réel et continu, à l’ambiance naturelle. Prolonge visuellement le sol AU-DELÀ des limites de la parcelle et derrière les clôtures existantes, avec un premier plan naturel, des plantations cohérentes avec celles du projet et un horizon lointain. Le sol porte réellement le projet : pas de socle de maquette flottant, de coupe de terre suspendue, de ciel sous le terrain ni de fond vide. Conserve intégralement le bâtiment, la parcelle, la piscine, les terrasses et les clôtures visibles. Aucun zoom ni recadrage : tous les éléments cadrés et les marges de l’image source restent dans l’image finale. Respecte la saison et l’éclairage choisis. Le paysage ajouté est une proposition de présentation, pas un relevé du voisinage réel."), thumbnail: '/media/paysages/landscape-natural.svg' },
  preset("garden-contemporary", "Jardin contemporain", "Jardins",
    "Massifs graphiques, gazon net, ciel clair.",
    "Mets en situation dans un jardin contemporain : pelouse tondue nette, massifs graphiques de graminées et de buis taillés, bordures droites, quelques arbres à port dressé, allée en dalles régulières. Ciel dégagé légèrement voilé, lumière naturelle franche et directionnelle, ombres nettes. Ambiance soignée, entretenue, architecturale."),
  preset("garden-lush", "Jardin luxuriant", "Jardins",
    "Végétation dense, feuillages profonds, lumière filtrée.",
    "Mets en situation dans un jardin luxuriant : végétation dense et généreuse sur plusieurs strates, feuillages profonds et variés, arbustes fournis, quelques grands arbres qui filtrent la lumière. Ciel partiellement couvert de nuages doux, lumière diffuse tachetée par le feuillage, ambiance humide et vivante."),
  preset("garden-mediterranean", "Jardin méditerranéen", "Jardins",
    "Oliviers, cyprès, gravier clair, lumière chaude.",
    "Mets en situation dans un jardin méditerranéen : oliviers au tronc noueux et au feuillage argenté, cyprès élancés, lavandes, agaves, graminées sèches, sol en gravier clair et pierre calcaire. Ciel bleu profond et sec, lumière chaude et haute typique du sud, ombres courtes et contrastées, air limpide. Ambiance lumineuse et sèche du bassin méditerranéen."),
  preset("tropical-palms", "Tropical / palmiers", "Jardins",
    "Palmiers, feuillages exotiques, lumière franche.",
    "Mets en situation dans un jardin tropical : palmiers aux stipes élancés et aux palmes larges, bananiers, feuillages exotiques épais et brillants, monstera et fougères au sol, paillis sombre. Ciel bleu intense avec quelques nuages hauts, lumière franche et verticale, ombres découpées, ambiance chaude et humide des latitudes tropicales."),
  preset("villa-premium", "Villa premium", "Contextes bâtis",
    "Domaine haut de gamme, végétation maîtrisée, lumière de magazine.",
    "Mets en situation comme une villa haut de gamme photographiée pour une revue d'architecture : abords parfaitement entretenus, végétation maîtrisée, éclairage extérieur architectural discret, matériaux nobles environnants. Ciel de fin de journée légèrement dégradé, lumière chaude enveloppante, ambiance premium et calme de photographie d'architecture."),
  preset("residential", "Résidentiel", "Contextes bâtis",
    "Quartier pavillonnaire crédible, voisinage flou en arrière-plan.",
    "Mets en situation dans un quartier résidentiel crédible : pelouse ordinaire, haie de séparation, allée d'accès, silhouettes de maisons voisines très floues et lointaines en arrière-plan. Ciel de journée normale, lumière naturelle neutre, ambiance quotidienne et réaliste, jamais spectaculaire."),
  preset("urban-contemporary", "Urbain contemporain", "Contextes bâtis",
    "Contexte de ville, minéral, arbres d'alignement.",
    "Mets en situation dans un contexte urbain contemporain : sol minéral en béton lissé ou pavés sombres, arbres d'alignement, mobilier urbain sobre, bâtiments voisins réduits à des silhouettes floues et neutres en arrière-plan. Ciel de ville légèrement laiteux, lumière rasante réfléchie par les façades, ambiance nette et contemporaine."),
  preset("natural-terrain", "Terrain naturel", "Terrains & terrasses",
    "Prairie et végétation spontanée, avant aménagement.",
    "Mets en situation sur un terrain naturel non aménagé : herbes hautes et végétation spontanée, sol irrégulier, quelques arbres isolés, aucun aménagement paysager formel. Ciel ouvert avec nuages réalistes, lumière naturelle changeante, ambiance brute et authentique de terrain avant travaux."),
  preset("minimal-architectural", "Minimal architectural", "Terrains & terrasses",
    "Abords épurés, sol uni, aucun décor superflu.",
    "Mets en situation dans un décor minimal architectural : abords épurés, sol uni en béton ou en pierre claire, très peu de végétation et uniquement graphique, aucun élément décoratif superflu. Ciel uniforme et clair, lumière douce et homogène, ambiance de photographie d'architecture contemporaine centrée sur les volumes."),
  preset("terrace-premium", "Terrasse premium", "Terrains & terrasses",
    "Extérieur habité haut de gamme, fin de journée.",
    "Mets en situation en valorisant l'extérieur habité haut de gamme : sol de terrasse en bois ou pierre soigné, plantes en grands pots, éclairage d'ambiance chaleureux et rasant. Ciel de fin d'après-midi doré, lumière basse et enveloppante, ambiance conviviale et raffinée."),
  preset("pool-resort", "Piscine resort", "Terrains & terrasses",
    "Ambiance hôtelière autour du bassin existant.",
    "Mets en situation dans une ambiance de resort autour du bassin DÉJÀ présent : eau limpide au reflet crédible, plages de piscine impeccables, transats et palmiers ou végétation exotique en périphérie. Ciel bleu lumineux, lumière zénithale franche, reflets vifs sur l'eau, ambiance vacances haut de gamme. Si aucune piscine n'est visible sur l'image de référence, n'en invente jamais une."),
  preset("countryside", "Campagne", "Jardins",
    "Prairies, arbres mûrs, lumière douce de fin de journée.",
    "Mets en situation en pleine campagne : prairies ouvertes, arbres mûrs isolés, haies champêtres, chemin de terre, horizon dégagé et vallonné. Ciel large avec nuages doux, lumière chaude de fin de journée, ambiance paisible et rurale."),
  preset("studio-neutral", "Studio neutre", "Neutre",
    "Fond neutre sans décor : le bâtiment seul.",
    "Mets en situation sur un fond de studio neutre : arrière-plan uni gris clair, sol neutre légèrement réfléchissant, AUCUNE végétation, AUCUN ciel, AUCUN décor. Lumière de studio douce et homogène sur tous les volumes, ombre portée discrète au sol. Ambiance de maquette d'architecture photographiée en studio."),
];

export function findStagingPreset(id: string | null | undefined): StagingPreset | null {
  if (!id) return null;
  return STAGING_PRESETS.find((item) => item.id === id) ?? null;
}

export const STAGING_GROUPS: Array<StagingPreset["group"]> = ["Jardins", "Contextes bâtis", "Terrains & terrasses", "Neutre"];
