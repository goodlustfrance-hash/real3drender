// Mode d'utilisation du compte (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR »).
//
// SÉCURITÉ, avant tout le reste : `accountMode` est une préférence D'AFFICHAGE, choisie librement
// par l'utilisateur à l'inscription puis modifiable dans ses paramètres. Il est STRICTEMENT
// DISJOINT du rôle de sécurité (`role: "super_admin"` dans StoredUser, voir user-store.ts) :
//   - ce module ne connaît aucun rôle et n'en exporte aucun ;
//   - aucune valeur de ce type ne peut être traduite en rôle, ici ou ailleurs ;
//   - updateProfile() n'écrit jamais `role` (voir user-store.ts), et la seule promotion possible
//     reste setRole(), appelée uniquement depuis /admin par un super_admin déjà authentifié.
// Autrement dit : aucun choix public d'inscription ne peut donner le moindre droit d'administration.
//
// Le mode PERSONNALISE, il ne restreint pas. Il change l'ordre des raccourcis, les textes du
// tableau de bord et la première suggestion — jamais l'accès à un outil. Un particulier garde
// l'accès aux outils avancés, un architecte à Photo Studio, un vendeur à la création de projets.
import type { SceneActionId } from "../../components/3d/SceneActionBar";

export type AccountMode = "individual" | "architecture" | "design" | "real_estate" | "seller";

export const ACCOUNT_MODES: AccountMode[] = ["individual", "architecture", "design", "real_estate", "seller"];

export const DEFAULT_ACCOUNT_MODE: AccountMode = "individual";

export function isAccountMode(value: unknown): value is AccountMode {
  return typeof value === "string" && (ACCOUNT_MODES as string[]).includes(value);
}

/** Mode d'un compte qui n'en a jamais choisi (compte créé avant ce ticket) ou dont la valeur
 *  stockée est inconnue : « Particulier », le mode le moins spécialisé — jamais un mode deviné à
 *  partir d'autre chose. */
export function accountModeOrDefault(value: unknown): AccountMode {
  return isAccountMode(value) ? value : DEFAULT_ACCOUNT_MODE;
}

/** Un raccourci mis en avant pour un mode. `tool` ouvre le panneau correspondant DANS le projet en
 *  cours quand il en existe un (voir resolveShortcutHref) ; `route` est la destination de repli,
 *  et la seule utilisée quand le compte n'a pas encore de projet. Les deux pointent toujours vers
 *  une destination RÉELLE de l'application. */
export interface ModeShortcut {
  id: string;
  label: string;
  copy: string;
  media: string;
  route: string;
  tool?: SceneActionId;
}

export interface AccountModeDefinition {
  id: AccountMode;
  label: string;
  tagline: string;
  /** Image PREMIUM de la carte d'inscription — une vraie photo ou un vrai rendu, jamais une icône. */
  image: string;
  imageAlt: string;
  /** En-tête du tableau de bord pour ce mode. */
  heroTitle: string;
  heroSubtitle: string;
  /** Titre de la rangée « Pour vous » du tableau de bord. */
  shortcutsTitle: string;
  shortcuts: ModeShortcut[];
  /** Proposition faite APRÈS l'inscription, jamais imposée pendant (le ticket l'exige
   *  explicitement) : `null` quand ce mode n'a pas de première étape particulière. */
  nextStep: { label: string; copy: string; href: string } | null;
}

// Chaque visuel est un média déjà vérifié comme premium dans MEDIA-SOURCES.md (photo réelle ou
// rendu réel), jamais une capture low-poly du moteur de démonstration.
const PHOTO_STUDIO = "/projets/nouveau?type=photo";
const PLAN_STUDIO = "/projets/nouveau?type=plan";
const PHOTO_FAMILY = "/outils?famille=Photo";

