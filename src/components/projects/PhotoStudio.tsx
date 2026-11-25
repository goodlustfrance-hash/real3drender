"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Link from "next/link";
import { useState } from "react";
import type { PhotoRedesignProposal } from "@/lib/projects/project-types";
import { AppShellClient } from "@/components/layout/AppShellClient";
import type { NavGroup } from "@/config/navigation";
import { usePhotoRedesign, savePhotoSource } from "@/components/projects/use-photo-redesign";
import { PhotoRedesignForm } from "@/components/projects/PhotoRedesignForm";
import { useStudioMode } from "@/components/workspace/use-studio-mode";
import { VideoCreatePanel, type VideoSourceOption } from "@/components/video/VideoCreatePanel";

/** Rendu d'un projet "photo" déjà sauvegardé (étape "Photo → Imagine") — équivalent, pour ce
 *  parcours, de ProjectStudio.tsx (qui rend un projet "plan-analysis" déjà analysé) : ce composant
 *  n'existe QUE parce qu'un projet photo n'a et n'aura jamais de ProjectPlan (voir
 *  project-types.ts, ProjectSourceType), donc jamais de Real3DScene à monter. Réutilise EXACTEMENT
 *  usePhotoRedesign/PhotoRedesignForm déjà utilisés par NewProjectForm pour la création — jamais un
 *  second formulaire — seedés ici avec la photo/l'historique déjà persistés (voir
 *  /projets/[id]/page.tsx), pour qu'un rechargement navigateur ne perde ni l'originale ni les
 *  propositions déjà générées. */
export function PhotoStudio({ projectId, projectName, initialPhoto, initialProposals, navGroups }: { projectId: string; projectName: string; initialPhoto: string | null; initialProposals: PhotoRedesignProposal[]; navGroups: NavGroup[] }) {
  const ui = useTranslations();

  const photoApi = usePhotoRedesign({ initialPhoto, initialProposals, onSavePhoto: photo => savePhotoSource(projectId, photo) });
  const [mode, setMode] = useStudioMode();
  const [videoPanelOpen, setVideoPanelOpen] = useState(false);

  // Sources vidéo RÉELLEMENT disponibles pour CE projet photo (étape "VIDEO STUDIO V1") : "Version
  // active" (ce que Photo Studio affiche déjà comme version courante) et "Produit" (la dernière
  // version générée via "Produit → Pièce", si au moins une existe) — jamais "Rendu" ici, un projet
  // "photo" n'a et n'aura jamais de rendu 3D (voir project-types.ts). `mode` déduit automatiquement,
  // jamais choisi par l'utilisateur (aucun sélecteur de mode dans le mockup de l'étape) : "produit"
  // pour une version portant un produit intégré, "avant-apres" pour toute autre version déjà
  // générée, "produit" par défaut sur l'originale elle-même (rien à comparer avant une première
  // génération).
  const videoSources: VideoSourceOption[] = [];
  if (photoApi.activeImage) {
    const activeProposal = photoApi.proposals.find((item) => item.id === photoApi.activeProposalId) ?? null;
    videoSources.push({ id: "active", label: "Version active", source: { kind: "photo", projectId, versionId: photoApi.activeProposalId }, mode: activeProposal?.product ? "produit" : activeProposal ? "avant-apres" : "produit", previewUrl: photoApi.activeImage });
  }
  const lastProductProposal = [...photoApi.proposals].reverse().find((item) => item.product);
  if (lastProductProposal && lastProductProposal.id !== photoApi.activeProposalId) {
    videoSources.push({ id: "product", label: "Produit", source: { kind: "photo", projectId, versionId: lastProductProposal.id }, mode: "produit", previewUrl: lastProductProposal.image });
  }

  return <AppShellClient navGroups={navGroups}>
    <header className="page-header">
      <div><p className="eyebrow">{ui("Modifier ma photo")}</p><h1>{projectName}</h1><p className="page-description">{ui("Partez d’une photo, choisissez votre objectif et comparez vos propositions.")}</p></div>
      <Link className="button button-secondary" href={`/livrables?projet=${projectId}`}>{ui("Préparer ma présentation client")}</Link>
    </header>
    <div className="form-card card photo-studio-card">
      <PhotoRedesignForm edits={photoApi.edits} onEditsChange={photoApi.setEdits} designBrief={photoApi.designBrief} onDesignBriefChange={photoApi.setDesignBrief} photo={photoApi.photo} proposals={photoApi.proposals} activeProposalId={photoApi.activeProposalId} status={photoApi.status} error={photoApi.error} prompt={photoApi.prompt} onPromptChange={photoApi.setPrompt} onSelectFile={photoApi.selectFile} onGenerate={() => photoApi.generate(projectId)} onSelectProposal={photoApi.selectProposal} onUndo={photoApi.undo} canUndo={photoApi.canUndo} zone={photoApi.zone} zoneAction={photoApi.zoneAction} onZoneChange={photoApi.setZone} onZoneActionChange={photoApi.setZoneAction} references={photoApi.references} onAddUploadReference={photoApi.addUploadReference} onRemoveReference={photoApi.removeReference} onSetReferenceZone={photoApi.setReferenceZone} actionIds={photoApi.actionIds} onToggleAction={photoApi.toggleAction} inspiration={photoApi.inspiration} onInspirationChange={photoApi.setInspiration} composedPrompt={photoApi.composedPrompt} selectedProducts={photoApi.selectedProducts} onToggleProduct={photoApi.toggleProduct} ai={photoApi.ai} onAiChange={photoApi.setAi} task={photoApi.task} resultSource={photoApi.resultSource} mode={mode} onModeChange={setMode} projectId={projectId} onImported={(asset) => void photoApi.addImportedReference(asset)} onCompare={(modelB) => void photoApi.generateComparison(projectId, modelB)} comparison={photoApi.comparison} onPreviewProducts={() => void photoApi.previewProducts(projectId)} onCancelGeneration={photoApi.cancelGeneration} savingPhoto={photoApi.savingPhoto} preparingProducts={photoApi.preparingProducts} glbReferences={photoApi.glbReferences} glbPlacementPreview={photoApi.glbPlacementPreview} glbCamera={photoApi.glbCamera} onGlbCameraChange={photoApi.setGlbCamera} />
    </div>

    {!videoPanelOpen && photoApi.photo && <button type="button" className="button button-secondary" style={{ marginTop: 24 }} onClick={() => setVideoPanelOpen(true)}>{ui("🎬 Créer une vidéo")}</button>}
    {videoPanelOpen && <VideoCreatePanel projectId={projectId} sources={videoSources} onClose={() => setVideoPanelOpen(false)} />}

    <Link href="/projets" className="text-link" style={{ display: "inline-block", marginTop: 30 }}>{ui("← Retour aux projets")}</Link>
  </AppShellClient>;
}
