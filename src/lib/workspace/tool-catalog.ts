// Bibliothèque d'outils Real3DRender (étape "CONSOLIDATION PRODUIT", points 6/7/39) — données
// PURES, aucune dépendance React/next : la même liste alimente l'Espace de travail, la page
// /outils et sa recherche. Règle absolue : chaque entrée pointe vers une route qui existe
// réellement et ouvre le bon outil ; jamais une carte décorative sans destination, jamais une
// capacité annoncée qui n'existe pas encore. Les outils qui vivent À L'INTÉRIEUR d'un projet
// (matériaux, toiture, saisons…) pointent vers l'entrée réelle de ce parcours — créer ou ouvrir un
// projet — parce que c'est littéralement le chemin qu'un utilisateur doit prendre.

import { GRAPHIC_TOOLS, type ToolGuide } from "./graphic-tools.ts";
import type { IconName } from "@/components/ui/Icon";
import type { SceneActionId } from "@/components/3d/SceneActionBar";

export type ToolFamily = "Architecture" | "Intérieur" | "Photo" | "Extérieur" | "Rendu" | "Vidéo";

export const TOOL_FAMILIES: ToolFamily[] = ["Architecture", "Intérieur", "Photo", "Extérieur", "Rendu", "Vidéo"];

export interface ToolEntry {
  id: string;
  label: string;
  family: ToolFamily;
  href: string;
  /** Nom d'icône SVG (voir components/ui/Icon.tsx). Étape "FINAL PRODUCT PASS" : les glyphes
   *  Unicode utilisés jusqu'ici (▤ ⌂ ✦ ⧉ …) s'affichaient en carrés vides dans les polices du
   *  produit — le même défaut déjà corrigé dans la barre latérale et le Studio. */
  icon: IconName;
  description: string;
  /** Aperçu de ce que produit l'outil (point 4 : « je dois comprendre ce que fait un outil AVANT
   *  de cliquer »). Deux natures d'image, assumées :
   *   - une CAPTURE RÉELLE du moteur quand elle explique une fonction technique — structure,
   *     cotes, toiture, aménagement, cadrage caméra, rendus déjà produits ;
   *   - une PHOTOGRAPHIE PREMIUM licenciée (Pexels, licence commerciale libre, créditée dans
   *     MEDIA-SOURCES.md) pour les cartes de découverte, où une capture low-poly donnait du
   *     produit une image amateur — passe « PATCH MÉDIAS PREMIUM ».
   *  Le plan 2D, lui, n'est ni l'un ni l'autre : c'est un DESSIN orthographique du projet de
   *  démonstration, produit par scripts/render-demo-plan.mjs, parce qu'une vue 3D aérienne
   *  présentée comme un « plan 2D » serait un mensonge visuel.
   *  Absent quand aucune image ne montre HONNÊTEMENT cet outil : la carte retombe alors sur son
   *  icône, plutôt que d'emprunter l'image d'un autre outil. */
  preview?: string;
  /** Aperçu VIDÉO (ticket « VIDÉOS OUTILS ») : réservé aux outils dont le sujet EST un mouvement —
   *  une image fixe ne peut pas montrer une orbite ou un travelling, et une carte à icône seule ne
   *  disait rien du tout. `poster` est extrait de la vidéo elle-même, si bien qu'aucune bascule
   *  n'est visible entre l'affiche et la première image de la boucle. Lecture muette, en boucle,
   *  en ligne, chargée seulement quand la carte approche de l'écran. */
  videoPreview?: { src: string; poster: string };
  /** Mots-clés RÉELLEMENT recherchés en plus du libellé et de la description — jamais du
   *  remplissage : ce sont les mots qu'un utilisateur tape spontanément pour cet outil. */
  keywords: string[];
  /** Explication courte affichée sur /outils/[id] : ce que l'outil fait CONCRÈTEMENT et ce qu'il
   *  ne touche pas. Passe « PATCH PRODUIT COURT » : une carte d'outil menait jusqu'ici vers
   *  /projets — la liste des projets — c'est-à-dire nulle part en particulier. */
  detail: string;
  /** Libellé du bouton d'action de la page de détail. */
  cta: string;
  /** Panneau du Studio à ouvrir DIRECTEMENT quand l'outil vit à l'intérieur d'un projet : la page
   *  de détail construit alors `/projets/<dernier projet>?outil=<action>`, et le Studio ouvre ce
   *  panneau au chargement (voir Real3DScene, initialAction). Absent pour les outils qui ont leur
   *  propre route (Photo Studio, Mes rendus, Mes vidéos, import de plan). */
  action?: SceneActionId;
  /** Practical use, cost and steps for the graphic-design tools. */
  guide?: ToolGuide;
}

