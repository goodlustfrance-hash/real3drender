// PARCOURS PROMOTEUR / IMMOBILIER (ticket « PARCOURS PROMOTEUR / IMMOBILIER »).
//
// Même principe que les parcours architecte, particulier, vendeur et designer : aucun moteur n'est
// créé ici. Ce module ORDONNE ce qui existe — l'import multi-documents (PDF, images, DXF, DWG,
// IFC), la reconstruction du bâtiment, les matières et les extérieurs, les rendus, la vidéo, la
// visite 360°, le DAT — et calcule l'unique action recommandée à partir du contenu RÉEL du
// programme le plus récent.
//
// Vocabulaire commercial immobilier : programme, lot, logement, intérieur, extérieur, rendu
// commercial, visite virtuelle, vidéo. Jamais un nom de moteur ni un terme interne.

export type PromoterStepState = "done" | "current" | "todo";

export interface PromoterStep {
  id: "importer" | "batir" | "valoriser" | "supports" | "presenter";
  index: number;
  title: string;
  copy: string;
  media: string;
  href: string;
  cta: string;
  state: PromoterStepState;
  /** Ce que le programme contient déjà — un compte, jamais une promesse. */
  detail?: string;
}

/** L'état RÉEL d'un programme du compte. */
export interface PromoterProjectState {
  id: string;
  name: string;
  /** Documents du dossier (niveaux, coupes, façades) déjà déposés. */
  documentCount: number;
  hasPlan: boolean;
  levelCount: number;
  furnitureCount: number;
  materialCount: number;
  exteriorCount: number;
  renderCount: number;
  videoCount: number;
  tourPointCount: number;
  datCount: number;
}

export interface PromoterNextStep { title: string; cta: string; href: string }

/** Ce que le programme a DÉJÀ produit et que l'on peut montrer à un client. Vide tant que rien
 *  n'existe : aucun lien n'est affiché vers une liste vide, et rien ne ressemble à un partage
 *  public — il n'en existe pas. */
export interface PromoterDeliverable { id: string; label: string; href: string; count: number }

export interface PromoterJourney {
  steps: PromoterStep[];
  next: { label: string; href: string; copy: string };
  summary: string | null;
  /** Accès rapides du mode : import multi-plans, DWG, IFC, rendus, paysages, visite, vidéo, DAT. */
  quickAccess: Array<{ id: string; label: string; href: string }>;
  deliverables: PromoterDeliverable[];
}

const NEW_PROGRAM = "/projets/nouveau?type=plan";

const plural = (count: number, one: string, many = `${one}s`): string => `${count} ${count > 1 ? many : one}`;

/** La prochaine étape d'UN programme, dite avec les mots d'un promoteur. */
export function nextStepForProgram(project: PromoterProjectState): PromoterNextStep {
  const open = `/projets/${project.id}`;
  if (!project.hasPlan) return { title: "Plans reçus", cta: "Créer le bâtiment 3D", href: open };
  if (project.materialCount === 0 && project.furnitureCount === 0 && project.exteriorCount === 0) {
    return { title: "3D créée", cta: "Choisir les matériaux", href: `${open}?outil=materials` };
  }
  if (project.renderCount === 0) return { title: "Projet aménagé", cta: "Générer les rendus", href: `${open}?outil=render` };
  if (project.tourPointCount === 0 && project.videoCount === 0) {
    return { title: "Rendus disponibles", cta: "Préparer la présentation client", href: `${open}?outil=tour` };
  }
  if (project.datCount === 0) return { title: "Présentation prête", cta: "Générer le DAT", href: "/cabinet" };
  return { title: "Programme complet", cta: "Ouvrir le programme", href: open };
}

