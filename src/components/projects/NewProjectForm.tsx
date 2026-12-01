"use client";
import { WorkshopInvitation } from "@/components/object-workshop/WorkshopInvitation";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { RoomDimensionsForm } from "./RoomDimensionsForm";
import { useRouter } from "next/navigation";
import { useCallback, useEffect, useRef, useState } from "react";
import { ProjectDocumentsPanel } from "@/components/projects/ProjectDocumentsPanel";
import { usePhotoRedesign, savePhotoSource } from "@/components/projects/use-photo-redesign";
import type { PhotoProductChoice } from "@/components/projects/use-photo-redesign";
import { PhotoRedesignForm } from "@/components/projects/PhotoRedesignForm";
import { useStudioMode } from "@/components/workspace/use-studio-mode";
import type { PhotoEntryPoint } from "@/lib/photo-redesign/photo-redesign-actions";
import { acceptAttributeFor, acceptedFormatsLabel, unavailableFormats, type FormatSupport } from "@/lib/plan-import/architecture-formats";

const choices = [{ id: "real-estate", title: "Projet immobilier", text: "Présentez vos programmes et lots avec des visualisations réalistes." }, { id: "interior", title: "Design intérieur", text: "Transformez un espace et explorez différentes ambiances." }, { id: "furniture", title: "Mise en scène mobilier", text: "Visualisez vos produits dans des intérieurs réalistes." }];

/** Nom PAR DÉFAUT d'un projet dont l'utilisateur n'a rien saisi (étape "CONSOLIDATION PRODUIT",
 *  points 39-41) : jusqu'ici, un débutant qui importait une photo et cliquait sur "Générer" était
 *  bloqué par « Le nom du projet est requis » — un mur observé au navigateur, pas en lecture de
 *  code. Le champ reste présent et modifiable ; il n'est simplement plus une condition pour
 *  commencer. La date rend le nom immédiatement reconnaissable dans la liste des projets. */
function defaultProjectName(kind: "Photo" | "Plan"): string {
  return `${kind} — ${new Date().toLocaleDateString("fr-FR", { day: "numeric", month: "long", year: "numeric" })}`;
}

// StartMode ("choose"/"plan"/"photo", étape "Photo → Imagine") : le tout premier choix de
// /projets/nouveau, AVANT même le nom du projet. "plan" réutilise EXACTEMENT le formulaire déjà
// validé (import PDF/PNG/JPG -> plan-analysis -> ProjectPlan -> Studio 3D, inchangé ci-dessous) ;
// "photo" est un parcours ENTIÈREMENT DISTINCT (import JPG/PNG/WebP -> redesign visuel, jamais
// plan-analysis, voir project-types.ts ProjectSourceType "photo") — les deux ne se recouvrent à
// aucun moment, ni dans les données envoyées au serveur ni dans le composant affiché.
type StartMode = "choose" | "plan" | "photo" | "room";

// Point 3 du ticket : les trois points de départ portaient un glyphe sur un aplat de couleur — ▦ et
// ◈ — qui n'expliquaient rien et rendaient l'écran d'entrée du produit amateur. Chaque carte montre
// désormais CE QU'ELLE FAIT : un vrai plan architectural coté (dessiné par le produit lui-même, voir
// scripts/render-demo-plan.mjs), un intérieur premium, et un produit réellement intégré dans une
// pièce. Le troisième point de départ, « Produit → Pièce », n'était pas proposé ici alors qu'il
// s'agit du parcours principal d'un vendeur : il ouvre le même Photo Studio, avec un produit.
const START_CHOICES: Array<{ mode: "plan" | "photo"; action?: "product"; eyebrow: string; title: string; copy: string; image: string; alt: string }> = [
  { mode: "plan", eyebrow: "Plan", title: "Importer un plan", copy: "Déposez tous les documents de votre projet — RDC, étages, toiture, façades — et obtenez une scène 3D à l'échelle.", image: "/media/tools/plan-2d.webp", alt: "Plan architectural coté : murs, portes, fenêtres, noms des pièces et dimensions" },
  { mode: "photo", eyebrow: "Photo", title: "Transformer une pièce", copy: "Importez la photo d'une pièce réelle et imaginez-y un nouvel intérieur, sans toucher à son architecture.", image: "/media/tools/salon-contemporain.webp", alt: "Salon contemporain aménagé : canapé d'angle, table basse, tapis, escalier ouvert et cuisine en enfilade" },
  { mode: "photo", action: "product", eyebrow: "Vendeur", title: "Produit → Pièce", copy: "Placez vos propres produits dans la photo de la pièce d'un client, à la bonne échelle.", image: "/media/tools/produit-piece-premium.webp", alt: "Canapé chesterfield bleu clairement identifiable, intégré dans un salon élégant" },
];

