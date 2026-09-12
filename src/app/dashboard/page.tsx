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
function formatRelativeTime(iso: string): string {
  const diffMs = Date.now() - new Date(iso).getTime();
  const minutes = Math.round(diffMs / 60_000);
  if (minutes < 1) return "à l'instant";
  if (minutes < 60) return `il y a ${minutes} min`;
  const hours = Math.round(minutes / 60);
  if (hours < 24) return `il y a ${hours} h`;
  const days = Math.round(hours / 24);
  return `il y a ${days} j`;
}

// Espace de travail (étape "CONSOLIDATION PRODUIT", points 4/5/6/29) : le tableau de bord
// administratif (statistiques en tête, activité en liste) laisse la place à un espace CRÉATIF,
// image-first — créer, reprendre, choisir quoi faire, explorer — les statistiques passant en fin de
// page. Toutes les données restent RÉELLES : projets du compte, rendus et vidéos effectivement
// produits, usage disque mesuré. Une carte de création n'apparaît que si sa capacité est réellement
// active (feature-status.ts), jamais une promesse.
export default async function DashboardPage() {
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
    { id: "plan", title: "Plan → 3D", copy: "Importez un plan, obtenez une scène 3D à l'échelle.", href: "/projets/nouveau?type=plan", media: "/media/tools/plan-2d.webp", available: status.planStudio, feature: true },
    { id: "photo", title: "Transformer une photo", copy: "La photo d'une pièce réelle, redécorée sans toucher à son architecture.", href: "/projets/nouveau?type=photo", media: "/media/tools/salon-contemporain.webp", available: status.photoStudio, feature: true },
    // `action=product` (raccourci existant, voir PHOTO_ENTRY_POINTS) : sans lui, cette carte et
    // « Transformer une photo » menaient à la MÊME page sous deux promesses — constaté au
    // navigateur. Le raccourci ouvre Photo Studio sur l'intention « Remplacer un objet », donc
    // directement sur le choix du produit : la porte est enfin distincte de sa voisine.
    { id: "product", title: "Visualiser mes produits", copy: "Vos produits dans la pièce d'un client.", href: "/projets/nouveau?type=photo&action=product", media: "/media/tools/produit-piece-premium.webp", available: status.photoStudio, feature: false },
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

  return <AppShell>
    {/* 1. QUE VOULEZ-VOUS CRÉER ? — recomposé au point 8 : les grandes entrées visuelles passent
       AVANT tout le reste, la barre de recherche s'intègre à l'en-tête, et le tableau de bord
       administratif disparaît complètement de la première hauteur d'écran. */}
    <header className="ws-hero">
      <div className="ws-hero-text">
        {/* Identité du compte : qui est connecté, et avec quel mode d'utilisation. Le lien
           « Ajouter mon nom » n'apparaît QUE si rien n'est renseigné — jamais un nom deviné à
           partir de l'adresse. */}
        <div className="ws-identity" data-testid="account-identity">
          <p className="ws-identity-name">{identity.title}</p>
          <p className="ws-identity-mode">{identity.subtitle}{identity.isFallback && <> · <Link href="/parametres?tab=profil" className="text-link">Ajouter mon nom</Link></>}</p>
        </div>
        <p className="eyebrow">Espace de travail</p>
        <h1 className="text-display ws-hero-title">{mode.heroTitle}</h1>
        <p className="ws-hero-sub">{mode.heroSubtitle}</p>
      </div>
      <WorkspaceSearch projects={projects.map((project) => ({ id: project.id, name: project.name, typeLabel: sourceTypeLabel(project.sourceType) }))} />
    </header>

    {/* 1 bis. RACCOURCIS DU MODE — ce que ce profil d'utilisateur fait le plus souvent, en tête.
       Aucun outil n'est retiré aux autres modes : ce bloc AJOUTE un chemin court, il ne ferme
       aucune porte (toutes les sections suivantes restent identiques pour tous les modes). */}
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
          <p className="eyebrow">Pour aller plus loin</p>
          <h2>{mode.nextStep.label}</h2>
          <p>{mode.nextStep.copy}</p>
        </div>
        <span className="mode-next-step-cta" aria-hidden="true"><Icon name="arrow-right" size={18} /></span>
      </Link>
    )}


    {/* 2. MES PROJETS — UNIQUEMENT les projets de ce compte (ticket « MES PROJETS ≠ PROJETS DÉMO »).
       Les projets démo vivaient ici, mêlés aux vrais : sur un compte neuf, les seules vignettes
       visibles étaient donc des démonstrations, et « Projets récents » mentait sur son contenu.
       Ils ont désormais leur propre section, plus bas, et ne peuvent plus être confondus. */}
    <section className="workspace-section" data-testid="my-projects">
      <div className="subhead"><h2>Mes projets</h2>{recentProjects.length > 0 && <Link href="/projets" className="text-link">Voir tous les projets ↗</Link>}</div>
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
                <small className="recent-card-type">{kindLabel ?? (next ? "Prochaine étape" : sourceTypeLabel(project.sourceType))}</small>
                <strong>{project.name}</strong>
                <small>{next ? next.title : formatRelativeTime(project.updatedAt)}</small>
                <span className="recent-card-cta">{next ? `${next.cta} →` : "Reprendre →"}</span>
              </span>
            </Link>;
          })}
        </div>
        : <div className="projects-empty" data-testid="projects-empty">
          <span className="projects-empty-visual" aria-hidden="true"><Image src={mode.image} alt="" fill sizes="(max-width: 900px) 100vw, 420px" style={{ objectFit: "cover" }} /></span>
          <div className="projects-empty-body">
            <h3>Créez votre premier projet</h3>
            <p>{mode.heroSubtitle}</p>
            <Link href={firstCta.href} className="button button-primary button-lg" data-testid="projects-empty-cta">{firstCta.label} ↗</Link>
            <small>Ou découvrez le produit sur un projet démo, plus bas — il ne rejoindra vos projets que si vous le dupliquez.</small>
          </div>
        </div>}
    </section>

    <section className="workspace-section mode-shortcuts-section" data-account-mode={mode.id}>
      <div className="subhead"><h2>{simplified ? "Accès directs" : mode.shortcutsTitle}</h2><Link href="/parametres" className="text-link">Changer de mode ↗</Link></div>
      <div className="mode-shortcut-grid">
        {mode.shortcuts.map((shortcut) => (
          <Link key={shortcut.id} href={resolveShortcutHref(shortcut, projects[0]?.id ?? null)} className="mode-shortcut" data-shortcut={shortcut.id}>
            <span className="mode-shortcut-visual"><Image src={shortcut.media} alt="" fill sizes="(max-width: 900px) 45vw, 220px" style={{ objectFit: "cover" }} /></span>
            <span className="mode-shortcut-body"><strong>{shortcut.label}</strong><small>{shortcut.copy}</small></span>
          </Link>
        ))}
      </div>
    </section>

    <div className="create-grid">
      {createCards.map((card, index) => (
        <Link key={card.id} href={card.href} className={`create-card${card.feature ? " is-feature" : ""}`}>
          {/* La toute première carte est au-dessus de la ligne de flottaison : elle est chargée en
              priorité, toutes les autres restent en chargement différé (comportement par défaut de
              next/image) — c'est exactement « lazy-load hors écran ». */}
          <Image src={card.media} alt="" fill sizes={card.feature ? "(max-width: 900px) 100vw, 50vw" : "(max-width: 900px) 50vw, 25vw"} className="create-card-image" priority={index === 0} />
          <span className="create-card-overlay" aria-hidden="true" />
          <span className="create-card-body">
            <strong>{card.title}</strong>
            <small>{card.copy}</small>
            <span className="create-card-cta" aria-hidden="true"><Icon name="arrow-right" size={16} /></span>
          </span>
        </Link>
      ))}
    </div>

    {/* 3. EXPLORER LES OUTILS — image-first (point 8). Chaque famille ouvre /outils préfiltré. */}
    <section className={`workspace-section${simplified ? " is-secondary" : ""}`}>
      <div className="subhead"><h2>Explorer les outils</h2><Link href="/outils" className="text-link">Les 33 outils ↗</Link></div>
      <div className="tool-family-grid">
        {toolFamilies.map((family) => (
          <Link key={family.id} href={`/outils?famille=${encodeURIComponent(family.id)}`} className="tool-family-card">
            <Image src={family.media} alt="" fill sizes="(max-width: 900px) 50vw, 25vw" style={{ objectFit: "cover" }} />
            <span className="tool-family-overlay" aria-hidden="true" />
            <span className="tool-family-body"><strong>{family.id}</strong><small>{family.copy}</small></span>
          </Link>
        ))}
      </div>
    </section>

    {/* 4. INSPIRATIONS — grande galerie (point 8). Chaque tuile ouvre Photo Studio avec le style
       DÉJÀ coché : un point de départ réel, jamais une image décorative. */}
    <section className={`workspace-section${simplified ? " is-secondary" : ""}`}>
      <div className="subhead"><h2>Inspirations</h2><Link href="/inspirations" className="text-link">Toutes les inspirations ↗</Link></div>
      <div className="inspiration-gallery">
        {INSPIRATION_STYLES.map((style) => (
          <Link key={style.id} href={`/projets/nouveau?type=photo&style=${encodeURIComponent(style.label)}`} className="inspiration-tile">
            <Image src={style.image} alt="" fill sizes="(max-width: 900px) 50vw, 320px" className="inspiration-tile-photo" />
            <strong>{style.label}</strong>
            <small>{style.description}</small>
            <span className="inspiration-tile-cta">Démarrer →</span>
          </Link>
        ))}
      </div>
    </section>

    {/* 4 bis. DÉCOUVRIR AVEC UN PROJET DÉMO — des modèles complets, ouvrables dans le Studio RÉEL.
       Ils n'appartiennent à personne : aucun n'est compté dans les statistiques du compte, aucun
       n'apparaît dans « Mes projets », et rien de ce qui y est modifié n'est enregistré. Pour
       travailler dessus, « Dupliquer dans mes projets » en crée une vraie copie personnelle. */}
    <section className="workspace-section" data-testid="demo-projects">
      <div className="subhead"><h2>Découvrir avec un projet Démo</h2><span className="page-description" style={{ margin: 0 }}>Ils ne comptent pas dans vos projets.</span></div>
      <div className="sample-grid">
        {SAMPLE_PROJECTS.map((sample) => (
          <Link key={sample.slug} href={`/decouvrir/${sample.slug}`} className="sample-card" data-sample={sample.slug}>
            <span className="sample-card-visual">
              {/* `loading="eager"` : ces trois vignettes sont la seule chose qui donne envie d'ouvrir une
                  démo — observé en production, la troisième restait un rectangle vide en chargement différé. */}
              <Image src={sample.cover} alt="" fill sizes="(max-width: 900px) 100vw, 340px" style={{ objectFit: "cover" }} loading="eager" />
              <span className="badge badge-warm sample-card-badge">Projet Démo</span>
            </span>
            <span className="sample-card-body">
              <strong>{sample.title}</strong>
              <small>{sample.copy}</small>
              <span className="sample-card-cta">Ouvrir la démo →</span>
            </span>
          </Link>
        ))}
      </div>
    </section>

    {/* 5. RENDUS & VIDÉOS RÉCENTS — ce que le compte a réellement produit. */}
    {(renders.length > 0 || videos.length > 0) && (
      <section className="workspace-section">
        <div className="subhead"><h2>Vos dernières créations</h2><Link href="/rendus" className="text-link">Tous les rendus ↗</Link></div>
        <div className="recent-grid">
          {renders.slice(0, 4).map((render) => (
            <Link key={render.id} href={`/projets/${render.projectId}`} className="recent-card">
              <span className="recent-card-visual"><Image src={render.url} alt="" fill sizes="(max-width: 900px) 50vw, 300px" style={{ objectFit: "cover" }} unoptimized /></span>
              <span className="recent-card-body"><small className="recent-card-type">Rendu</small><strong>{render.projectName}</strong><small>{formatRelativeTime(render.createdAt)}</small></span>
            </Link>
          ))}
          {videos.slice(0, 2).map((video) => (
            <Link key={video.id} href={`/projets/${video.projectId}`} className="recent-card">
              <span className="recent-card-visual"><video src={video.url} muted playsInline preload="metadata" /></span>
              <span className="recent-card-body"><small className="recent-card-type">Vidéo</small><strong>{video.projectName}</strong><small>{formatRelativeTime(video.createdAt)}</small></span>
            </Link>
          ))}
        </div>
      </section>
    )}

    {/* 6. STATISTIQUES — volontairement en fin de page (point 6 : "les statistiques deviennent
       secondaires"). Une carte n'est cliquable que si elle ouvre réellement une vue. */}
    <section className="workspace-section">
      <div className="subhead"><h2>Votre compte</h2><span className="page-description" style={{ margin: 0 }}>{user.email}</span></div>
      <div className="stats-grid">
        <Link href="/projets" className="card stat-card stat-card-link"><p>Projets</p><strong className="stat-value">{String(projects.length).padStart(2, "0")}</strong><div className="stat-foot"><span>{projects.length === 0 ? "Aucun projet pour l'instant" : "au total"}</span><span>→</span></div></Link>
        <Link href="/rendus" className="card stat-card stat-card-link"><p>Rendus &amp; vidéos générés</p><strong className="stat-value">{usage.renderCount + usage.videoCount}</strong><div className="stat-foot"><span>{usage.renderCount} rendu{usage.renderCount > 1 ? "s" : ""} · {usage.videoCount} vidéo{usage.videoCount > 1 ? "s" : ""}</span><span>→</span></div></Link>
        <Link href="/parametres" className="card stat-card stat-card-link"><p>Espace utilisé</p><strong className="stat-value">{formatBytes(usage.bytesUsed)}</strong><div className="stat-foot"><span>sur {formatBytes(STORAGE_QUOTA_BYTES)}</span><span>→</span></div></Link>
      </div>
    </section>
  </AppShell>;
}
