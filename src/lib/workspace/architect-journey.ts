// PARCOURS ARCHITECTE (ticket « PARCOURS ARCHITECTE SIMPLE ET LUDIQUE »).
//
// Le produit sait déjà tout faire ; ce qui manquait, c'est l'ORDRE. Un architecte qui découvre
// Real3DRender arrivait sur vingt-quatre vignettes équivalentes : rien ne disait par quoi commencer,
// ni que le DAT vient après la 3D, ni que « Rendu photoréaliste » ouvre une liste vide tant qu'aucun
// projet n'existe.
//
// Ce module est PUR : il ne crée aucune capacité, il ORDONNE celles qui existent. Il prend l'état
// RÉEL du dossier le plus récent (documents déposés, plan reconstruit, rendus, vidéos, points de
// visite, DAT générés) et renvoie six étapes, chacune avec sa destination réelle et son état. Rien
// n'est coché sans preuve : une étape est « faite » parce que la donnée existe, jamais parce que
// l'utilisateur est passé par là.
import { DOCUMENT_TYPE_LABELS, type ProjectDocument } from "../projects/project-document.ts";
import { levelDisplayName } from "../projects/multi-level-plan.ts";

export type JourneyState = "done" | "current" | "todo";

export interface JourneyStep {
  id: "creer" | "verifier" | "batir" | "modifier" | "presenter" | "documenter";
  /** Numéro affiché : l'ordre EST l'information principale de cet écran. */
  index: number;
  title: string;
  /** Une ligne, pas un paragraphe. */
  copy: string;
  media: string;
  href: string;
  cta: string;
  state: JourneyState;
  /** Ce que le projet contient déjà pour cette étape — jamais une promesse, toujours un compte. */
  detail?: string;
}

export interface ArchitectProjectState {
  projectId: string | null;
  projectName: string | null;
  documents: ProjectDocument[];
  hasPlan: boolean;
  levelCount: number;
  renderCount: number;
  videoCount: number;
  tourPointCount: number;
  datCount: number;
  /** Le dossier est-il prêt à être reconstruit (classement tranché) ? */
  documentsReady: boolean;
}

export interface ArchitectJourney {
  steps: JourneyStep[];
  /** L'action recommandée MAINTENANT : c'est le gros bouton de la page. */
  next: { label: string; href: string; copy: string };
  /** Résumé du dossier — « Votre dossier contient 5 documents ». */
  summary: string | null;
  /** Une puce par document classé : « RDC ✓ », « Coupe ✓ ». */
  chips: Array<{ label: string; confirmed: boolean }>;
}

const NEW_PROJECT = "/projets/nouveau?type=plan";

/** Le libellé court d'un document, tel qu'un architecte le nommerait. */
export function documentChipLabel(document: ProjectDocument): string {
  if ((document.type === "floor_plan" || document.type === "roof_plan") && document.level !== null) {
    return levelDisplayName(document.level);
  }
  return DOCUMENT_TYPE_LABELS[document.type];
}