export function buildPromoterJourney(projects: PromoterProjectState[]): PromoterJourney {
  // Le programme de référence : le plus récent qui porte déjà quelque chose (le tableau de bord
  // fournit les projets du plus récent au plus ancien).
  const program = projects[0] ?? null;
  const built = projects.find((project) => project.hasPlan) ?? null;
  const open = program ? `/projets/${program.id}` : NEW_PROGRAM;
  const panel = (action: string): string => (built ? `/projets/${built.id}?outil=${action}` : NEW_PROGRAM);

  const totals = projects.reduce(
    (sum, project) => ({
      documents: sum.documents + project.documentCount,
      renders: sum.renders + project.renderCount,
      videos: sum.videos + project.videoCount,
      tour: sum.tour + project.tourPointCount,
      dat: sum.dat + project.datCount,
      levels: sum.levels + project.levelCount,
    }),
    { documents: 0, renders: 0, videos: 0, tour: 0, dat: 0, levels: 0 },
  );
  const valorised = projects.some((project) => project.materialCount > 0 || project.furnitureCount > 0 || project.exteriorCount > 0);

  const done = {
    importer: totals.documents > 0 || built !== null,
    batir: built !== null,
    valoriser: valorised,
    supports: totals.renders > 0,
    presenter: totals.videos > 0 || totals.tour > 0 || totals.dat > 0,
  };

  const definitions: Array<Omit<PromoterStep, "index" | "state">> = [
    {
      id: "importer",
      title: "Importer mon programme",
      copy: "Plans PDF, images, DXF, DWG ou IFC — niveaux, coupes et façades dans un seul projet.",
      media: "/media/tools/plan-2d.webp",
      href: NEW_PROGRAM,
      cta: program ? "Ajouter des plans" : "Importer mon programme",
      ...(totals.documents > 0 ? { detail: plural(totals.documents, "document") } : {}),
    },
    {
      id: "batir",
      title: "Créer les logements en 3D",
      copy: "Les niveaux s'empilent en un bâtiment à l'échelle : lots, logements et extérieurs.",
      media: "/media/tools/plan-vers-3d.webp",
      href: program ? open : NEW_PROGRAM,
      cta: built ? "Ouvrir le bâtiment" : "Créer la 3D",
      ...(totals.levels > 0 ? { detail: plural(totals.levels, "niveau", "niveaux") } : {}),
    },
    {
      id: "valoriser",
      title: "Valoriser le projet",
      copy: "Matériaux, mobilier, lumière, jardins, piscine et terrasses.",
      media: "/media/tools/materiaux-premium.webp",
      href: panel("materials"),
      cta: "Aménager et valoriser",
    },
    {
      id: "supports",
      title: "Créer les supports commerciaux",
      copy: "Rendus intérieurs et extérieurs, plusieurs vues, images à télécharger.",
      media: "/media/tools/rendu-exterieur-premium.webp",
      href: panel("render"),
      cta: "Créer mes rendus",
      ...(totals.renders > 0 ? { detail: plural(totals.renders, "rendu") } : {}),
    },
    {
      id: "presenter",
      title: "Présenter aux clients",
      copy: "Visite virtuelle 360°, vidéo, et le dossier technique si le projet le demande.",
      media: "/media/tools/interieur.webp",
      href: panel("tour"),
      cta: "Créer une visite 360° ou une vidéo",
      ...(done.presenter
        ? { detail: [totals.tour > 0 ? plural(totals.tour, "point de visite", "points de visite") : null, totals.videos > 0 ? plural(totals.videos, "vidéo") : null, totals.dat > 0 ? plural(totals.dat, "DAT", "DAT") : null].filter(Boolean).join(" · ") }
        : {}),
    },
  ];

  const currentIndex = definitions.findIndex((definition) => !done[definition.id]);
  const steps: PromoterStep[] = definitions.map((definition, index) => ({
    ...definition,
    index: index + 1,
    state: done[definition.id] ? "done" : index === currentIndex ? "current" : "todo",
  }));
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];

  // Accès rapides : les entrées que le ticket demande, chacune vers un écran RÉEL. Sans bâtiment
  // reconstruit, elles ramènent à l'import — jamais vers une liste vide ou une page de présentation.
  // « DWG » et « IFC » ouvrent l'écran d'import, qui affiche le statut réel de chaque format sur ce
  // serveur : c'est là, et nulle part ailleurs, que la question « puis-je importer ce fichier ? »
  // trouve une réponse honnête.
  const quickAccess = [
    { id: "multi-plans", label: "Import multi-plans", href: NEW_PROGRAM },
    { id: "dwg", label: "DWG", href: NEW_PROGRAM },
    { id: "ifc", label: "IFC", href: NEW_PROGRAM },
    // Les vues intérieures comme extérieures se choisissent DANS le panneau Rendu (groupes
    // « Intérieur », « Façades », « Extérieur ») : les deux entrées y mènent, c'est le même écran.
    { id: "render-interior", label: "Rendu intérieur", href: panel("render") },
    { id: "render-exterior", label: "Rendu extérieur", href: panel("render") },
    { id: "landscape", label: "Paysages", href: panel("exterior") },
    { id: "tour", label: "Visite 360°", href: panel("tour") },
    { id: "video", label: "Vidéo", href: panel("render") },
    { id: "dat", label: "DAT", href: built ? "/cabinet" : NEW_PROGRAM },
  ];

  // Ce qui EXISTE déjà et peut être montré : jamais une entrée vers une liste vide, et aucun
  // « partage public », qui n'existe pas dans le produit.
  const deliverables: PromoterDeliverable[] = [
    ...(totals.renders > 0 ? [{ id: "renders", label: plural(totals.renders, "rendu"), href: "/rendus", count: totals.renders }] : []),
    ...(totals.videos > 0 ? [{ id: "videos", label: plural(totals.videos, "vidéo"), href: "/videos", count: totals.videos }] : []),
    ...(totals.tour > 0 && built ? [{ id: "tour", label: plural(totals.tour, "point de visite", "points de visite"), href: `/projets/${built.id}?outil=tour`, count: totals.tour }] : []),
    ...(totals.dat > 0 ? [{ id: "dat", label: plural(totals.dat, "DAT", "DAT"), href: "/cabinet", count: totals.dat }] : []),
  ];

  // La recommandation suit le programme réel quand il en existe un : c'est SON étape suivante.
  const next = program
    ? { label: nextStepForProgram(program).cta, href: nextStepForProgram(program).href, copy: nextStepForProgram(program).title }
    : { label: current.cta, href: current.href, copy: current.copy };

  const summary = program
    ? [program.name, totals.levels > 0 ? plural(totals.levels, "niveau", "niveaux") : plural(totals.documents, "document"), totals.renders > 0 ? plural(totals.renders, "rendu") : null].filter(Boolean).join(" · ")
    : null;

  return { steps, next, summary, quickAccess, deliverables };
}