export const ACCOUNT_MODE_CATALOG: Record<AccountMode, AccountModeDefinition> = {
  individual: {
    id: "individual",
    label: "Particulier",
    tagline: "Imaginer, rénover et aménager mon logement.",
    image: "/media/tools/salon-contemporain.webp",
    imageAlt: "Salon contemporain aménagé, canapé clair et grande baie vitrée",
    heroTitle: "Que voulez-vous changer chez vous ?",
    heroSubtitle: "Partez d'une photo de votre pièce ou du plan de votre logement : tout se transforme ensuite dans le même espace.",
    shortcutsTitle: "Pour votre logement",
    shortcuts: [
      { id: "photo-room", label: "Transformer une pièce", copy: "La photo d'une pièce réelle, redécorée sans toucher aux murs.", media: "/media/tools/salon-contemporain.webp", route: PHOTO_STUDIO },
      { id: "import-plan", label: "Importer un plan", copy: "Votre plan devient une scène 3D à l'échelle.", media: "/media/tools/plan-2d.webp", route: PLAN_STUDIO },
      { id: "imagine", label: "Imagine", copy: "Plusieurs directions de style pour une pièce.", media: "/media/tools/imagine-styles.webp", route: PHOTO_STUDIO, tool: "imagine" },
      { id: "photo-studio", label: "Photo Studio", copy: "Sol, murs, mobilier, décoration : sur votre photo.", media: "/media/tools/photo-decoration.webp", route: PHOTO_FAMILY },
      { id: "materials", label: "Matériaux", copy: "Parquet, carrelage, pierre, peinture.", media: "/media/tools/materiaux-premium.webp", route: "/outils?famille=Int%C3%A9rieur", tool: "materials" },
      { id: "garden", label: "Jardin", copy: "Terrain, terrasse, végétation, piscine.", media: "/media/tools/jardin.webp", route: "/outils?famille=Ext%C3%A9rieur", tool: "exterior" },
    ],
    nextStep: null,
  },
  architecture: {
    id: "architecture",
    label: "Architecte / Cabinet",
    tagline: "Plans multi-niveaux, coupes, façades, 3D, rendus, visites 360°, DAT.",
    image: "/media/tools/plan-2d.webp",
    imageAlt: "Plan d'architecte coté : murs, ouvertures, noms et surfaces de pièces",
    heroTitle: "Votre dossier, du plan au document technique.",
    heroSubtitle: "Déposez les plans de niveaux, les coupes et les façades : Real3DRender en fait un seul bâtiment, puis les rendus, la visite et le DAT.",
    shortcutsTitle: "Pour votre cabinet",
    shortcuts: [
      { id: "multi-plan", label: "Projet multi-plans", copy: "RDC, étages, toiture : un seul bâtiment.", media: "/media/tools/plan-2d.webp", route: PLAN_STUDIO },
      // Le dépôt multi-documents EST l'endroit où plans, coupes et façades arrivent ensemble ; la
      // traçabilité de ce qu'ils ont produit se lit ensuite dans le panneau « Sources » du Studio.
      { id: "sources", label: "Plans + coupes + façades", copy: "Déposez-les ensemble : ils forment un seul bâtiment.", media: "/media/home/professional-interior.webp", route: PLAN_STUDIO },
      { id: "studio", label: "Studio 3D", copy: "Murs, ouvertures, matériaux, mobilier.", media: "/media/tools/interieur-loft.webp", route: "/projets" },
      { id: "levels", label: "Étages / toiture", copy: "Niveaux, terrasse sur toit, pente et débord.", media: "/media/tools/rendu-exterieur-premium.webp", route: "/outils?famille=Architecture", tool: "structure" },
      { id: "render", label: "Rendu photoréaliste", copy: "Une image finale depuis la vue de votre choix.", media: "/media/tools/rendu-apres.webp", route: "/rendus", tool: "render" },
      { id: "dat", label: "DAT", copy: "Document Architecture Technique en PDF.", media: "/media/home/showcase-render.webp", route: "/cabinet" },
      { id: "tour", label: "Visite virtuelle 360°", copy: "Rotation libre et navigation entre les pièces.", media: "/media/tools/interieur.webp", route: "/outils/virtual-tour", tool: "tour" },
      { id: "video", label: "Vidéo", copy: "Orbit, travelling, visite intérieure.", media: "/media/tools/rendu-exterieur-premium.webp", route: "/videos" },
    ],
    nextStep: { label: "Configurer mon cabinet", copy: "Nom, logo, coordonnées et mentions professionnelles : ils apparaîtront sur vos DAT. Rien n'est obligatoire.", href: "/cabinet" },
  },
  design: {
    id: "design",
    label: "Designer / Décorateur / Graphiste 3D",
    tagline: "Transformer des espaces, matériaux, mobilier, rendus et présentations.",
    image: "/media/tools/interieur-loft.webp",
    imageAlt: "Intérieur de loft habillé : canapé en cuir, matières et lumière naturelle",
    heroTitle: "Transformez l'espace, gardez l'architecture.",
    heroSubtitle: "Photo réelle ou scène 3D : matières, mobilier et lumière se composent dans le même outil, jusqu'à l'image de présentation.",
    shortcutsTitle: "Pour vos projets de décoration",
    shortcuts: [
      { id: "photo-studio", label: "Photo Studio", copy: "Une pièce réelle, redécorée sans toucher aux murs.", media: "/media/home/real-photo-studio-result.webp", route: PHOTO_STUDIO },
      { id: "imagine", label: "Imagine", copy: "Plusieurs directions de style, à comparer.", media: "/media/tools/imagine-styles.webp", route: PHOTO_STUDIO, tool: "imagine" },
      { id: "furniture", label: "Mobilier", copy: "Poser, déplacer, remplacer les meubles.", media: "/media/tools/photo-meuble-hero.webp", route: "/bibliotheque", tool: "add" },
      { id: "materials", label: "Matériaux", copy: "48 matières : bois, pierre, carrelage, peinture.", media: "/media/tools/materiaux-premium.webp", route: "/outils?famille=Int%C3%A9rieur", tool: "materials" },
      { id: "light", label: "Lumière", copy: "Plein jour, golden hour, nuit douce.", media: "/media/tools/lumiere-golden.webp", route: "/outils?famille=Int%C3%A9rieur", tool: "light" },
      { id: "render", label: "Rendu", copy: "L'image finale de la pièce composée.", media: "/media/tools/rendu-apres.webp", route: "/rendus", tool: "render" },
    ],
    nextStep: null,
  },
  real_estate: {
    id: "real_estate",
    label: "Promoteur / Immobilier",
    tagline: "Valoriser des programmes, logements, extérieurs, rendus et visites.",
    image: "/media/tools/rendu-exterieur-premium.webp",
    imageAlt: "Rendu extérieur d'une villa contemporaine avec terrasse et jardin",
    heroTitle: "Donnez à voir vos programmes.",
    heroSubtitle: "Du plan commercial aux rendus, aux extérieurs et à la visite 360° : de quoi présenter un bien avant qu'il n'existe.",
    shortcutsTitle: "Pour vos programmes",
    shortcuts: [
      { id: "import-plan", label: "Import plan", copy: "Le plan du lot devient une scène 3D.", media: "/media/tools/plan-2d.webp", route: PLAN_STUDIO },
      { id: "render", label: "Rendu intérieur / extérieur", copy: "Images de présentation depuis la vue choisie.", media: "/media/tools/rendu-apres.webp", route: "/rendus", tool: "render" },
      { id: "landscape", label: "Paysages", copy: "Terrain, végétation, piscine, saisons.", media: "/media/tools/paysagisme-premium.webp", route: "/outils?famille=Ext%C3%A9rieur", tool: "exterior" },
      { id: "tour", label: "Visite 360°", copy: "Le bien se visite depuis n'importe quel écran.", media: "/media/tools/interieur.webp", route: "/outils/virtual-tour", tool: "tour" },
      { id: "video", label: "Vidéo", copy: "Orbit extérieur ou visite intérieure.", media: "/media/tools/rendu-exterieur-premium.webp", route: "/videos" },
      { id: "portfolio", label: "Portfolio projet", copy: "Les réalisations publiées, prêtes à montrer.", media: "/media/home/showcase-living.webp", route: "/portfolio" },
    ],
    nextStep: null,
  },
  seller: {
    id: "seller",
    label: "Vendeur / Fabricant",
    tagline: "Importer mon catalogue, visualiser mes produits chez le client et créer des supports commerciaux.",
    image: "/media/tools/produit-piece-premium.webp",
    imageAlt: "Meuble mis en scène dans un intérieur réel, prêt pour une présentation commerciale",
    heroTitle: "Vos produits, chez vos clients.",
    heroSubtitle: "Importez votre catalogue une fois, puis placez n'importe quel produit dans la pièce d'un client et produisez vos visuels.",
    shortcutsTitle: "Pour votre catalogue",
    shortcuts: [
      { id: "library", label: "Ma bibliothèque", copy: "Vos produits, matières et modèles 3D.", media: "/media/tools/mobilier.webp", route: "/bibliotheque" },
      { id: "add-product", label: "Ajouter un produit", copy: "Fiche, images, modèle 3D, variantes.", media: "/media/tools/photo-meuble-hero.webp", route: "/bibliotheque/nouveau" },
      { id: "product-to-room", label: "Produit → Pièce", copy: "Votre produit dans la photo d'un client.", media: "/media/tools/produit-piece-premium.webp", route: PHOTO_STUDIO },
      { id: "photo-studio", label: "Photo Studio", copy: "Remplacer, retirer, habiller une pièce.", media: "/media/home/real-photo-studio-result.webp", route: PHOTO_FAMILY },
      { id: "renders", label: "Rendus produit", copy: "Toutes vos images, prêtes à télécharger.", media: "/media/tools/rendu-apres.webp", route: "/rendus" },
      { id: "video", label: "Vidéo", copy: "Animer un visuel produit déjà généré.", media: "/media/tools/rendu-exterieur-premium.webp", route: "/videos" },
    ],
    nextStep: { label: "Ajouter mon premier produit", copy: "Une fiche produit avec ses images et son modèle 3D : elle sera ensuite disponible dans tous vos projets.", href: "/bibliotheque/nouveau" },
  },
};