const PROJECT = "/projets";
const NEW_PHOTO = "/projets/nouveau?type=photo";
// Ticket « SIMPLIFIER REAL3DRENDER », point 5 : « Les anciens raccourcis peuvent continuer d'exister
// dans le catalogue, mais ils doivent ouvrir Photo Studio avec l'action déjà présélectionnée. »
// Ces huit entrées menaient toutes à la même page vierge ; elles arrivent maintenant avec l'action
// de zone déjà choisie et l'action rapide cochée (voir PHOTO_ENTRY_POINTS / readPhotoEntryPoint).
const photoTool = (entry: string) => `${NEW_PHOTO}&action=${entry}`;
const NEW_PLAN = "/projets/nouveau?type=plan";

export const TOOL_CATALOG: ToolEntry[] = [
  // Architecture
  { id: "analyse-premium", label: "Analyse IA Premium", family: "Architecture", href: "/outils/analyse-premium", icon: "sparkle", preview: "/media/premium/structure-premium-v1.webp", description: "Une page de plan cotée vers une proposition 3D éditable, avec une licence Premium. Version pilote.", detail: "Sélectionnez une page de plan cotée. Après confirmation, GPT-6 Astra prépare une nouvelle maquette éditable à vérifier avec le document source. Une analyse incluse est utilisée uniquement si le projet est enregistré.", cta: "Ouvrir l’analyse Premium", keywords: ["premium", "astra", "licence", "analyse"] },
  { preview: "/media/tools/plan-2d.webp", id: "plan-to-3d", detail: "Déposez un PDF, une image, un DXF, un DWG ou un IFC : Real3DRender lit les murs, les ouvertures et les pièces, puis reconstruit la scène 3D à l'échelle réelle. Vous corrigez ce qui doit l'être avant de continuer — rien n'est appliqué sans votre validation.", cta: "Importer un plan", label: "Plan → 3D", family: "Architecture", href: NEW_PLAN, icon: "plan", description: "Importez un plan PDF, PNG, JPG, WEBP, SVG, DXF, DWG ou IFC et obtenez une scène 3D à l'échelle.", keywords: ["importer", "plan", "pdf", "scan"] },
  { preview: "/media/premium/structure-premium-v1.webp", id: "structure", detail: "Dans la scène, l'outil Structure ajoute et déplace murs, portes et fenêtres, et règle la toiture. Chaque geste est annulable et sauvegardé avec le projet.", cta: "Ouvrir la structure", action: "structure", label: "Structure", family: "Architecture", href: PROJECT, icon: "structure", description: "Murs, portes et fenêtres : ajouter, déplacer, redimensionner.", keywords: ["mur", "porte", "fenêtre", "cloison"] },
  { preview: "/media/tools/rendu-exterieur-premium.webp", id: "roof", detail: "La toiture se règle depuis le panneau Structure : plate ou deux pans, pente et débord au centimètre. Le volume du bâtiment est recalculé immédiatement dans la vue 3D.", cta: "Régler la toiture", action: "structure", label: "Toiture", family: "Architecture", href: PROJECT, icon: "structure", description: "Toiture plate ou deux pans, pente et débord réglables.", keywords: ["toit", "pente", "combles"] },
  { preview: "/media/tools/plan-2d.webp", id: "dimensions", detail: "Le mode Cotes affiche la longueur réelle de chaque mur et la surface de chaque pièce, directement dans la scène. C'est une lecture : rien n'est modifié.", cta: "Ouvrir le projet", label: "Cotes", family: "Architecture", href: PROJECT, icon: "plan", description: "Affichez les mesures réelles de chaque mur et de chaque pièce.", keywords: ["mesure", "dimension", "métré"] },
  { preview: "/media/home/premium/plan-2d.webp", id: "dxf", detail: "Un fichier DXF apporte une géométrie déjà vectorielle : les segments deviennent de vrais murs éditables, sans passer par une lecture d'image.", cta: "Importer un DXF", label: "Import DXF", family: "Architecture", href: NEW_PLAN, icon: "plan", description: "Importez une géométrie DXF et convertissez-la en murs réels.", keywords: ["dxf", "autocad", "cao"] },

  // Intérieur
  ...GRAPHIC_TOOLS,
  { preview: "/media/tools/mobilier.webp", id: "furniture", detail: "Le catalogue s'ouvre dans la scène : choisissez un meuble, posez-le, déplacez-le avec le gizmo, remplacez-le sans perdre sa position. Vos propres produits de la bibliothèque y figurent aussi.", cta: "Ouvrir le mobilier", action: "add", label: "Mobilier", family: "Intérieur", href: PROJECT, icon: "furniture", description: "Placez, déplacez et remplacez des meubles issus du catalogue.", keywords: ["meuble", "canapé", "table", "lit"] },
  { preview: "/media/tools/materiaux-premium.webp", id: "materials", detail: "Sélectionnez un sol ou un mur, puis un matériau parmi les 48 du catalogue. Couleur, finition, échelle et orientation du motif se règlent ensuite librement, et sont enregistrées avec le projet.", cta: "Ouvrir les matériaux", action: "materials", label: "Couleurs & matières", family: "Intérieur", href: PROJECT, icon: "material", description: "Sols et murs : bois, pierre, carrelage, béton, peinture.", keywords: ["sol", "mur", "parquet", "carrelage", "texture", "couleur", "toiture", "façade"] },
  { preview: "/media/tools/lumiere.webp", id: "lighting", detail: "Choisissez une ambiance — plein jour, golden hour, nuit douce — et la scène change d'éclairage, de teinte et d'ombres. L'architecture, elle, ne bouge pas.", cta: "Ouvrir la lumière", action: "light", label: "Lumière & ambiance", family: "Intérieur", href: PROJECT, icon: "light", description: "Ambiances intérieures et extérieures, du plein jour à la nuit douce.", keywords: ["éclairage", "ambiance", "golden hour", "nuit"] },
  { preview: "/media/tools/imagine-styles.webp", id: "imagine", detail: "Décrivez en une phrase l'ambiance que vous cherchez pour une pièce. Imagine propose plusieurs directions de style : vous prévisualisez, puis vous appliquez celle qui convient. Murs, ouvertures et dimensions ne sont jamais touchés.", cta: "Ouvrir Imagine", action: "imagine", label: "Imagine", family: "Intérieur", href: PROJECT, icon: "sparkle", description: "Décrivez une ambiance, obtenez plusieurs directions de style pour une pièce.", keywords: ["style", "ia", "proposition", "variante"] },
  { preview: "/media/tools/amenagement.webp", id: "layout", detail: "Composez l'agencement d'une pièce meuble par meuble, en vue de dessus ou en 3D. Chaque objet reste déplaçable et remplaçable tant que le projet existe.", cta: "Ouvrir l'aménagement", action: "add", label: "Aménagement", family: "Intérieur", href: PROJECT, icon: "layers", description: "Composez l'agencement d'une pièce, meuble par meuble.", keywords: ["agencement", "plan d'aménagement", "disposition"] },

  // Photo
  { preview: "/media/home/real-photo-studio-result.webp", id: "photo-redesign", detail: "Partez de la photo d'une pièce réelle. Photo Studio en propose une nouvelle version — matières, mobilier, ambiance — en conservant la géométrie de la pièce : murs, fenêtres et perspective restent les vôtres.", cta: "Ouvrir Photo Studio", label: "Redesign complet", family: "Photo", href: NEW_PHOTO, icon: "photo", description: "Transformez la photo d'une pièce réelle sans toucher à son architecture.", keywords: ["photo", "avant après", "transformation"] },
  { preview: "/media/tools/photo-piece-vide.webp", id: "photo-add-furniture", detail: "Ajoutez des meubles dans la photo d'une pièce existante, à l'échelle et sous la lumière de la photo d'origine.", cta: "Ouvrir Photo Studio", label: "Ajouter du mobilier", family: "Photo", href: photoTool("add"), icon: "furniture", description: "Ajoutez des meubles cohérents dans la photo d'une pièce.", keywords: ["photo", "meuble", "ajouter"] },
  { preview: "/media/tools/photo-meuble-hero.webp", id: "photo-replace", detail: "Désignez le meuble à remplacer et ce qui doit prendre sa place : le reste de la pièce est conservé tel quel.", cta: "Ouvrir Photo Studio", label: "Remplacer un meuble", family: "Photo", href: photoTool("change"), icon: "redo", description: "Échangez un meuble existant contre un autre, le reste inchangé.", keywords: ["photo", "remplacer", "échanger"] },
  { preview: "/media/tools/photo-objet-a-retirer.webp", id: "photo-remove", detail: "Retirez un objet encombrant d'une photo ; l'espace libéré est reconstruit dans la continuité du sol et des murs.", cta: "Ouvrir Photo Studio", label: "Supprimer un objet", family: "Photo", href: photoTool("remove"), icon: "trash", description: "Retirez un élément d'une photo et comblez l'espace.", keywords: ["photo", "effacer", "supprimer"] },
  { preview: "/media/tools/photo-sol.webp", id: "photo-floor", detail: "Changez le revêtement de sol d'une pièce photographiée — parquet, carrelage, béton — sans toucher aux meubles ni aux murs.", cta: "Ouvrir Photo Studio", label: "Changer le sol", family: "Photo", href: photoTool("material"), icon: "material", description: "Changez le revêtement de sol d'une pièce photographiée.", keywords: ["photo", "sol", "parquet"] },
  { preview: "/media/tools/photo-murs.webp", id: "photo-walls", detail: "Nouvelle couleur ou nouvelle matière sur les murs d'une photo réelle, en gardant l'éclairage et les ombres de la prise de vue.", cta: "Ouvrir Photo Studio", label: "Changer les murs", family: "Photo", href: photoTool("walls"), icon: "structure", description: "Couleur et matière des murs, sur photo réelle.", keywords: ["photo", "mur", "peinture", "couleur"] },
  { preview: "/media/tools/photo-decoration.webp", id: "photo-decor", detail: "Textiles, objets et plantes ajoutés dans la photo pour habiller une pièce trop nue avant une visite ou une annonce.", cta: "Ouvrir Photo Studio", label: "Ajouter décoration", family: "Photo", href: photoTool("decor"), icon: "sparkle", description: "Objets, textiles et plantes ajoutés dans la photo.", keywords: ["photo", "décoration", "plante"] },
  { preview: "/media/tools/produit-piece-premium.webp", id: "product-to-room", detail: "Pour un vendeur : prenez un produit de votre bibliothèque et placez-le dans la photo de la pièce d'un client. Le produit garde ses proportions et ses matières.", cta: "Mettre un produit en scène", label: "Produit → Pièce", family: "Photo", href: photoTool("product"), icon: "product", description: "Placez vos propres produits dans la photo de la pièce d'un client.", keywords: ["produit", "vendeur", "catalogue", "mise en scène"] },

  {"id": "photo-staging", "label": "Meubler une pièce vide", "family": "Photo", "href": "/projets/nouveau?type=photo&action=staging", "icon": "photo", "preview": "/media/tools/photo-piece-vide.webp", "description": "Meublez un intérieur en conservant ses sols, murs et équipements fixes.", "detail": "Meublez un intérieur en conservant ses sols, murs et équipements fixes. Choisissez un style et les éléments à transformer. Chaque génération crée une version avec ses réglages ; comparez les versions et exportez une planche de présentation.", "cta": "Créer une proposition", "keywords": ["photo", "staging", "Meubler une pièce vide"]},
  {"id": "photo-exterior", "label": "Rénover une façade", "family": "Photo", "href": "/projets/nouveau?type=photo&action=exterior", "icon": "photo", "preview": "/media/tools/rendu-exterieur-premium.webp", "description": "Essayez des finitions de façade tout en conservant volumes, toiture et ouvertures.", "detail": "Essayez des finitions de façade tout en conservant volumes, toiture et ouvertures. Choisissez un style et les éléments à transformer. Chaque génération crée une version avec ses réglages ; comparez les versions et exportez une planche de présentation.", "cta": "Créer une proposition", "keywords": ["photo", "exterior", "Rénover une façade"]},
  {"id": "photo-landscape", "label": "Imaginer un jardin", "family": "Photo", "href": "/projets/nouveau?type=photo&action=landscape", "icon": "photo", "preview": "/media/tools/paysagisme-premium.webp", "description": "Composez plantations, allées et mobilier autour du bâtiment existant.", "detail": "Composez plantations, allées et mobilier autour du bâtiment existant. Choisissez un style et les éléments à transformer. Chaque génération crée une version avec ses réglages ; comparez les versions et exportez une planche de présentation.", "cta": "Créer une proposition", "keywords": ["photo", "landscape", "Imaginer un jardin"]},
  {"id": "photo-enhance", "label": "Sublimer une photo", "family": "Photo", "href": "/projets/nouveau?type=photo&action=enhance", "icon": "photo", "preview": "/media/tools/rendu-interieur.webp", "description": "Ajustez lumière et clarté avec une consigne de conservation du décor.", "detail": "Ajustez lumière et clarté avec une consigne de conservation du décor. Choisissez un style et les éléments à transformer. Chaque génération crée une version avec ses réglages ; comparez les versions et exportez une planche de présentation.", "cta": "Créer une proposition", "keywords": ["photo", "enhance", "Sublimer une photo"]},

  // Extérieur
  { preview: "/media/tools/jardin.webp", id: "garden", detail: "Le panneau Extérieur pose le terrain, puis les arbres, arbustes, massifs et rochers autour du bâtiment. Chaque élément se déplace et se redimensionne comme un meuble.", cta: "Ouvrir l'extérieur", action: "exterior", label: "Jardin", family: "Extérieur", href: PROJECT, icon: "outdoor", description: "Terrain, massifs, arbres et arbustes autour du bâtiment.", keywords: ["jardin", "paysagisme", "terrain"] },
  { preview: "/media/tools/piscine.webp", id: "pool", detail: "Ajoutez un bassin, réglez ses dimensions et sa position sur le terrain. Le rendu photoréaliste le reprendra exactement là où vous l'avez posé.", cta: "Ajouter une piscine", action: "exterior", label: "Piscine", family: "Extérieur", href: PROJECT, icon: "outdoor", description: "Ajoutez un bassin, réglez ses dimensions et sa position.", keywords: ["piscine", "bassin", "eau"] },
  { preview: "/media/tools/terrasse.webp", id: "terrace", detail: "Terrasse, pergola et allées se posent depuis le panneau Extérieur, avec le revêtement de votre choix : bois, pierre ou béton.", cta: "Ajouter une terrasse", action: "exterior", label: "Terrasse", family: "Extérieur", href: PROJECT, icon: "outdoor", description: "Terrasse, pergola et allées, en bois, pierre ou béton.", keywords: ["terrasse", "pergola", "allée"] },
  { preview: "/media/tools/paysagisme-premium.webp", id: "grass", detail: "Neuf revêtements extérieurs texturés, du gazon dense au dallage, à appliquer sur le terrain ou sur une zone précise.", cta: "Choisir un revêtement", action: "exterior", label: "Gazon & revêtements", family: "Extérieur", href: PROJECT, icon: "material", description: "Neuf revêtements extérieurs texturés, du gazon dense au dallage.", keywords: ["gazon", "pelouse", "gravier", "dallage"] },
  { preview: "/media/tools/vegetation.webp", id: "vegetation", detail: "Arbres, arbustes, haies, graminées, massifs fleuris, palmiers, murs végétaux et rochers — tous réels dans la scène, tous déplaçables. Le mur du bâtiment n'est jamais modifié.", cta: "Ajouter de la végétation", action: "exterior", label: "Végétation", family: "Extérieur", href: "/bibliotheque", icon: "outdoor", description: "Arbres, arbustes, graminées, plantes et rochers réels.", keywords: ["arbre", "plante", "arbuste", "rocher"] },
  { preview: "/media/tools/saisons.webp", id: "seasons", detail: "Printemps, été, automne, hiver : la saison change les feuillages, la teinte de la pelouse et la lumière de la scène. Le bâtiment reste identique.", cta: "Changer la saison", action: "light", label: "Saisons", family: "Extérieur", href: PROJECT, icon: "light", description: "Printemps, été, automne, hiver : feuillages, teintes et lumière.", keywords: ["saison", "automne", "hiver", "printemps"] },

  // Rendu
  { preview: "/media/tools/rendu-interieur.webp", id: "render-interior", detail: "Depuis la vue de votre choix, le moteur produit une image photoréaliste de la pièce. L'architecture de la scène est transmise telle quelle au rendu — seul le décor est enrichi.", cta: "Lancer un rendu", action: "render", label: "Rendu intérieur", family: "Rendu", href: PROJECT, icon: "render", description: "Image photoréaliste d'une pièce, depuis la vue de votre choix.", keywords: ["rendu", "photoréaliste", "image"] },
  { preview: "/media/tools/rendu-exterieur-premium.webp", id: "render-exterior", detail: "Façade, jardin, piscine : choisissez la vue, le paysage, la saison et l'ambiance, puis lancez le rendu. Volumes, toiture et ouvertures sont préservés à l'identique.", cta: "Lancer un rendu", action: "render", label: "Rendu extérieur", family: "Rendu", href: PROJECT, icon: "render", description: "Façades, jardin, piscine : le rendu part de la vue sélectionnée.", keywords: ["rendu", "façade", "extérieur"] },
  { preview: "/media/home/professional-interior.webp", id: "render-camera", detail: "Douze cadrages prêts à l'emploi — façade, axonométrie, vue jardin, intérieur — plus vos propres vues enregistrées, réutilisables pour chaque rendu.", cta: "Choisir un cadrage", action: "camera", label: "Caméra & cadrage", family: "Rendu", href: PROJECT, icon: "camera", description: "Douze vues prêtes à l'emploi, plus vos cadrages enregistrés.", keywords: ["caméra", "vue", "cadrage", "axonométrie"] },
  { preview: "/media/tools/rendu-apres.webp", id: "renders", detail: "Tous les rendus produits par votre compte, tous projets confondus : à revoir, à télécharger ou à réutiliser comme source vidéo.", cta: "Voir mes rendus", label: "Mes rendus", family: "Rendu", href: "/rendus", icon: "render", description: "Tous vos rendus, tous projets confondus.", keywords: ["historique", "galerie", "téléchargement"] },

  // Visite virtuelle — famille Rendu, et volontairement PAS la famille Vidéo : c'est une visite
  // INTERACTIVE, où le visiteur choisit où regarder et où aller. Elle ne doit jamais être confondue
  // avec « Visite intérieure » (famille Vidéo), qui est un mouvement de caméra pré-calculé dans un
  // fichier vidéo. Les deux existent, ils ne font pas la même chose.
  { preview: "/media/home/showcase-render.webp", id: "virtual-tour", detail: "Posez des points de visite dans votre scène — salon, cuisine, étage, terrasse, jardin — puis ouvrez la visite : on y tourne librement à 360° depuis chaque point et on passe de l'un à l'autre par les hotspots, y compris d'un étage à l'autre. La visite affiche le projet réel : murs, ouvertures, toiture, matériaux, mobilier et végétation tels que vous les avez laissés.", cta: "Ouvrir un projet", action: "tour", label: "Visite virtuelle 360°", family: "Rendu", href: PROJECT, icon: "outdoor", description: "Visite interactive : rotation 360° libre et navigation entre les pièces.", keywords: ["visite", "360", "immersif", "interactif", "panorama", "tour"] },

  // Vidéo
  { videoPreview: { src: "/media/videos/visite-interieure.mp4", poster: "/media/videos/visite-interieure-poster.webp" }, id: "video-interior", detail: "Une traversée douce de l'espace, générée à partir d'un rendu déjà produit depuis la vue intérieure choisie.", cta: "Préparer un rendu", action: "render", label: "Visite intérieure", family: "Vidéo", href: PROJECT, icon: "video", description: "Une traversée douce de l'espace, depuis la vue choisie.", keywords: ["vidéo", "visite", "travelling"] },
  { videoPreview: { src: "/media/videos/orbit-exterieur.mp4", poster: "/media/videos/orbit-exterieur-poster.webp" }, id: "video-orbit", detail: "Une rotation lente autour du bâtiment ou du jardin, générée à partir d'un rendu extérieur existant.", cta: "Préparer un rendu", action: "render", label: "Orbit extérieur", family: "Vidéo", href: PROJECT, icon: "video", description: "Rotation lente autour du bâtiment ou du jardin.", keywords: ["vidéo", "orbit", "rotation"] },
  { videoPreview: { src: "/media/videos/travelling.mp4", poster: "/media/videos/travelling-poster.webp" }, id: "video-travelling", detail: "Un mouvement d'avance ou de latéral, pour une présentation cinématique à partir d'un rendu déjà produit.", cta: "Préparer un rendu", action: "render", label: "Travelling", family: "Vidéo", href: PROJECT, icon: "video", description: "Avance ou latéral, pour une présentation cinématique.", keywords: ["vidéo", "travelling", "mouvement"] },
  { videoPreview: { src: "/media/videos/image-vers-video.mp4", poster: "/media/videos/image-vers-video-poster.webp" }, id: "video-from-image", detail: "Animez une image que vous avez déjà : un rendu du Studio ou une sortie Photo Studio. La vidéo part toujours d'une image réelle de votre compte.", cta: "Préparer un rendu", action: "render", label: "Image → vidéo", family: "Vidéo", href: PROJECT, icon: "video", description: "Animez un rendu ou une version Photo Studio déjà produite.", keywords: ["vidéo", "rendu", "animer"] },
  { preview: "/media/videos/travelling-poster.webp", id: "videos", detail: "Toutes les vidéos générées par votre compte, tous projets confondus, avec leur état d'avancement.", cta: "Voir mes vidéos", label: "Mes vidéos", family: "Vidéo", href: "/videos", icon: "video", description: "Toutes vos vidéos générées, tous projets confondus.", keywords: ["historique", "galerie", "mp4"] },
];