function StartChoiceCards({ onChoose }: { onChoose: (mode: "plan" | "photo", action?: "product") => void }) {
  const ui = useTranslations();

  return <div className="start-choice-grid">
    {START_CHOICES.map((choice) => (
      <button type="button" key={choice.title} className="start-choice-card" data-start={choice.title} onClick={() => onChoose(choice.mode, choice.action)}>
        <span className="start-choice-visual">
          {/* `sizes` doit décrire la largeur RÉELLE de la carte, pas une estimation : la grille est à deux
              colonnes dans un conteneur borné, soit ~545 px par carte sur desktop. La valeur précédente
              (340 px) faisait télécharger une image trop petite pour la boîte qui l'affiche — visible
              comme un léger flou, et franchement mou sur un écran à densité double. */}
          <Image src={choice.image} alt={ui(choice.alt)} fill sizes="(max-width: 900px) 100vw, 560px" style={{ objectFit: "cover" }} />
        </span>
        <span className="start-choice-body">
          <span className="eyebrow">{ui(choice.eyebrow)}</span>
          <h3>{ui(choice.title)}</h3>
          <p>{ui(choice.copy)}</p>
          <span className="start-choice-arrow" aria-hidden="true">→</span>
        </span>
      </button>
    ))}
  </div>;
}

/** `initialMode`/`initialInspiration` (étape "CONSOLIDATION PRODUIT", points 35/39) : lus depuis
 *  l'URL par la page (/projets/nouveau?type=photo&style=Japandi) pour qu'un utilisateur atteigne
 *  Plan Studio, Photo Studio ou un style d'inspiration en DEUX clics depuis l'Espace de travail —
 *  le premier écran de choix est alors simplement déjà franchi, jamais supprimé (le bouton retour
 *  "Changer de mode" reste disponible comme avant). */