/** CTA de l'état vide « Mes projets » (ticket « MES PROJETS ≠ PROJETS DÉMO ») : ce que « créer son
 *  premier projet » veut dire POUR CE MODE. Toujours une destination réelle de création — jamais
 *  une liste, jamais une page de présentation. */
export function firstProjectCta(mode: AccountMode): { label: string; href: string } {
  if (mode === "architecture" || mode === "real_estate") return { label: "Importer mes plans", href: PLAN_STUDIO };
  if (mode === "seller") return { label: "Mettre en scène un produit", href: PHOTO_STUDIO };
  if (mode === "design") return { label: "Transformer une pièce", href: PHOTO_STUDIO };
  return { label: "Partir d'une photo de ma pièce", href: PHOTO_STUDIO };
}

export function accountModeDefinition(value: unknown): AccountModeDefinition {
  return ACCOUNT_MODE_CATALOG[accountModeOrDefault(value)];
}

/** Destination réelle d'un raccourci. Un outil de scène n'a de sens que DANS un projet : sans
 *  projet ouvert, le raccourci retombe sur sa route — jamais sur une URL de projet inventée. */
export function resolveShortcutHref(shortcut: ModeShortcut, openProjectId: string | null): string {
  if (shortcut.tool && openProjectId) return `/projets/${openProjectId}?outil=${shortcut.tool}`;
  return shortcut.route;
}

export const ACCOUNT_MODE_CHOICES = ACCOUNT_MODES.map((mode) => ACCOUNT_MODE_CATALOG[mode]);
