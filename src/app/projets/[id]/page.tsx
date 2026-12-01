import { getTranslations } from "@/lib/i18n/server";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Badge } from "@/components/ui/Badge";
import { PlanAnalysisPanel } from "@/components/projects/PlanAnalysisPanel";
import { ProjectDocumentsPanel } from "@/components/projects/ProjectDocumentsPanel";
import { ProjectStudio } from "@/components/projects/ProjectStudio";
import { ProjectDossierEditor } from "@/components/projects/ProjectDossierEditor";
import { PlanTracer } from "@/components/plan-trace/PlanTracer";
import { PhotoStudio } from "@/components/projects/PhotoStudio";
import { getSession } from "@/lib/auth/session";
import { professionMode } from "@/lib/auth/profession-access";
import { getProfile, isAdminUser } from "@/lib/auth/users";
import { projectStore } from "@/lib/projects/project-store";
import { hasCurrentReconstruction } from "@/lib/building/reconstruct";
import { readSpaceLabels } from "@/lib/plan-import/space-label-reader";
import { readSanitaryFixtures } from "@/lib/plan-import/sanitary-fixtures";
import { remapRoomReferences } from "@/lib/3d/workshop-room";
import { loadEditsDocument } from "@/lib/3d/edit-persistence";
import { projectDocumentFileStore } from "@/lib/projects/project-document-store";
import { sourceTypeLabel } from "@/lib/projects/project-types";
import { getAppNavigation } from "@/config/navigation";
import { getFeatureStatus } from "@/lib/feature-status";
import { resolveToolAction } from "@/lib/workspace/tool-catalog";