export function NewProjectForm({ initialMode = "choose", initialInspiration = null, initialProducts = [], initialEntryPoint = null, formats = [] }: { initialMode?: StartMode; initialInspiration?: string | null; initialProducts?: PhotoProductChoice[]; initialEntryPoint?: PhotoEntryPoint | null; formats?: FormatSupport[] } = {}) {
  const ui = useTranslations();

	const router = useRouter();
	const [tracing, setTracing] = useState(false);
	const [mode, setMode] = useState<StartMode>(initialMode);
	// Libellé de la zone de dépôt construit à partir des formats RÉELLEMENT acceptés par ce serveur.
	// Ticket « FINITION PRODUIT » : une seule ligne « PDF · PNG · JPG · WEBP · SVG · DXF · DWG ·
	// IFC », construite sur les statuts RÉELS de ce serveur — plus de colonne répétant « Disponible »
	// huit fois. Seuls les formats réellement INDISPONIBLES gardent une mention, avec ce qu'il faut
	// faire ; les statuts techniques restent au Super Admin.
	const availableLabels = formats.length > 0 ? acceptedFormatsLabel(formats) : "PDF · PNG · JPG · WEBP · SVG · DXF";
	const missingFormats = unavailableFormats(formats);

	// --- Parcours PLAN : un DOSSIER, pas un fichier ------------------------------------------
	// Le workflow multi-documents (dépôt multiple, classification, analyse croisée) existe déjà et a
	// été validé : il est ici BRANCHÉ sur le parcours principal, jamais réécrit. Le projet est créé
	// au premier fichier réellement déposé, et TOUS les documents rejoignent ce même projet — jamais
	// un projet par document.
	const [selected, setSelected] = useState("real-estate");
	const [projectName, setProjectName] = useState("");
	const [projectId, setProjectId] = useState<string | null>(null);
	const [createError, setCreateError] = useState("");

	const ensureProjectId = useCallback(async (): Promise<string | null> => {
		if (projectId) return projectId;
		setCreateError("");
		try {
			const response = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: projectName.trim().length > 0 ? projectName.trim() : defaultProjectName("Plan"), sourceType: "plan-analysis" }) });
			const payload = await response.json().catch(() => ({})) as { project?: { id: string } };
			if (!response.ok || !payload.project?.id) {
				setCreateError(response.status === 401 ? "Vous devez être connecté pour créer un projet." : "Impossible de créer le projet pour le moment.");
				return null;
			}
			setProjectId(payload.project.id);
			return payload.project.id;
		} catch {
			setCreateError("Impossible de créer le projet pour le moment.");
			return null;
		}
	}, [projectId, projectName]);

	// --- Parcours PHOTO (étape "Photo → Imagine") --------------------------------------------
	// Même orchestration que le parcours PLAN ci-dessus (créer le projet au premier clic, réutiliser
	// son id ensuite, rediriger vers /projets/[id] une fois la première proposition sauvegardée) —
	// mais un projet sourceType "photo" distinct, et JAMAIS d'appel à /api/plans/analyze.
	const [photoProjectId, setPhotoProjectId] = useState<string | null>(null);
	const [photoProjectName, setPhotoProjectName] = useState("");
	const [photoCreateError, setPhotoCreateError] = useState("");

	const photoCreation = useRef<Promise<string | null> | null>(null);
	const ensurePhotoProject = async (): Promise<string | null> => {
		if (photoProjectId) return photoProjectId;
		if (photoCreation.current) return photoCreation.current;
		photoCreation.current = (async () => {
			setPhotoCreateError("");
			try {
				const response = await fetch("/api/projects", { method: "POST", signal: AbortSignal.timeout(30_000), headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: photoProjectName.trim() || defaultProjectName("Photo"), sourceType: "photo" }) });
				const payload = await response.json();
				if (!response.ok || !payload.project?.id) throw new Error(payload.error || "Impossible de créer le projet pour le moment.");
				setPhotoProjectId(payload.project.id);
				return payload.project.id as string;
			} catch (error) {
				setPhotoCreateError(error instanceof Error ? error.message : "Impossible de créer le projet pour le moment.");
				return null;
			} finally { photoCreation.current = null; }
		})();
		return photoCreation.current;
	};
	const photoApi = usePhotoRedesign({ initialInspiration, initialProducts, initialEntryPoint, onSavePhoto: async photo => {
    const id = await ensurePhotoProject();
    if (!id) throw new Error("Impossible de créer le projet photo. Réessayez l'import.");
    const saved = await savePhotoSource(id, photo);
    window.history.replaceState(null, "", `/projets/${id}`);
    return saved;
  } });
	const [studioMode, setStudioMode] = useStudioMode();

	const handlePhotoGenerate = async () => { const id = await ensurePhotoProject(); if (id) await photoApi.generate(id); };
	const handlePhotoPreview = async () => { const id = await ensurePhotoProject(); if (id) await photoApi.previewProducts(id); };

	useEffect(() => {
		if (photoProjectId && photoApi.status === "done" && photoApi.lastSaveSucceeded) router.push(`/projets/${photoProjectId}`);
	}, [photoProjectId, photoApi.status, photoApi.lastSaveSucceeded, router]);

	if (mode === "room") return <RoomDimensionsForm onBack={() => setMode("choose")} />;
	if (mode === "choose") return <>
		<header className="page-header"><div><p className="eyebrow">{ui("Étape 01 / Nouveau projet")}</p><h1>{ui("Comment souhaitez-")}<br />{ui("vous commencer ?")}</h1><p className="page-description">{ui("Choisissez le point de départ qui correspond à votre intention.")}</p></div></header>
		<WorkshopInvitation compact />
		<StartChoiceCards onChoose={(next, action) => router.push(`/projets/nouveau?type=${next}${action ? `&action=${action}` : ""}`)} />
		{/* TRACER SOI-MÊME : un projet vide s'ouvre directement dans l'éditeur de tracé. */}
		<div style={{ display: "flex", flexWrap: "wrap", gap: 12 }}>
			<button type="button" className="button button-primary" data-action="start-trace" disabled={tracing} onClick={async () => {
				setTracing(true);
				const response = await fetch("/api/projects", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ name: ui("Mon plan tracé"), sourceType: "plan-analysis" }) }).catch(() => null);
				const body = await response?.json().catch(() => null);
				if (response?.ok && body?.project?.id) router.push(`/projets/${body.project.id}?tracer=1`); else setTracing(false);
			}}>{tracing ? ui("Ouverture…") : ui("Dessiner mon plan moi-même ↗")}</button>
			<button type="button" className="button button-secondary" onClick={() => setMode("room")}>{ui("Créer une pièce par ses cotes")}</button>
		</div>
	</>;

	if (mode === "photo") return <>
		<header className="page-header"><div><p className="eyebrow">{ui("Photo Studio / Créer une proposition")}</p><h1>{initialEntryPoint?.label ? ui(initialEntryPoint.label) : ui("Intérieurs, façades et jardins.")}</h1><p className="page-description">{ui("Partez d’une photo, choisissez votre objectif et comparez vos propositions.")}</p></div></header>
		<button type="button" className="text-link" style={{ marginBottom: 22 }} onClick={() => router.push("/projets/nouveau")}>{ui("← Changer de parcours")}</button>
		{/* Le Photo Studio n'est plus contraint par la largeur d'un formulaire (760 px) : il
		   occupe toute la largeur disponible pour que la scène soit réellement grande (point 11). */}
		<div className="form-card card photo-studio-card">
			{!photoProjectId && <div className="field"><label htmlFor="photo-project-name">{ui("Nom du projet (facultatif)")}</label><input id="photo-project-name" placeholder={ui("Ex. Salon lumineux — nommé automatiquement si vous le laissez vide")} value={photoProjectName} onChange={(event) => setPhotoProjectName(event.target.value)} /></div>}
			<PhotoRedesignForm edits={photoApi.edits} onEditsChange={photoApi.setEdits} designBrief={photoApi.designBrief} onDesignBriefChange={photoApi.setDesignBrief} photo={photoApi.photo} proposals={photoApi.proposals} activeProposalId={photoApi.activeProposalId} status={photoApi.status} error={photoApi.error || photoCreateError} prompt={photoApi.prompt} onPromptChange={photoApi.setPrompt} onSelectFile={photoApi.selectFile} onGenerate={handlePhotoGenerate} onSelectProposal={photoApi.selectProposal} onUndo={photoApi.undo} canUndo={photoApi.canUndo} zone={photoApi.zone} zoneAction={photoApi.zoneAction} onZoneChange={photoApi.setZone} onZoneActionChange={photoApi.setZoneAction} references={photoApi.references} onAddUploadReference={photoApi.addUploadReference} onRemoveReference={photoApi.removeReference} onSetReferenceZone={photoApi.setReferenceZone} actionIds={photoApi.actionIds} onToggleAction={photoApi.toggleAction} inspiration={photoApi.inspiration} onInspirationChange={photoApi.setInspiration} composedPrompt={photoApi.composedPrompt} selectedProducts={photoApi.selectedProducts} onToggleProduct={photoApi.toggleProduct} ai={photoApi.ai} onAiChange={photoApi.setAi} task={photoApi.task} resultSource={photoApi.resultSource} mode={studioMode} onModeChange={setStudioMode} projectId={photoProjectId ?? undefined} onImported={(asset) => void photoApi.addImportedReference(asset)} onCompare={photoProjectId ? (modelB) => void photoApi.generateComparison(photoProjectId, modelB) : undefined} comparison={photoApi.comparison} onPreviewProducts={handlePhotoPreview} onCancelGeneration={photoApi.cancelGeneration} savingPhoto={photoApi.savingPhoto} preparingProducts={photoApi.preparingProducts} glbReferences={photoApi.glbReferences} glbPlacementPreview={photoApi.glbPlacementPreview} glbCamera={photoApi.glbCamera} onGlbCameraChange={photoApi.setGlbCamera} />
		</div>
	</>;

	return <>
		<header className="page-header"><div><p className="eyebrow">{ui("Étape 01 / Nouveau projet")}</p><h1>{ui("Quel projet souhaitez-")}<br />{ui("vous créer ?")}</h1><p className="page-description">{ui("Commencez par choisir le contexte qui correspond le mieux à votre intention.")}</p></div></header>
		<button type="button" className="text-link" style={{ marginBottom: 22 }} onClick={() => router.push("/projets/nouveau")}>{ui("← Changer de parcours")}</button>
		<WorkshopInvitation compact />
		<div className="choice-grid">{choices.map((choice, index) => <button type="button" aria-pressed={selected === choice.id} className={`choice ${selected === choice.id ? "selected" : ""}`} key={choice.id} onClick={() => setSelected(choice.id)}><span className="choice-number">0{index + 1}</span><h3>{ui(choice.title)}</h3><p>{ui(choice.text)}</p></button>)}</div>
		<div className="form-card card plan-import-card">
			<div className="field"><label htmlFor="project-name">{ui("Nom du projet (facultatif)")}</label><input id="project-name" placeholder={ui("Ex. Résidence Horizon — nommé automatiquement si vous le laissez vide")} value={projectName} onChange={(event) => setProjectName(event.target.value)} /></div>

			{/* Le dossier complet du projet : RDC, étages, toiture, terrasse, plan de masse, coupes,
			   façades et images de référence — déposés ensemble, classés, puis analysés en UN SEUL
			   bâtiment (voir ProjectDocumentsPanel, workflow déjà validé). */}
			<ProjectDocumentsPanel
				projectId={projectId}
				ensureProjectId={ensureProjectId}
				title={ui("Déposez tous les documents de votre projet")}
				ctaLabel="Analyser et créer mon projet 3D ↗"
				busyLabel="Analyse en cours…"
				accept={formats.length > 0 ? acceptAttributeFor(formats) : ".pdf,.png,.jpg,.jpeg,.webp,.svg,.dxf"}
				formatsLabel={availableLabels}
				onRebuilt={(id) => router.push(`/projets/${id}`)}
			/>

			{createError && <p className="upload-error" role="alert">{ui(createError)}</p>}
			<p className="page-description" style={{ margin: "14px 0 22px" }}>{ui("Plusieurs plans, niveaux, coupes et façades peuvent appartenir au MÊME projet : déposez-les ensemble, ils forment un seul bâtiment. Un croquis ou un dessin scanné passe par ce même import — la précision reste celle d'une image, pas d'un plan CAD. Un SVG, un DXF, un DWG ou un IFC est converti à partir de sa géométrie (murs détectés, pas d'analyse IA).")}</p>
			{/* Formats acceptés : une ligne, pas une colonne de statuts (ticket « FINITION PRODUIT »).
			   La liste vient des statuts RÉELS de ce serveur — et un format indisponible est le seul
			   à garder une mention, avec ce qu'il faut faire. */}
			{formats.length > 0 && <div className="format-accepted" data-field="formats">
				<p className="format-accepted-title">{ui("Formats acceptés")}</p>
				<p className="format-accepted-list">{ui(availableLabels)}</p>
				{missingFormats.map((format) => (
					<p key={format.id} className="format-accepted-missing" data-format={format.id} data-status={format.status} title={ui(format.note)}>{ui(format.label)} — {ui(format.id === "dwg" ? "nécessite l'activation du moteur DWG sur ce serveur" : "moteur non activé sur ce serveur")}</p>
				))}
			</div>}
		</div>
	</>;
}