/** Recherche PURE sur les données réelles de chaque outil (libellé, description, famille,
 *  mots-clés) — insensible à la casse et aux accents, parce qu'un utilisateur tape "exterieur"
 *  aussi souvent qu'"extérieur". `family: null` = toutes les familles, jamais "aucun résultat". */
export function filterTools(tools: ToolEntry[], options: { family?: ToolFamily | null; query?: string; translate?: (text: string) => string }): ToolEntry[] {
  const family = options.family ?? null;
  const query = normalize(options.query ?? "");
  return tools.filter((tool) => {
    if (family && tool.family !== family) return false;
    if (!query) return true;
    const localized = options.translate ? [tool.label, tool.description, tool.family, ...tool.keywords].map(options.translate).join(" ") : "";
    return normalize(`${tool.label} ${tool.description} ${tool.family} ${tool.keywords.join(" ")} ${localized}`).includes(query);
  });
}

function normalize(value: string): string {
  return value.trim().toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "");
}

export function toolsByFamily(family: ToolFamily): ToolEntry[] { return TOOL_CATALOG.filter((tool) => tool.family === family); }

/** Valide le paramètre `?outil=` d'un projet (voir /projets/[id]/page.tsx). N'accepte QUE les
 *  panneaux réellement atteignables depuis une page d'outil : une valeur inconnue ou fabriquée
 *  ouvre le Studio normalement, jamais un panneau inexistant. */
export function resolveToolAction(value: string | undefined): SceneActionId | null {
  if (!value) return null;
  const known = TOOL_CATALOG.find((tool) => tool.action === value);
  return known?.action ?? null;
}

/** L'outil affiché par /outils/[slug]. `undefined` = 404, jamais une page vide. */
export function findTool(slug: string): ToolEntry | undefined {
  return TOOL_CATALOG.find((tool) => tool.id === slug);
}
