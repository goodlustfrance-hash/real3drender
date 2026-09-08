// PARCOURS PARTICULIER (ticket « PARCOURS PARTICULIER SIMPLE ET LUDIQUE »).
//
// Même principe que architect-journey.ts, pour l'autre bout du public : quelqu'un qui veut refaire
// son salon n'a pas de « dossier », il a UNE pièce ou UN logement, et doit comprendre en quelques
// secondes qu'il peut partir d'une photo ou d'un plan. Ce module ne crée aucune capacité : il
// ORDONNE celles qui existent, et calcule la prochaine action de chaque projet à partir de son
// contenu RÉEL (photo transformée ou non, meubles posés, matériaux choisis, rendus, visite, vidéo)
// — jamais d'un clic, jamais d'une supposition.
//
// Vocabulaire : celui de l'utilisateur, pas celui du moteur. « Ajouter des meubles », « Changer le
// sol », « Créer mon rendu » — les mêmes mots que les actions réelles du Photo Studio (voir
// photo-redesign-actions.ts) et des panneaux du Studio 3D.

/** Ce qu'un projet du compte contient VRAIMENT, réduit à ce qui décide de la prochaine action. */
export interface IndividualProjectState {
  id: string;
  name: string;
  /** Un projet photo n'a jamais de plan, un projet plan n'a jamais de photo (voir project-types). */
  kind: "photo" | "plan";
  hasPhoto: boolean;
  /** Transformations déjà obtenues sur la photo. */
  proposalCount: number;
  hasPlan: boolean;
  furnitureCount: number;
  materialCount: number;
  exteriorCount: number;
  renderCount: number;
  videoCount: number;
  tourPointCount: number;
}

/** L'état d'avancement d'un projet, dit en français, avec UNE action à faire ensuite. */
export interface NextStep {
  /** « Votre pièce est prête », « Votre aménagement est prêt ». */
  title: string;
  /** Le bouton : « Ajouter des meubles », « Créer mon rendu ». */
  cta: string;
  href: string;
}

export interface StarterAction {
  id: string;
  title: string;
  copy: string;
  media: string;
  href: string;
  cta: string;
}

export interface IndividualStarter {
  /** Les quatre grandes actions, toujours dans le même ordre. */
  actions: StarterAction[];
  /** Le reste, plus discret — jamais retiré. */
  secondary: Array<{ id: string; label: string; href: string }>;
}

const NEW_PHOTO = "/projets/nouveau?type=photo";
const NEW_PLAN = "/projets/nouveau?type=plan";

/** Panneau du Studio d'un projet 3D. Sans projet 3D, on renvoie vers la création : jamais vers une
 *  liste vide ni vers une page de présentation d'outil. */
const panel = (project: IndividualProjectState | null, action: string): string =>
  project && project.hasPlan ? `/projets/${project.id}?outil=${action}` : NEW_PLAN;

export function nextStepForProject(project: IndividualProjectState): NextStep {
  const open = `/projets/${project.id}`;
  if (project.kind === "photo") {
    // Le Photo Studio n'a pas d'onglets adressables : la destination est la pièce elle-même, et le
    // libellé dit ce qui s'y fait maintenant.
    if (!project.hasPhoto) return { title: "Votre projet est créé", cta: "Ajouter la photo de ma pièce", href: open };
    if (project.proposalCount === 0) return { title: "Votre photo est prête", cta: "Transformer ma pièce", href: open };
    if (project.videoCount === 0) return { title: "Votre pièce est transformée", cta: "Créer ma vidéo", href: open };
    return { title: "Votre vidéo est prête", cta: "Continuer ma pièce", href: open };
  }
  if (!project.hasPlan) return { title: "Vos plans sont importés", cta: "Créer ma 3D", href: open };
  if (project.furnitureCount === 0) return { title: "Votre 3D est prête", cta: "Ajouter des meubles", href: `${open}?outil=add` };
  if (project.materialCount === 0) return { title: "Votre mobilier est en place", cta: "Changer le sol et les murs", href: `${open}?outil=materials` };
  if (project.renderCount === 0) return { title: "Votre aménagement est prêt", cta: "Créer mon rendu", href: `${open}?outil=render` };
  if (project.tourPointCount === 0) return { title: "Votre rendu est prêt", cta: "Créer ma visite 360°", href: `${open}?outil=tour` };
  if (project.videoCount === 0) return { title: "Votre visite est prête", cta: "Créer ma vidéo", href: `${open}?outil=render` };
  return { title: "Tout est prêt", cta: "Continuer mon projet", href: open };
}

/** Les quatre portes d'entrée du mode Particulier, plus les cinq entrées secondaires. Chaque
 *  destination dépend de ce que le compte possède DÉJÀ : sans projet, tout ramène à la création
 *  correspondante ; avec un projet 3D, les entrées ouvrent directement le bon panneau. */
export function buildIndividualStarter(projects: IndividualProjectState[]): IndividualStarter {
  const photoProject = projects.find((project) => project.kind === "photo" && project.hasPhoto) ?? null;
  const planProject = projects.find((project) => project.kind === "plan" && project.hasPlan) ?? null;

  const actions: StarterAction[] = [
    {
      id: "photo",
      title: "Transformer ma pièce",
      copy: "Une photo de votre salon, chambre ou cuisine : la pièce est redécorée, les murs restent les vôtres.",
      media: "/media/tools/salon-contemporain.webp",
      href: NEW_PHOTO,
      cta: "Partir d'une photo",
    },
    {
      id: "imagine",
      title: "Imaginer mon projet",
      copy: "Plusieurs styles et aménagements proposés côte à côte, pour choisir la direction.",
      media: "/media/tools/imagine-styles.webp",
      href: planProject ? `/projets/${planProject.id}?outil=imagine` : NEW_PHOTO,
      cta: "Voir des propositions",
    },
    {
      id: "plan",
      title: "Partir de mes plans",
      copy: "Un plan, ou tous les niveaux de la maison : votre logement devient une 3D à l'échelle.",
      media: "/media/tools/plan-2d.webp",
      href: NEW_PLAN,
      cta: "Importer un plan",
    },
    {
      id: "exterior",
      title: "Aménager l'extérieur",
      copy: "Jardin, terrasse, piscine, végétation : tout autour de la maison.",
      media: "/media/tools/piscine.webp",
      href: panel(planProject, "exterior"),
      cta: "Dessiner mon extérieur",
    },
  ];

  const secondary = [
    { id: "product", label: "Produit → Pièce", href: NEW_PHOTO },
    { id: "materials", label: "Matériaux", href: panel(planProject, "materials") },
    { id: "render", label: "Rendu photoréaliste", href: panel(planProject, "render") },
    { id: "video", label: "Vidéo", href: planProject ? `/projets/${planProject.id}?outil=render` : photoProject ? `/projets/${photoProject.id}` : NEW_PHOTO },
    { id: "tour", label: "Visite 360°", href: panel(planProject, "tour") },
  ];

  return { actions, secondary };
}