export function buildArchitectJourney(state: ArchitectProjectState): ArchitectJourney {
  const analysable = state.documents.filter((document) => document.isViewSource !== true);
  const hasDocuments = analysable.length > 0;
  const project = state.projectId;
  // Destinations RÉELLES, vérifiées une par une : la page projet porte le dossier et le bouton de
  // reconstruction tant qu'il n'y a pas de plan ; une fois la 3D créée, `?outil=` ouvre le Studio
  // DIRECTEMENT sur le bon panneau ; le DAT se produit dans « Cabinet d'architecture », qui
  // présélectionne le projet. Aucune de ces étapes ne renvoie vers une liste vide.
  const studio = project ? `/projets/${project}` : NEW_PROJECT;
  const panel = (action: string) => (project && state.hasPlan ? `${studio}?outil=${action}` : studio);

  // Chaque étape est « faite » sur PREUVE : des documents déposés, un plan reconstruit, un rendu
  // réellement produit… La première étape non faite devient l'étape courante.
  const done = {
    creer: Boolean(project),
    verifier: hasDocuments && state.documentsReady,
    batir: state.hasPlan,
    // « Modifier » n'a pas de fin : elle est marquée faite dès que la 3D existe, parce que c'est
    // alors possible — l'étape reste toujours ouverte.
    modifier: state.hasPlan,
    presenter: state.renderCount > 0 || state.videoCount > 0 || state.tourPointCount > 0,
    documenter: state.datCount > 0,
  };

  const plural = (count: number, one: string, many = `${one}s`) => `${count} ${count > 1 ? many : one}`;
  const definitions: Array<Omit<JourneyStep, "index" | "state">> = [
    {
      id: "creer",
      title: "Créer mon projet",
      copy: "Déposez vos plans, coupes et façades — PDF, images, DXF, DWG ou IFC.",
      media: "/media/tools/plan-2d.webp",
      href: NEW_PROJECT,
      cta: project ? "Ajouter des documents" : "Créer mon projet",
      ...(hasDocuments ? { detail: plural(analysable.length, "document déposé", "documents déposés") } : {}),
    },
    {
      id: "verifier",
      title: "Vérifier mon dossier",
      copy: "RDC, étages, toiture, coupes, façades : corrigez un classement en un clic.",
      media: "/media/home/professional-interior.webp",
      href: project ? panel("sources") : NEW_PROJECT,
      cta: "Vérifier le classement",
      ...(hasDocuments ? { detail: state.documentsReady ? "Classement confirmé" : "Un rôle reste à confirmer" } : {}),
    },
    {
      id: "batir",
      title: "Créer la 3D",
      copy: "Vos niveaux sont empilés en un seul bâtiment, à l'échelle.",
      media: "/media/tools/rendu-exterieur-premium.webp",
      href: project ? studio : NEW_PROJECT,
      cta: state.hasPlan ? "Ouvrir le bâtiment" : "Créer mon bâtiment 3D",
      ...(state.levelCount > 0 ? { detail: plural(state.levelCount, "niveau", "niveaux") } : {}),
    },
    {
      id: "modifier",
      title: "Modifier mon projet",
      copy: "Étages, murs, ouvertures, toiture, matériaux, mobilier, jardin et lumière.",
      media: "/media/tools/interieur-loft.webp",
      href: panel("structure"),
      cta: "Continuer dans le Studio",
    },
    {
      id: "presenter",
      title: "Présenter",
      copy: "Rendu photoréaliste, vidéo et visite 360° depuis votre bâtiment.",
      media: "/media/tools/rendu-apres.webp",
      href: state.renderCount > 0 ? panel("tour") : panel("render"),
      cta: state.renderCount > 0 ? "Créer une visite ou une vidéo" : "Créer un rendu photoréaliste",
      ...(done.presenter
        ? { detail: [state.renderCount > 0 ? plural(state.renderCount, "rendu") : null, state.videoCount > 0 ? plural(state.videoCount, "vidéo") : null, state.tourPointCount > 0 ? plural(state.tourPointCount, "point de visite") : null].filter(Boolean).join(" · ") }
        : {}),
    },
    {
      id: "documenter",
      title: "Documenter",
      copy: "Le dossier technique en PDF : plans, coupes, façades, surfaces.",
      media: "/media/home/showcase-render.webp",
      href: state.hasPlan ? "/cabinet" : studio,
      cta: "Générer le DAT",
      ...(state.datCount > 0 ? { detail: plural(state.datCount, "version générée", "versions générées") } : {}),
    },
  ];

  // L'étape COURANTE est la première non faite : c'est elle qui porte la recommandation.
  const currentIndex = definitions.findIndex((definition) => !done[definition.id]);
  const steps: JourneyStep[] = definitions.map((definition, index) => ({
    ...definition,
    index: index + 1,
    state: done[definition.id] ? "done" : index === currentIndex ? "current" : "todo",
  }));
  const current = steps[currentIndex === -1 ? steps.length - 1 : currentIndex];

  const chips = analysable
    .slice()
    .sort((first, second) => first.order - second.order)
    .map((document) => ({ label: documentChipLabel(document), confirmed: document.confirmedByUser || document.confidence >= 0.8 }));

  return {
    steps,
    next: { label: current.cta, href: current.href, copy: current.copy },
    summary: hasDocuments && state.projectName
      ? `${state.projectName} — ${plural(analysable.length, "document", "documents")}`
      : null,
    chips,
  };
}
