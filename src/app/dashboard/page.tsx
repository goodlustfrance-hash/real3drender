import { AiConnectionPanel } from "@/components/ai/AiConnectionCheck";
import { getTranslations } from "@/lib/i18n/server";
import skin from "@/components/layout/WorkspaceSkin.module.css";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { WorkspaceSearch } from "@/components/workspace/WorkspaceSearch";
import { Icon } from "@/components/ui/Icon";
import { getSession } from "@/lib/auth/session";
import { getProfile } from "@/lib/auth/users";
import { accountModeDefinition, accountModeOrDefault, firstProjectCta, resolveShortcutHref } from "@/lib/auth/account-mode";
import { accountIdentity } from "@/lib/workspace/account-identity";
import { cabinetStore } from "@/lib/cabinet/cabinet-store";
import { hasCabinetIdentity } from "@/lib/cabinet/cabinet-identity";
import { catalogProductStore } from "@/lib/catalog/catalog-product-store";
import { projectStore, toProjectSummary } from "@/lib/projects/project-store";
import { sourceTypeLabel } from "@/lib/projects/project-types";
import { getAccountUsage, formatBytes } from "@/lib/account-usage";
import { STORAGE_QUOTA_BYTES } from "@/lib/quota/quota-store";
import { listUserRenders, listUserVideos } from "@/lib/workspace/recent-media";
import { INSPIRATION_STYLES } from "@/lib/workspace/inspirations";
import { getFeatureStatus } from "@/lib/feature-status";
import { SAMPLE_PROJECTS } from "@/lib/demo/sample-projects";
import { ArchitectJourney } from "@/components/workspace/ArchitectJourney";
import { IndividualStarter } from "@/components/workspace/IndividualStarter";
import { SellerJourney } from "@/components/workspace/SellerJourney";
import { DesignerJourney } from "@/components/workspace/DesignerJourney";
import { PromoterJourney } from "@/components/workspace/PromoterJourney";
import { buildArchitectJourney } from "@/lib/workspace/architect-journey";
import { buildIndividualStarter, nextStepForProject, type IndividualProjectState, type NextStep } from "@/lib/workspace/individual-journey";
import { buildSellerJourney } from "@/lib/workspace/seller-journey";
import { buildDesignerJourney, nextStepForDesignProject, projectKindLabel, type DesignerNextStep, type DesignerProjectState } from "@/lib/workspace/designer-journey";
import { buildPromoterJourney, nextStepForProgram, type PromoterNextStep, type PromoterProjectState } from "@/lib/workspace/promoter-journey";
import { analysableDocuments, documentSetReadiness } from "@/lib/projects/project-document";
import { datStore } from "@/lib/dat/dat-store";

// `Date.now()` volontairement APPELÉ ICI (fonction ordinaire, hors du corps du composant) plutôt
// que passé en paramètre depuis DashboardPage : la règle ESLint react-hooks/purity interdit un
// appel impur directement dans le corps d'un composant, même Server Component — jamais réellement
// "réconcilié" côté client, mais l'analyse statique ne fait pas cette distinction.
function formatRelativeTime(iso: string, ui: Awaited<ReturnType<typeof getTranslations>>): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return ui("à l'instant");
  if (minutes < 60) return ui("il y a {0} min", minutes);
  const hours = Math.round(minutes / 60);
  if (hours < 24) return ui("il y a {0} h", hours);
  const days = Math.round(hours / 24);
  return ui("il y a {0} j", days);
}