// Les 4 projets de démonstration statiques (src/lib/data.ts) ont été retirés (étape "MASTER
// PRODUCT PASS", point 1 : leur fiche affichait "Bientôt disponible" sur 8 des 10 étapes, contraire
// à la nouvelle règle "masquer plutôt que Bientôt", et ils n'étaient ni renommables ni supprimables
// — voir la note dans /projets/page.tsx). Cette route ne sert donc plus qu'un vrai projet : SSR à
// la demande (cookies() via getSession()), plus de branche statique à générer au build.
export default async function ProjectDetailPage({ params, searchParams }: { params: Promise<{ id: string }>; searchParams: Promise<{ outil?: string; produit?: string; dossier?: string; tracer?: string; export?: string }> }) {
  const ui = await getTranslations();

	const { id } = await params;
	// ?outil=… : une page /outils/[slug] ouvre le projet SUR le bon panneau du Studio.
	const query = await searchParams;
	const initialAction = resolveToolAction(query.outil);
	const initialAssetId = initialAction === "add" && typeof query.produit === "string" ? query.produit.slice(0, 160) : undefined;

	// Un projet réel n'existe pas / n'appartient pas à l'utilisateur courant : traité exactement
	// comme un id inconnu (notFound), pour ne jamais révéler l'existence du projet de quelqu'un
	// d'autre (même principe que ProjectStore.getForUser, voir project-store.ts).
	const user = await getSession();
	const found = user ? await projectStore.getForUser(id, user.userId) : null;
	if (!user || !found) notFound();
	// UN PLAN ENREGISTRÉ AVANT LE MOTEUR DE RECONSTRUCTION (ou avec une version plus ancienne) est
	// reconstruit une fois, puis enregistré : la scène ne lit jamais un plan non reconstruit, et
	// les ouvertures suivantes relisent exactement la même reconstruction.
	// LES NOMS QUE LE DOSSIER ÉCRIT sont relus UNE FOIS, sur la couche texte des planches déjà
	// enregistrées, quand le plan n'en porte encore aucun : un projet importé avant ce relevé n'a
	// aucune raison de rester avec « Pièce 1, 2, 3 » alors que sa propre planche dit « Salon ».
	// Aucune géométrie n'est relue, aucune IA appelée ; la reconstruction qui suit s'en sert pour
	// nommer les contours que les murs referment, et rien d'autre.
	const hasSheets = found.documents.some((document) => document.type === "floor_plan");
	const needsLabels = Boolean(found.plan && !found.plan.documentedSpaces && hasSheets);
	// LES APPAREILS SANITAIRES DESSINÉS sont relevés de la même façon, une fois : une salle de bain que
	// la planche dessine sans l'écrire ne reste pas « Pièce 3 » (voir sanitary-fixtures.ts).
	const needsFixtures = Boolean(found.plan && found.plan.sanitaryFixtures === undefined && hasSheets);
	const bytesOf = (documentId: string) => projectDocumentFileStore.get({ userId: user.userId, projectId: found.id, documentId });
	const withLabels = needsLabels && found.plan ? await readSpaceLabels({ plan: found.plan, documents: found.documents, bytesOf }).catch(() => null) : null;
	const fixtures = needsFixtures && found.plan ? await readSanitaryFixtures({ plan: found.plan, documents: found.documents, bytesOf }).catch(() => null) : null;
	// Une lecture qui ne trouve RIEN est enregistrée comme telle (liste vide) : sans cela, un dossier
	// dont les planches ne portent aucun nom rouvrirait ses PDF à chaque ouverture du projet.
	const plan = found.plan && (needsLabels || needsFixtures)
		? { ...found.plan, ...(needsLabels ? { documentedSpaces: withLabels?.spaces ?? [] } : {}), ...(needsFixtures ? { sanitaryFixtures: fixtures ?? [] } : {}) }
		: found.plan;
	const rebuilt = plan && (needsLabels || needsFixtures || !hasCurrentReconstruction(plan)) ? await projectStore.savePlanIfOwned(found.id, user.userId, plan) : found;
	// LES RÉFÉRENCES SUIVENT LA GÉOMÉTRIE. Si la reconstruction a remplacé les pièces, ou si un meuble
	// porte l'identifiant d'une autre pièce que celle où il est posé (identifiants d'avant les
	// identifiants stables), ses références sont recalées sur la géométrie — une fois : un projet
	// cohérent ne réécrit rien.
	// Le document d'éditions est relu par le MÊME chemin que le Studio (migrations de version
	// comprises) : un document illisible n'est jamais réécrit.
	const loadedEdits = rebuilt.edits ? loadEditsDocument(JSON.stringify(rebuilt.edits)) : null;
	const remapped = rebuilt.plan && loadedEdits?.ok ? remapRoomReferences(loadedEdits.document.edits, found.plan?.rooms ?? rebuilt.plan.rooms, rebuilt.plan.rooms) : null;
	const saved = remapped ? await projectStore.saveEditsIfOwned(found.id, user.userId, remapped) : rebuilt;

	// Un projet "photo" (étape "Photo → Imagine") n'a et n'aura JAMAIS de ProjectPlan — ce
	// branchement doit précéder `if (saved.plan)` ci-dessous, qui ne le concerne jamais (voir
	// project-types.ts, ProjectSourceType "photo"). PhotoStudio réutilise photo/photoProposals déjà
	// persistés, jamais PlanAnalysisPanel ni /api/plans/analyze. navGroups calculé ICI (Server
	// Component, cookies() déjà lu ci-dessus) et transmis à PhotoStudio ("use client") : PhotoStudio
	// rend AppShellClient directement (jamais AppShell, qui appelle getSession()/next-headers — un
	// Client Component ne peut pas importer un module server-only sans faire échouer le build, voir
	// l'erreur Turbopack "You're importing a module that depends on next/headers" corrigée ici).
	if (saved.sourceType === "photo") {
		const navGroups = getAppNavigation(getFeatureStatus(), await isAdminUser(user.userId), professionMode(await getProfile(user)));
		return <PhotoStudio projectId={saved.id} projectName={saved.name} initialPhoto={saved.photo} initialProposals={saved.photoProposals} navGroups={navGroups} />;
	}

	// Un plan déjà analysé et sauvegardé : le projet devient le workspace plein écran Real3D Studio
	// (Phase 3), plus une page contenant une scène — AppShell (sidebar 245px, topbar générique) est
	// volontairement absent ici, remplacé par le chrome dédié de ProjectStudio/Real3DScene. Tant
	// qu'aucun plan n'existe encore, le parcours d'import/analyse reste inchangé ci-dessous.
	// « ?dossier=1 » : le dossier d'un projet DÉJÀ analysé, pour y ajouter ou en retirer des plans
	// puis reconstruire (voir ProjectDossierEditor). Sans ce paramètre, le Studio comme toujours.
	// « ?tracer=1 » : l'éditeur 2D. Le plan en fond, les murs tracés par-dessus, portes et fenêtres
	// posées à la main — avec ou sans bâtiment déjà lu (voir components/plan-trace/PlanTracer).
	if (query.tracer === "1") return <PlanTracer projectId={saved.id} openExport={query.export === "1"} />;
	const editDossier = Boolean(saved.plan) && query.dossier === "1";
	if (editDossier) return <AppShell>
		<div className="detail-hero">
			<div>
				<p className="eyebrow">{ui("Projet / ")}{ui(sourceTypeLabel(saved.sourceType))}</p>
				<h1>{saved.name}</h1>
				<p>{ui("Ajoutez un plan, une façade ou une coupe, retirez un document déposé par erreur, corrigez un niveau, puis reconstruisez le bâtiment.")}</p>
			</div>
			<Link className="button button-secondary" href={`/projets/${saved.id}`}>{ui("← Retour au Studio")}</Link>
		</div>
		<ProjectDossierEditor projectId={saved.id} title={ui("Documents de ce projet")} />
	</AppShell>;

	if (saved.plan) return <ProjectStudio plan={saved.plan} projectId={saved.id} projectName={saved.name} initialEdits={saved.edits} initialAction={initialAction} initialAssetId={initialAssetId} />;

	// Projet SANS plan encore reconstruit : c'est l'écran où arrive un architecte qui vient de créer
	// son dossier. Il affichait un pipeline de dix étapes annonçant « Bientôt disponible » sur la 3D,
	// les matériaux, le rendu, la visite et la vidéo — toutes réellement disponibles depuis longtemps.
	// Un nouvel utilisateur en concluait que le produit ne faisait rien. Remplacé par ce qu'il doit
	// faire ICI : compléter son dossier, puis lancer la reconstruction.
	return <AppShell>
		<div className="detail-hero">
			<div>
				<p className="eyebrow">{ui("Projet / ")}{ui(sourceTypeLabel(saved.sourceType))}</p>
				<h1>{saved.name}</h1>
				<p>{ui("Déposez les plans de niveaux, les coupes et les façades de ce dossier, vérifiez leur classement, puis créez le bâtiment 3D.")}</p>
			</div>
			<Badge tone="neutral">{ui("Dossier en cours")}</Badge>
		</div>
		<ProjectDocumentsPanel projectId={saved.id} title={ui("Documents de ce projet")} ctaLabel="Créer mon bâtiment 3D ↗" busyLabel="Création du bâtiment…" />
		{/* LE TRACÉ À LA MAIN : toujours possible, quelle que soit la lecture automatique du dossier. */}
		<section className="detail-hero" style={{ marginTop: 24 }}>
			<div>
				<p className="eyebrow">{ui("Tracer moi-même")}</p>
				<h2 style={{ margin: "0 0 8px" }}>{ui("Dessinez vos murs par-dessus votre plan.")}</h2>
				<p>{ui("Posez votre plan en fond, mettez-le à l’échelle sur une cote connue, tracez les murs, puis placez portes et fenêtres. La maquette 3D se crée à partir de votre tracé.")}</p>
			</div>
			<Link className="button button-primary" href={`/projets/${saved.id}?tracer=1`}>{ui("Tracer mon plan ↗")}</Link>
		</section>
		{/* « Analyse du plan — Aucun plan » (ticket « CRÉER MON BÂTIMENT 3D NE FAIT RIEN », point 4).
		    Ce panneau est l'ANCIEN parcours : un fichier unique envoyé à l'analyse d'image. Dans un
		    dossier déjà déposé, décomposé page par page et contrôlé sur ses traits vectoriels, il
		    affichait « Aucun plan » à côté d'un RDC et d'un étage parfaitement lus, et proposait de
		    redéposer le même plan. Il ne reste donc visible que pour un projet encore vide, où il est
		    la seule façon de commencer. */}
		{saved.documents.length === 0 && <PlanAnalysisPanel projectId={saved.id} initialPlan={saved.plan} initialEdits={saved.edits} />}
		<div className="detail-back">
			<Link href="/projets" className="text-link">{ui("← Tous mes projets")}</Link>
			<Link href="/dashboard" className="text-link">{ui("Revenir au parcours ↗")}</Link>
		</div>
	</AppShell>;
}