// Espace de travail (étape "CONSOLIDATION PRODUIT", points 4/5/6/29) : le tableau de bord
// administratif (statistiques en tête, activité en liste) laisse la place à un espace CRÉATIF,
// image-first — créer, reprendre, choisir quoi faire, explorer — les statistiques passant en fin de
// page. Toutes les données restent RÉELLES : projets du compte, rendus et vidéos effectivement
// produits, usage disque mesuré. Une carte de création n'apparaît que si sa capacité est réellement
// active (feature-status.ts), jamais une promesse.
export default async function DashboardPage() {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/dashboard");

  const projects = (await projectStore.list(user.userId)).map(toProjectSummary);
  // Plus aucune lecture de l'état de vérification ici : depuis le ticket « FINITION PRODUIT », un
  // compte non vérifié n'atteint tout simplement pas cette page (middleware + verified-gate.ts).
  // L'ancien bandeau d'avertissement, qui annonçait que « les fonctionnalités IA » restaient
  // bloquées, décrivait un état qui n'existe plus.
  const [usage, renders, videos, profile, cabinet] = await Promise.all([
    getAccountUsage(user.userId, projects.map((project) => project.id)),
    listUserRenders(user.userId, projects),
    listUserVideos(user.userId, projects),
    getProfile(user),
    cabinetStore.get(user.userId),
  ]);
  // Mode d'utilisation (ticket « INSCRIPTION + CHOIX DU MODE UTILISATEUR ») : il change l'ORDRE et
  // les TEXTES de cet espace, jamais ce à quoi le compte a droit — toutes les sections ci-dessous
  // restent affichées pour tous les modes, et /outils continue d'exposer les 34 outils.
  const mode = accountModeDefinition(profile.accountMode);
  // Identité du compte (ticket « FINITION PRODUIT ») : le nom réellement renseigné, l'organisation
  // réellement renseignée, et le MODE D'UTILISATION — jamais le rôle de sécurité, que ce module ne
  // reçoit même pas (voir account-identity.ts).
  const identity = accountIdentity({
    email: user.email,
    mode: accountModeOrDefault(profile.accountMode),
    displayName: profile.displayName,
    company: profile.company,
    companyName: profile.companyProfile?.name,
    cabinetName: cabinet.name,
  });
  const status = getFeatureStatus();
  // Première étape proposée pour ce mode (« Configurer mon cabinet », « Ajouter mon premier
  // produit ») : affichée tant qu'elle n'est PAS faite, jamais imposée et jamais répétée une fois
  // accomplie. Rien n'est demandé pendant l'inscription elle-même.
  // Produits du compte : lus UNE fois, servent à la fois à la première étape proposée et au
  // parcours vendeur ci-dessous — jamais deux lectures du même catalogue.
  const sellerProducts = mode.id === "seller" ? await catalogProductStore.listByOwner(user.userId) : [];
  const nextStepDone = mode.nextStep === null
    ? true
    : mode.id === "architecture"
      ? hasCabinetIdentity(cabinet)
      : mode.id === "seller"
        ? sellerProducts.length > 0
        : true;
  const recentProjects = projects.slice(0, 6);
  // CTA de l'état vide : ce que « créer son premier projet » veut dire pour CE mode.
  const firstCta = firstProjectCta(mode.id);

  // PARCOURS ARCHITECTE : l'ordre des six étapes, calculé sur l'état RÉEL du dossier le plus récent
  // de ce compte. Chargé uniquement pour ce mode — les autres modes ne paient pas ces lectures.
  const journey = mode.id === "architecture" ? await (async () => {
    const latest = projects.find((project) => project.sourceType !== "photo") ?? null;
    const saved = latest ? await projectStore.getForUser(latest.id, user.userId) : null;
    const documents = saved?.documents ?? [];
    const versions = latest ? await datStore.list({ userId: user.userId, projectId: latest.id }) : [];
    return buildArchitectJourney({
      projectId: latest?.id ?? null,
      projectName: latest?.name ?? null,
      documents,
      hasPlan: Boolean(saved?.plan),
      levelCount: saved?.plan?.levels.length ?? 0,
      renderCount: latest ? renders.filter((render) => render.projectId === latest.id).length : 0,
      videoCount: latest ? videos.filter((video) => video.projectId === latest.id).length : 0,
      tourPointCount: saved?.edits?.edits?.tour?.length ?? 0,
      datCount: versions.length,
      documentsReady: documents.length > 0 && documentSetReadiness(documents).ready,
    });
  })() : null;
  // PARCOURS PARTICULIER : les quatre grandes actions, et la prochaine étape de CHAQUE projet
  // récent, déduite de son contenu réel (photo transformée, meubles posés, matériaux, rendu,
  // visite, vidéo). Chargé uniquement pour ce mode — au plus six lectures de projet.
  const individual = mode.id === "individual" ? await (async () => {
    const states: IndividualProjectState[] = [];
    for (const summary of recentProjects) {
      const saved = await projectStore.getForUser(summary.id, user.userId);
      if (!saved) continue;
      const edits = saved.edits?.edits;
      states.push({
        id: saved.id,
        name: saved.name,
        kind: saved.sourceType === "photo" ? "photo" : "plan",
        hasPhoto: saved.photo !== null,
        proposalCount: saved.photoProposals.length,
        hasPlan: saved.plan !== null,
        furnitureCount: edits?.addedFurniture.length ?? 0,
        materialCount: Object.keys(edits?.wallMaterials ?? {}).length + Object.keys(edits?.roomMaterials ?? {}).length,
        exteriorCount: edits?.exterior.length ?? 0,
        renderCount: renders.filter((render) => render.projectId === saved.id).length,
        videoCount: videos.filter((video) => video.projectId === saved.id).length,
        tourPointCount: edits?.tour.length ?? 0,
      });
    }
    const nextByProject = new Map<string, NextStep>(states.map((state) => [state.id, nextStepForProject(state)]));
    return { starter: buildIndividualStarter(states), nextByProject };
  })() : null;
  // PARCOURS VENDEUR : les cinq étapes commerciales et l'UNIQUE action recommandée, calculées sur
  // le catalogue réel du compte et sur ce qu'il a déjà produit (mises en situation, visuels,
  // vidéos). Chargé uniquement pour ce mode.
  const seller = mode.id === "seller" ? await (async () => {
    let stagedCount = 0;
    let proposalCount = 0;
    let photoProjectId: string | null = null;
    let planProjectId: string | null = null;
    for (const summary of recentProjects) {
      const saved = await projectStore.getForUser(summary.id, user.userId);
      if (!saved) continue;
      if (saved.plan && !planProjectId) planProjectId = saved.id;
      if (saved.sourceType !== "photo") continue;
      if (!photoProjectId) photoProjectId = saved.id;
      proposalCount += saved.photoProposals.length;
      stagedCount += saved.photoProposals.filter((proposal) => (proposal.products?.length ?? 0) > 0 || proposal.product !== undefined).length;
    }
    const withPhoto = sellerProducts.filter((product) => Boolean(product.files.thumbnail));
    return buildSellerJourney({
      productCount: sellerProducts.length,
      productsWithPhoto: withPhoto.length,
      productsWithModel: sellerProducts.filter((product) => Boolean(product.files.model)).length,
      categoryCount: new Set(sellerProducts.map((product) => product.category)).size,
      documentedCount: sellerProducts.filter((product) => Boolean(product.manufacturer) && Boolean(product.sku) && Boolean(product.dimensions)).length,
      stagedCount,
      visualCount: proposalCount + renders.length,
      videoCount: videos.length,
      photoProjectId,
      planProjectId,
    }, withPhoto.map((product) => product.id));
  })() : null;

  // PARCOURS DESIGNER : les cinq étapes, l'action recommandée et la prochaine étape de CHAQUE
  // projet, déduites du contenu réel — versions obtenues, demandes réellement envoyées (elles
  // disent ce qui a déjà été travaillé), produits utilisés, mobilier, matières, rendus, vidéos,
  // visite. Chargé uniquement pour ce mode.
  const designer = mode.id === "design" ? await (async () => {
    const states: DesignerProjectState[] = [];
    for (const summary of recentProjects) {
      const saved = await projectStore.getForUser(summary.id, user.userId);
      if (!saved) continue;
      const edits = saved.edits?.edits;
      states.push({
        id: saved.id,
        name: saved.name,
        kind: saved.sourceType === "photo" ? "photo" : "3d",
        hasPhoto: saved.photo !== null,
        versionCount: saved.photoProposals.length,
        requests: saved.photoProposals.map((proposal) => proposal.prompt),
        versionsWithProducts: saved.photoProposals.filter((proposal) => (proposal.products?.length ?? 0) > 0 || proposal.product !== undefined).length,
        hasPlan: saved.plan !== null,
        furnitureCount: edits?.addedFurniture.length ?? 0,
        materialCount: Object.keys(edits?.wallMaterials ?? {}).length + Object.keys(edits?.roomMaterials ?? {}).length,
        renderCount: renders.filter((render) => render.projectId === saved.id).length,
        videoCount: videos.filter((video) => video.projectId === saved.id).length,
        tourPointCount: edits?.tour.length ?? 0,
      });
    }
    const scene = states.find((state) => state.kind === "3d" && state.hasPlan) ?? null;
    return {
      journey: buildDesignerJourney(states),
      nextByProject: new Map<string, DesignerNextStep>(states.map((state) => [state.id, nextStepForDesignProject(state)])),
      kindByProject: new Map<string, string>(states.map((state) => [state.id, projectKindLabel(state.kind)])),
      photoHref: states.find((state) => state.kind === "photo" && state.hasPhoto) ? `/projets/${states.find((state) => state.kind === "photo" && state.hasPhoto)!.id}` : "/projets/nouveau?type=photo",
      // Le catalogue de MATIÈRES vit dans le Studio 3D : sans scène, l'entrée mène à la création
      // d'un projet 3D — jamais à une promesse que le Photo Studio ne tient pas.
      materialsHref: scene ? `/projets/${scene.id}?outil=materials` : "/projets/nouveau?type=plan",
    };
  })() : null;

  // PARCOURS PROMOTEUR : les cinq étapes du programme et l'action recommandée, calculées sur le
  // contenu réel — documents déposés, bâtiment reconstruit, aménagement, rendus, visite, vidéo,
  // DAT. Chargé uniquement pour ce mode.
  const promoter = mode.id === "real_estate" ? await (async () => {
    const states: PromoterProjectState[] = [];
    for (const summary of recentProjects) {
      if (summary.sourceType === "photo") continue;
      const saved = await projectStore.getForUser(summary.id, user.userId);
      if (!saved) continue;
      const edits = saved.edits?.edits;
      const versions = await datStore.list({ userId: user.userId, projectId: saved.id });
      states.push({
        id: saved.id,
        name: saved.name,
        documentCount: analysableDocuments(saved.documents).length,
        hasPlan: saved.plan !== null,
        levelCount: saved.plan?.levels.length ?? 0,
        furnitureCount: edits?.addedFurniture.length ?? 0,
        materialCount: Object.keys(edits?.wallMaterials ?? {}).length + Object.keys(edits?.roomMaterials ?? {}).length,
        exteriorCount: edits?.exterior.length ?? 0,
        renderCount: renders.filter((render) => render.projectId === saved.id).length,
        videoCount: videos.filter((video) => video.projectId === saved.id).length,
        tourPointCount: edits?.tour.length ?? 0,
        datCount: versions.length,
      });
    }
    return {
      journey: buildPromoterJourney(states),
      nextByProject: new Map<string, PromoterNextStep>(states.map((state) => [state.id, nextStepForProgram(state)])),
    };
  })() : null;

  // Le tableau de bord est SIMPLIFIÉ dès qu'un parcours en donne l'ordre : les sections
  // d'exploration passent alors en second plan, sans qu'aucune ne disparaisse.
  const simplified = Boolean(journey || individual || seller || designer || promoter);

  // Vignette d'un projet = son rendu le PLUS RÉCENT, quand il en a un : une vraie image produite
  // par ce projet, jamais une illustration décorative choisie au hasard.
  const coverByProject = new Map<string, string>();
  for (const render of renders) if (!coverByProject.has(render.projectId)) coverByProject.set(render.projectId, render.url);

  // Point 8 : six entrées de création, image-first, en TÊTE de page. Les deux premières sont
  // délibérément deux fois plus larges — ce sont les deux portes d'entrée réelles du produit
  // (importer un plan / partir d'une photo), tout le reste en découle.
  const openProject = projects[0] ? `/projets/${projects[0].id}` : null;
  // LES TROIS PORTES D'ENTRÉE — celles par lesquelles un projet COMMENCE. Elles mènent chacune à un
  // parcours réellement différent : importer un plan, partir d'une photo, mettre un produit en
  // situation. Toujours affichées.
  const entryCards = [
    { id: "plan", title: "Importer un plan", copy: "Déposez votre dossier, puis vérifiez sa lecture en 3D.", href: "/projets/nouveau?type=plan", media: "/media/tools/plan-2d.webp", available: status.planStudio, feature: true },
    { id: "photo", title: "Repenser une pièce", copy: "Explorez de nouvelles ambiances à partir de votre photo.", href: "/projets/nouveau?type=photo", media: "/media/tools/salon-contemporain.webp", available: status.photoStudio, feature: true },
    // `action=product` (raccourci existant, voir PHOTO_ENTRY_POINTS) : sans lui, cette carte et
    // « Transformer une photo » menaient à la MÊME page sous deux promesses — constaté au
    // navigateur. Le raccourci ouvre Photo Studio sur l'intention « Remplacer un objet », donc
    // directement sur le choix du produit : la porte est enfin distincte de sa voisine.
    { id: "product", title: "Mettre un produit en scène", copy: "Imaginez votre mobilier dans un intérieur qui lui ressemble.", href: "/projets/nouveau?type=photo&action=product", media: "/media/tools/produit-piece-premium.webp", available: status.photoStudio, feature: false },
  ];
  // CE QUI VIENT APRÈS UN PROJET, ET QUI N'A DE SENS QU'AVEC UN PROJET (ticket « LIVRAISON
  // PRODUIT », point 2 : « pas de choix techniques avant de commencer »).
  //
  // Ces trois cartes retombaient toutes sur `openProject ?? "/projets/nouveau"`. Pour quelqu'un qui
  // n'a encore aucun projet, « Imagine », « Rendu photoréaliste » et « Vidéo » étaient donc TROIS
  // PROMESSES DIFFÉRENTES menant à la MÊME page de création — trois portes peintes sur un mur. Un
  // nouvel utilisateur voyait six entrées là où le produit n'en a que trois, et les trois qu'il
  // pouvait essayer d'abord étaient noyées.
  //
  // Elles ne sont donc proposées que lorsqu'il y a réellement un projet à reprendre — leur `href`
  // désigne alors ce projet, et la promesse est tenue. Rien n'est retiré du produit : ces trois
  // outils restent listés dans /outils et accessibles depuis le Studio de chaque projet.
  const continuationCards = [
    { id: "imagine", title: "Imagine", copy: "Plusieurs directions de style pour une pièce.", href: openProject ?? "/projets/nouveau", media: "/media/tools/imagine-styles.webp", available: status.imagine, feature: false },
    { id: "render", title: "Rendu photoréaliste", copy: "Une image finale depuis la vue de votre choix.", href: openProject ?? "/projets/nouveau", media: "/media/tools/rendu-apres.webp", available: status.renders, feature: false },
    { id: "video", title: "Vidéo", copy: "Orbit, travelling ou visite intérieure.", href: openProject ?? "/projets/nouveau", media: "/media/tools/rendu-exterieur-premium.webp", available: status.videoStudio, feature: false },
  ];
  const createCards = [...entryCards, ...(openProject ? continuationCards : [])].filter((card) => card.available);

  // "Explorer les outils", image-first (point 8) : quatre familles réelles, chacune ouvrant
  // /outils préfiltré sur cette famille — jamais une vignette décorative sans destination.
  const toolFamilies = [
    { id: "Architecture", copy: "Structure, toiture, cotes, import DXF/DWG/IFC.", media: "/media/home/professional-interior.webp" },
    { id: "Intérieur", copy: "Mobilier, matériaux, lumière, aménagement.", media: "/media/tools/interieur-loft.webp" },
    { id: "Photo", copy: "Redesign, mobilier, sol, murs, produits.", media: "/media/home/showcase-living.webp" },
    { id: "Extérieur", copy: "Jardin, terrasse, piscine, saisons.", media: "/media/tools/piscine.webp" },
  ];

  const guideCandidate = projects.find(project => project.sourceType === "plan-analysis" || project.sourceType === "room" || project.sourceType === "ifc");
  const guideSaved = guideCandidate ? await projectStore.getForUser(guideCandidate.id, user.userId) : null;
  const guideProject = guideSaved?.plan ? guideCandidate : null;
  const guideHref = guideProject ? `/projets/${guideProject.id}?guide=1` : "/decouvrir/villa-architecture?guide=1";
  const t = (fr: string, en: string) => ui.locale === "en" ? en : fr;
  const latest = recentProjects[0];
  const latestCover = latest ? coverByProject.get(latest.id) : undefined;
  const latestNext = latest ? individual?.nextByProject.get(latest.id) ?? designer?.nextByProject.get(latest.id) ?? promoter?.nextByProject.get(latest.id) : null;

  return <AppShell><div className="dashboard-premium">
    <header className="dashboard-welcome">
        <div className="ws-identity" data-testid="account-identity">
          <p className="ws-identity-name">{ui(identity.title.startsWith("Bienvenue, ") ? ui("Bienvenue, {0}", identity.title.slice(11)) : identity.title)}</p>
          <p className="ws-identity-mode">{ui(identity.modeLabel)}{identity.organisation && identity.subtitle.includes(" — ") ? ` — ${identity.organisation}` : ""}{identity.isFallback && <> · <Link href="/parametres?tab=profil" className="text-link">{ui("Ajouter mon nom")}</Link></>}</p>
        </div>
      <WorkspaceSearch projects={projects.map((project) => ({ id: project.id, name: project.name, typeLabel: sourceTypeLabel(project.sourceType) }))} />
    </header>

    <div className="dashboard-feature-grid">
      <section className="dashboard-hero" aria-labelledby="dashboard-title">
        <Image src="/media/home/premium/render-exterior.webp" alt="" fill sizes="(max-width: 700px) 100vw, (max-width: 1100px) 70vw, 800px" className="dashboard-hero-image" priority />
        <div className="dashboard-hero-shade" />
        <div className="dashboard-hero-copy">
          <p className="dashboard-kicker"><span /> {ui(" L'espace des possibles")}</p>
          <h1 id="dashboard-title">{ui("Donnez vie")}<br />{ui("à vos ")}<em>{ui("espaces.")}</em></h1>
          <p>{ui("Un plan, une photo, une idée.")}<br />{ui("Votre prochain projet commence ici.")}</p>
          <Link href="#demarrer" className="button dashboard-hero-cta">{ui("À vous de créer ")}<Icon name="arrow-right" size={18} /></Link>
        </div>
        <span className="dashboard-image-caption">{ui("Inspiration · Architecture & lumière")}</span>
      </section>

      <section className="dashboard-resume" aria-labelledby="resume-title">
        <p className="dashboard-kicker"><Icon name={latest ? "projects" : "sparkle"} size={16} /> {ui(latest ? "Reprendre le fil" : "Bienvenue dans votre studio")}</p>
        <div className={`dashboard-resume-visual${latestCover ? " has-cover" : ""}`}>
          {latestCover ? <Image src={latestCover} alt={ui("Dernier rendu de votre projet")} fill sizes="350px" style={{ objectFit: "cover" }} unoptimized /> : <span className="dashboard-project-symbol"><Icon name={latest?.sourceType === "photo" ? "photo" : "plan"} size={58} /></span>}
          <span className="dashboard-resume-type">{ui(latest ? sourceTypeLabel(latest.sourceType) : "Un premier pas, plein d’idées")}</span>
        </div>
        <h2 id="resume-title">{ui(latest?.name ?? "Et si on commençait ?")}</h2>
        <p className="dashboard-resume-note">{ui(latest ? ui("Modifié {0}", formatRelativeTime(latest.updatedAt, ui)) : "Choisissez un point de départ. Vous pourrez avancer à votre rythme.")}</p>
        <Link className="dashboard-resume-link" href={latest ? latestNext?.href ?? `/projets/${latest.id}` : firstCta.href}>{ui(latest ? latestNext?.cta ?? "Ouvrir mon projet" : firstCta.label)}<Icon name="arrow-right" size={17} /></Link>
      </section>
    </div>

    <section className={skin.learn} aria-label={t("Apprendre à utiliser le Studio", "Learn to use Studio")}>
      <span className={skin.learnIcon}><Icon name="help" size={25} /></span>
      <div><h2>{t("Les bons gestes, au bon moment.", "The right steps, at the right time.")}</h2><p>{t("Portes, fenêtres, pièces, matières et rendus : le tutoriel vous montre où cliquer dans la 3D.", "Doors, windows, rooms, materials and renders: the guide shows you where to click in 3D.")}</p></div>
      <Link href={guideHref}>{t(guideProject ? "Me guider dans mon projet" : "Essayer avec un exemple", guideProject ? "Guide me in my project" : "Try it with an example")}<Icon name="arrow-right" size={17} /></Link>
    </section>

    <section className="dashboard-start" id="demarrer" aria-labelledby="start-title">
      <div className="subhead"><div><p className="dashboard-section-kicker">{ui("À vous de jouer")}</p><h2 id="start-title">{ui("Quel est votre point de départ ?")}</h2></div><span className="dashboard-section-note">{ui("Choisissez, déposez, explorez.")}</span></div>
      <div className="dashboard-start-grid">
        {entryCards.filter((card) => card.available).map((card, index) => <Link key={card.id} href={card.href} className={`dashboard-start-card is-${card.id}`}>
          <span className="dashboard-start-visual">
            <Image src={card.media} alt="" fill sizes="(max-width: 700px) 100vw, (max-width: 1100px) 45vw, 380px" style={{ objectFit: "cover" }} />
            <span className="dashboard-start-tag"><Icon name={card.id === "plan" ? "plan" : card.id === "photo" ? "photo" : "product"} size={14} />{ui(card.id === "plan" ? "Plan 2D → 3D" : card.id === "photo" ? "Photo → Ambiance" : "Produit → Intérieur")}</span>
          </span>
          <span className="dashboard-start-body"><span className="dashboard-start-number">0{index + 1}</span><strong>{ui(card.title)}</strong><small>{ui(card.copy)}</small><span className="dashboard-start-arrow" aria-hidden="true"><Icon name="arrow-right" size={19} /></span></span>
        </Link>)}
      </div>
    </section>

    {simplified && <details className="dashboard-guide">
      <summary><span className="dashboard-guide-icon"><Icon name="layers" size={20} /></span><span><strong>{ui("Un guide pour chaque étape")}</strong><small>{ui("Votre parcours ")}{ui(mode.label).toLowerCase()}{ui(", du premier document au résultat.")}</small></span><span className="dashboard-guide-toggle"><span>{ui("Voir mon parcours")}</span><Icon name="plus" size={18} /></span></summary>
    {journey && <ArchitectJourney journey={journey} />}
    {individual && <IndividualStarter starter={individual.starter} />}
    {seller && <SellerJourney journey={seller} />}
    {designer && <DesignerJourney journey={designer.journey} photoHref={designer.photoHref} materialsHref={designer.materialsHref} />}
    {promoter && <PromoterJourney journey={promoter.journey} />}

    {/* La première étape du mode n'est plus affichée quand le parcours vendeur porte DÉJÀ la même
       action recommandée : deux fois « Ajouter mon premier produit » à deux endroits, c'est une
       hésitation, pas une insistance. */}
    {mode.nextStep && !nextStepDone && !seller && (
      <Link href={mode.nextStep.href} className="card mode-next-step" data-next-step={mode.id}>
        <div>
          <p className="eyebrow">{ui("Pour aller plus loin")}</p>
          <h2>{ui(mode.nextStep.label)}</h2>
          <p>{ui(mode.nextStep.copy)}</p>
        </div>
        <span className="mode-next-step-cta" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
      </Link>
    )}
    </details>}


    {/* 2. MES PROJETS — UNIQUEMENT les projets de ce compte (ticket « MES PROJETS ≠ PROJETS DÉMO »).
       Les projets démo vivaient ici, mêlés aux vrais : sur un compte neuf, les seules vignettes
       visibles étaient donc des démonstrations, et « Projets récents » mentait sur son contenu.
       Ils ont désormais leur propre section, plus bas, et ne peuvent plus être confondus. */}
    <AiConnectionPanel />
    <section className="workspace-section" data-testid="my-projects">
      <div className="subhead"><div><p className="dashboard-section-kicker">{ui("Votre collection")}</p><h2>{ui("Mes projets ")}<span className="dashboard-count">{projects.length}</span></h2></div>{recentProjects.length > 0 && <Link href="/projets" className="text-link">{ui("Tous mes projets ")}<Icon name="arrow-right" size={15} /></Link>}</div>
      {recentProjects.length > 0
        ? <div className="recent-grid">
          {recentProjects.map((project) => {
            const cover = coverByProject.get(project.id);
            // Mode Particulier : la carte porte la PROCHAINE ÉTAPE et un seul bouton, et ouvre
            // directement l'écran où cette étape se fait — jamais une liste intermédiaire.
            const next = individual?.nextByProject.get(project.id) ?? designer?.nextByProject.get(project.id) ?? promoter?.nextByProject.get(project.id) ?? null;
            // Mode Designer : la carte DIT la nature du projet — une pièce photo et une scène 3D
            // n'ont ni les mêmes possibilités ni les mêmes promesses.
            const kindLabel = designer?.kindByProject.get(project.id) ?? null;
            return <Link key={project.id} href={next?.href ?? `/projets/${project.id}`} className="recent-card" data-next-step={next ? "1" : undefined}>
              <span className="recent-card-visual">
                {cover
                  ? <Image src={cover} alt="" fill sizes="(max-width: 900px) 50vw, 300px" style={{ objectFit: "cover" }} unoptimized />
                  : <span className="recent-card-placeholder" aria-hidden="true"><Icon name={project.sourceType === "photo" ? "photo" : "plan"} size={30} /></span>}
              </span>
              <span className="recent-card-body">
                <small className="recent-card-type">{ui(kindLabel ?? (next ? "Prochaine étape" : sourceTypeLabel(project.sourceType)))}</small>
                <strong>{project.name}</strong>
                <small>{ui(next ? next.title : formatRelativeTime(project.updatedAt, ui))}</small>
                <span className="recent-card-cta">{ui(next ? `${next.cta} →` : "Reprendre →")}</span>
              </span>
            </Link>;
          })}
        </div>
        : <div className="projects-empty" data-testid="projects-empty">
          <span className="projects-empty-visual" aria-hidden="true"><Image src={mode.image} alt="" fill sizes="(max-width: 900px) 100vw, 420px" style={{ objectFit: "cover" }} /></span>
          <div className="projects-empty-body">
            <h3>{ui("Créez votre premier projet")}</h3>
            <p>{ui(mode.heroSubtitle)}</p>
            <Link href={firstCta.href} className="button button-primary button-lg" data-testid="projects-empty-cta">{ui(firstCta.label)} ↗</Link>
            <small>{ui("Ou découvrez le produit sur un exemple de projet, plus bas — il ne rejoindra vos projets que si vous le dupliquez.")}</small>
          </div>
        </div>}
    </section>

    <details className="dashboard-explore">
      <summary><span><strong>{ui("Explorer tout le studio")}</strong><small>{ui("Vos raccourcis, les outils et les possibilités de création.")}</small></span><Icon name="plus" size={21} /></summary>
    <section className="workspace-section mode-shortcuts-section" data-account-mode={mode.id}>
      <div className="subhead"><h2>{ui(simplified ? "Accès directs" : mode.shortcutsTitle)}</h2><Link href="/parametres" className="text-link">{ui("Changer de mode ↗")}</Link></div>
      <div className="mode-shortcut-grid">
        {mode.shortcuts.map((shortcut) => (
          <Link key={shortcut.id} href={resolveShortcutHref(shortcut, projects[0]?.id ?? null)} className="mode-shortcut" data-shortcut={shortcut.id}>
            <span className="mode-shortcut-visual"><Image src={shortcut.media} alt="" fill sizes="(max-width: 900px) 45vw, 220px" style={{ objectFit: "cover" }} /></span>
            <span className="mode-shortcut-body"><strong>{ui(shortcut.label)}</strong><small>{ui(shortcut.copy)}</small></span>
          </Link>
        ))}
      </div>
    </section>

    <div className="create-grid">
      {createCards.filter((card) => !entryCards.some((entry) => entry.id === card.id)).map((card) => (
        <Link key={card.id} href={card.href} className={`create-card${card.feature ? " is-feature" : ""}`}>
          <Image src={card.media} alt="" fill sizes="(max-width: 700px) 100vw, 380px" className="create-card-image" />
          <span className="create-card-overlay" aria-hidden="true" />
          <span className="create-card-body">
            <strong>{ui(card.title)}</strong>
            <small>{ui(card.copy)}</small>
            <span className="create-card-cta" aria-hidden="true"><Icon name="arrow-right" size={16} /></span>
          </span>
        </Link>
      ))}
    </div>

    {/* 3. EXPLORER LES OUTILS — image-first (point 8). Chaque famille ouvre /outils préfiltré. */}
    <section className={`workspace-section${simplified ? " is-secondary" : ""}`}>
      <div className="subhead"><h2>{ui("Explorer les outils")}</h2><Link href="/outils" className="text-link">{ui("Tous les outils ↗")}</Link></div>
      <div className="tool-family-grid">
        {toolFamilies.map((family) => (
          <Link key={family.id} href={`/outils?famille=${encodeURIComponent(family.id)}`} className="tool-family-card">
            <Image src={family.media} alt="" fill sizes="(max-width: 900px) 50vw, 25vw" style={{ objectFit: "cover" }} />
            <span className="tool-family-overlay" aria-hidden="true" />
            <span className="tool-family-body"><strong>{family.id}</strong><small>{ui(family.copy)}</small></span>
          </Link>
        ))}
      </div>
    </section>
    </details>

    {/* 4. INSPIRATIONS — grande galerie (point 8). Chaque tuile ouvre Photo Studio avec le style
       DÉJÀ coché : un point de départ réel, jamais une image décorative. */}
    <section className={`workspace-section${simplified ? " is-secondary" : ""}`}>
      <div className="subhead"><div><p className="dashboard-section-kicker">{ui("Le plein d’idées")}</p><h2>{ui("Trouvez votre ambiance")}</h2></div><Link href="/inspirations" className="text-link">{ui("Toutes les inspirations ")}<Icon name="arrow-right" size={15} /></Link></div>
      <div className="inspiration-gallery">
        {INSPIRATION_STYLES.slice(0, 4).map((style) => (
          <Link key={style.id} href={`/projets/nouveau?type=photo&style=${encodeURIComponent(style.label)}`} className="inspiration-tile">
            <Image src={style.image} alt="" fill sizes="(max-width: 900px) 50vw, 320px" className="inspiration-tile-photo" />
            <strong>{ui(style.label)}</strong>
            <small>{ui(style.description)}</small>
            <span className="inspiration-tile-cta">{ui("Démarrer →")}</span>
          </Link>
        ))}
      </div>
    </section>

    {/* 4 bis. DÉCOUVRIR AVEC UN PROJET DÉMO — des modèles complets, ouvrables dans le Studio RÉEL.
       Ils n'appartiennent à personne : aucun n'est compté dans les statistiques du compte, aucun
       n'apparaît dans « Mes projets », et rien de ce qui y est modifié n'est enregistré. Pour
       travailler dessus, « Dupliquer dans mes projets » en crée une vraie copie personnelle. */}
    <section className="workspace-section" data-testid="demo-projects">
      <div className="subhead"><h2>{ui("Découvrir avec un exemple")}</h2><span className="page-description" style={{ margin: 0 }}>{ui("Ils ne comptent pas dans vos projets.")}</span></div>
      <div className="sample-grid">
        {SAMPLE_PROJECTS.map((sample) => (
          <Link key={sample.slug} href={`/decouvrir/${sample.slug}`} className="sample-card" data-sample={sample.slug}>
            <span className="sample-card-visual">
              {/* `loading="eager"` : ces trois vignettes sont la seule chose qui donne envie d'ouvrir une
                  démo — observé en production, la troisième restait un rectangle vide en chargement différé. */}
              <Image src={sample.cover} alt="" fill sizes="(max-width: 900px) 100vw, 340px" style={{ objectFit: "cover" }} loading="eager" />
            </span>
            <span className="sample-card-body">
              <strong>{ui(sample.title)}</strong>
              <small>{ui(sample.copy)}</small>
              <span className="sample-card-cta">{ui("Ouvrir le projet →")}</span>
            </span>
          </Link>
        ))}
      </div>
    </section>

    {/* 5. RENDUS & VIDÉOS RÉCENTS — ce que le compte a réellement produit. */}
    {(renders.length > 0 || videos.length > 0) && (
      <section className="workspace-section">
        <div className="subhead"><h2>{ui("Vos dernières créations")}</h2><Link href="/rendus" className="text-link">{ui("Tous les rendus ↗")}</Link></div>
        <div className="recent-grid">
          {renders.slice(0, 4).map((render) => (
            <Link key={render.id} href={`/projets/${render.projectId}`} className="recent-card">
              <span className="recent-card-visual"><Image src={render.url} alt="" fill sizes="(max-width: 900px) 50vw, 300px" style={{ objectFit: "cover" }} unoptimized /></span>
              <span className="recent-card-body"><small className="recent-card-type">{ui("Rendu")}</small><strong>{render.projectName}</strong><small>{ui(formatRelativeTime(render.createdAt, ui))}</small></span>
            </Link>
          ))}
          {videos.slice(0, 2).map((video) => (
            <Link key={video.id} href={`/projets/${video.projectId}`} className="recent-card">
              <span className="recent-card-visual"><video src={video.url} muted playsInline preload="metadata" /></span>
              <span className="recent-card-body"><small className="recent-card-type">{ui("Vidéo")}</small><strong>{video.projectName}</strong><small>{ui(formatRelativeTime(video.createdAt, ui))}</small></span>
            </Link>
          ))}
        </div>
      </section>
    )}

    {/* 6. STATISTIQUES — volontairement en fin de page (point 6 : "les statistiques deviennent
       secondaires"). Une carte n'est cliquable que si elle ouvre réellement une vue. */}
    <section className="workspace-section">
      <div className="subhead"><h2>{ui("Votre compte")}</h2><span className="page-description" style={{ margin: 0 }}>{user.email}</span></div>
      <div className="stats-grid">
        <Link href="/projets" className="card stat-card stat-card-link"><p>{ui("Projets")}</p><strong className="stat-value">{ui(String(projects.length).padStart(2, "0"))}</strong><div className="stat-foot"><span>{ui(projects.length === 0 ? "Aucun projet pour l'instant" : "au total")}</span><span>→</span></div></Link>
        <Link href="/rendus" className="card stat-card stat-card-link"><p>{ui("Rendus & vidéos générés")}</p><strong className="stat-value">{usage.renderCount + usage.videoCount}</strong><div className="stat-foot"><span>{usage.renderCount} {ui(" rendu")}{ui(usage.renderCount > 1 ? "s" : "")} · {usage.videoCount} {ui(" vidéo")}{ui(usage.videoCount > 1 ? "s" : "")}</span><span>→</span></div></Link>
        <Link href="/parametres" className="card stat-card stat-card-link"><p>{ui("Espace utilisé")}</p><strong className="stat-value">{ui(formatBytes(usage.bytesUsed))}</strong><div className="stat-foot"><span>{ui("sur ")}{ui(formatBytes(STORAGE_QUOTA_BYTES))}</span><span>→</span></div></Link>
      </div>
    </section>
  </div></AppShell>;
}
