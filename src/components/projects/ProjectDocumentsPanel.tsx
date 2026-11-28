"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { nativeFormatGuidance } from "@/lib/projects/native-format-guidance";

import { useCallback, useEffect, useRef, useState } from "react";
import { Button } from "@/components/ui/Button";
import { Icon } from "@/components/ui/Icon";
import { analysableDocuments, DOCUMENT_TYPE_LABELS, LEVEL_CHOICES, needsConfirmation, type ProjectDocument } from "@/lib/projects/project-document";
import { describeDocumentSet, summariseDocuments } from "@/lib/projects/document-summary";
import { OperationProgress } from "@/components/ui/OperationProgress";
import { uploadProjectDocument } from "@/components/projects/upload-request";
import { MAX_DOCUMENT_MB, formatUploadProgress, uploadErrorMessage, uploadPercent } from "@/lib/projects/upload-errors";
import { MAX_DOCUMENT_BYTES } from "@/lib/projects/document-limits";
import type { CADViewCard } from "@/lib/projects/document-views-handler";
import { RebuildLauncher } from "@/components/projects/RebuildLauncher";
import { PlanGeometryViewer } from "@/components/projects/PlanGeometryViewer";

// « Déposez tous les documents de votre projet » (ticket « PATCH PRODUIT COMPLET », points 4, 5, 7).
//
// Ce panneau remplace l'import d'UN plan par l'import d'un DOSSIER. Trois choses le distinguent
// d'une simple zone de dépôt multiple :
//
//  1. chaque document arrive avec une lecture de son rôle (RDC, étage, toiture, façade…) faite à
//     partir de son nom, affichée immédiatement ;
//  2. quand cette lecture n'est pas sûre, l'interface le DIT — « Nous pensons que… » — au lieu de
//     décider en silence ;
//  3. la reconstruction reste bloquée tant qu'une incertitude subsiste, parce qu'empiler deux plans
//     mal classés produit un bâtiment faux sans que personne ne s'en aperçoive.
interface Readiness { ready: boolean; reason?: string; pending: string[] }

/** Une planche CAD en attente de découpage : le fichier a été déposé, plusieurs dessins y ont été
 *  détectés, et RIEN n'est importé tant que l'utilisateur n'a pas coché ce qu'il veut. */
interface PendingViews {
  documentId: string;
  filename: string;
  cards: CADViewCard[];
  /** Une LIASSE PDF plutôt qu'une planche CAD (ticket « PDF MULTIPAGE ») : même mécanique de
   *  validation, vocabulaire différent — on parle de pages, pas de calques. */
  pdf?: boolean;
  pages?: number;
  /** Pages écartées d'office (couvertures) : dites, jamais supprimées en silence. */
  ignored?: Array<{ page: number; label: string }>;
}

/** Le choix de l'utilisateur pour une vue : cochée ou non, et le rôle retenu (celui proposé, ou
 *  celui qu'il a corrigé). */
interface ViewChoice { selected: boolean; value: string }

/** Ce qu'une maquette BIM contient RÉELLEMENT, compté par le serveur sur le modèle lu — affiché
 *  avant la création du projet 3D (ticket « IMPORT IFC BIM RÉEL »). */
interface BimSummary { format: string; levels: number; spaces: number; walls: number; doors: number; windows: number; elements: number; levelNames: string[]; schema?: string; project?: string; notes?: string[] }

function describeBim(summary: BimSummary): string {
  const parts = [
    `${summary.levels} niveau${summary.levels > 1 ? "x" : ""}`,
    `${summary.spaces} espace${summary.spaces > 1 ? "s" : ""}`,
    `${summary.walls} mur${summary.walls > 1 ? "s" : ""}`,
    `${summary.doors} porte${summary.doors > 1 ? "s" : ""}`,
    `${summary.windows} fenêtre${summary.windows > 1 ? "s" : ""}`,
  ].filter((part) => !part.startsWith("0 "));
  return parts.join(" · ");
}

/** Rôle -> valeur du sélecteur partagé avec la liste des documents : une vue et un document se
 *  corrigent exactement de la même façon, il n'y a pas deux vocabulaires. */
function choiceValueFor(card: CADViewCard): string {
  // LE TYPE PASSE AVANT LE NIVEAU. Une page de repérage menuiserie porte le niveau qu'elle
  // concerne (« Plan RDC ») sans être pour autant le plan du RDC : afficher « RDC » dans le
  // sélecteur laissait croire le contraire, et un clic de confirmation en aurait fait un plan de
  // niveau. Le niveau ne décide donc que pour les documents qui sont réellement des plans.
  if (card.type === "site_plan") return "site";
  if (card.type === "elevation") return "elevation";
  if (card.type === "section") return "section";
  if (card.type === "reference_image") return "reference";
  if (card.type === "floor_plan" || card.type === "roof_plan") {
    if (card.level === "roof") return "roof";
    if (card.level === "roof_terrace") return "roof_terrace";
    if (typeof card.level === "number") return String(card.level);
  }
  return "";
}

// Un DXF est annoncé par le navigateur comme « image/vnd.dxf » : le donner à une balise <img>
// affichait une vignette cassée. Seuls les formats qu'un navigateur sait réellement peindre ont
// droit à une miniature ; les autres gardent l'icône de document.
const DISPLAYABLE_THUMBNAILS = /^image\/(png|jpeg|jpg|webp|gif|avif|svg\+xml)$/i;

/** Ce qu'une page apporte RÉELLEMENT, en français : la règle métier est invisible sans cela, et
 *  c'est pourtant elle qui empêche une fondation de créer des murs ou un faux plafond de remplacer
 *  la maçonnerie (ticket « PDF MULTIPAGE », § priorité de vérité). */
const CONTRIBUTION_LABELS: Record<string, string> = {
  xy: "murs, pièces et ouvertures",
  z: "hauteurs et altitudes",
  openings_control: "contrôle des ouvertures",
  openings_detail: "détail des menuiseries",
  ceiling_height: "hauteur sous plafond",
  site: "implantation",
  exterior: "terrain, piscine, terrasses, cheminements, plantations",
  local_detail: "détail local",
};

const LEVEL_VALUE = (document: ProjectDocument): string => {
  // Même règle que choiceValueFor : le type d'abord, le niveau ensuite — et seulement pour un plan.
  if (document.type === "site_plan") return "site";
  if (document.type === "elevation") return "elevation";
  if (document.type === "section") return "section";
  if (document.type === "reference_image") return "reference";
  if (document.type === "floor_plan" || document.type === "roof_plan") {
    if (document.level === "roof") return "roof";
    if (document.level === "roof_terrace") return "roof_terrace";
    if (typeof document.level === "number") return String(document.level);
  }
  return "";
};

/** `projectId` peut être `null` au tout début du parcours « Nouveau projet » : le projet n'est créé
 *  qu'au premier dépôt réel de fichier (`ensureProjectId`), jamais à la simple visite de la page.
 *  Tous les documents rejoignent ensuite CE projet — jamais un projet par document. */
export function ProjectDocumentsPanel({ projectId, onRebuilt, ensureProjectId, ctaLabel = "Reconstruire la scène 3D ↗", busyLabel = "Reconstruction…", title = "Documents du projet", accept = ".pdf,.png,.jpg,.jpeg,.webp,.svg,.dxf,.dwg,.ifc,application/pdf,image/*", formatsLabel = "PDF · PNG · JPG · WEBP · SVG · DXF · DWG · IFC" }: {
  projectId: string | null;
  onRebuilt?: (projectId: string) => void;
  ensureProjectId?: () => Promise<string | null>;
  ctaLabel?: string;
  busyLabel?: string;
  title?: string;
  /** Formats RÉELLEMENT acceptés par ce serveur (voir architecture-formats-server.ts) : la zone de
   *  dépôt ne doit jamais annoncer un format qu'aucun adapter ne sait traiter. */
  accept?: string;
  formatsLabel?: string;
}) {
  const ui = useTranslations();

  const [documents, setDocuments] = useState<ProjectDocument[]>([]);
  // Progression RÉELLE du dépôt : les fichiers partent un par un, ce compteur est donc un vrai
  // nombre de documents effectivement enregistrés — jamais une estimation (ticket « PROGRESSION
  // RÉELLE » : ne jamais inventer de pourcentage).
  const [uploadProgress, setUploadProgress] = useState<{ done: number; total: number } | null>(null);
  /** Octets réellement partis pour le document en cours d'envoi. */
  const [bytes, setBytes] = useState<{ loaded: number; total: number | null; filename: string } | null>(null);
  const [startedAt, setStartedAt] = useState<number | null>(null);
  // Le projet créé au premier dépôt (parcours « Nouveau projet »). L'identifiant EFFECTIF est
  // dérivé, jamais recopié dans un état synchronisé par effet.
  const [createdId, setCreatedId] = useState<string | null>(null);
  const activeId = projectId ?? createdId;
  const [readiness, setReadiness] = useState<Readiness>({ ready: false, pending: [] });
  const [busy, setBusy] = useState<"idle" | "upload">("idle");
  const [error, setError] = useState<string | null>(null);
  const [nativeNotice, setNativeNotice] = useState<string | null>(null);
  const [dragging, setDragging] = useState(false);
  // Planches multi-vues détectées, en attente de validation, et les choix en cours.
  const [pending, setPending] = useState<PendingViews[]>([]);
  const [choices, setChoices] = useState<Record<string, ViewChoice>>({});
  const [importingViews, setImportingViews] = useState<string | null>(null);
  const [readingViews, setReadingViews] = useState(false);
  const [updatingDocuments, setUpdatingDocuments] = useState(false);
  const documentUpdateInFlight = useRef(false);
  const viewImportInFlight = useRef(false);
  const rebuildRef = useRef<HTMLDivElement>(null);
  const [bim, setBim] = useState<Record<string, BimSummary>>({});
  const inputRef = useRef<HTMLInputElement>(null);

  const apply = useCallback((payload: { documents?: ProjectDocument[]; readiness?: Readiness }) => {
    if (payload.documents) setDocuments(payload.documents);
    if (payload.readiness) setReadiness(payload.readiness);
  }, []);

  /** Ce que le fichier contenait réellement, traité une seule fois par document : vues liées
   *  automatiquement quand TOUS leurs rôles proposés sont sûrs, sinon mise en attente de
   *  validation. Un DWG multi-dessins ne demande JAMAIS un rôle pour le fichier entier : ses
   *  régions sont proposées chacune avec sa miniature. */
  const autoLinked = useRef<Set<string>>(new Set());
  const considerViews = useCallback(async (target: string, document: ProjectDocument, views: {
    multiple?: boolean; views?: CADViewCard[]; bim?: BimSummary; pdf?: boolean; pages?: number;
    ignored?: Array<{ page: number; label: string }>;
  } | null) => {
    if (!views || autoLinked.current.has(document.id)) return;
    if (views.bim) setBim((current) => ({ ...current, [document.id]: views.bim as BimSummary }));
    const cards = Array.isArray(views.views) ? views.views as CADViewCard[] : [];
    if (views.multiple === true && cards.length > 1) {
      // Les vues que la lecture propose d'exploiter sont-elles TOUTES sûres ? Alors la planche
      // continue toute seule — la confirmation ne se demande que pour les régions réellement
      // ambiguës, et il faut au moins un niveau exploitable pour que « continuer » veuille dire
      // quelque chose.
      const selected = cards.filter((card) => card.selected);
      const allSure = selected.length > 0 && selected.every((card) => card.confidence >= 0.8);
      const hasLevel = selected.some((card) => (card.type === "floor_plan" || card.type === "roof_plan") && card.level !== null && card.level !== undefined);
      if (allSure && hasLevel && !document.confirmedByUser) {
        autoLinked.current.add(document.id);
        const response = await fetch(`/api/projects/${target}/documents/${document.id}/vues`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ views: cards.map((card) => ({ id: card.id, name: card.name, selected: card.selected === true, type: card.type, level: card.level })) }),
        }).catch(() => null);
        const payload = response && response.ok ? await response.json().catch(() => null) : null;
        if (payload) { apply(payload); return; }
        // Une erreur de rattachement ne doit pas faire disparaître les pages reconnues.
        // Garder la sélection disponible pour une confirmation et une nouvelle tentative.
        autoLinked.current.delete(document.id);
      }
      setPending((current) => (current.some((entry) => entry.documentId === document.id) ? current : [...current, { documentId: document.id, filename: document.filename, cards, pdf: views.pdf === true, pages: views.pages, ignored: views.ignored }]));
      setChoices((current) => {
        const next = { ...current };
        for (const card of cards) next[`${document.id}:${card.id}`] = { selected: card.selected, value: choiceValueFor(card) };
        return next;
      });
      return;
    }
    // UN SEUL dessin, mais un rôle SUR que le nom du fichier ne disait pas : le document devient
    // ce dessin (vue liée à son fichier), au lieu de rester « autre document » bloqué sans plan
    // de niveau. Un dessin au rôle incertain reste à confirmer — jamais deviné.
    if (views.multiple === false && cards.length === 1 && !document.confirmedByUser && needsConfirmation(document)) {
      const card = cards[0];
      if ((card.type === "floor_plan" || card.type === "roof_plan") && card.level !== null && card.level !== undefined && card.confidence >= 0.8) {
        autoLinked.current.add(document.id);
        const response = await fetch(`/api/projects/${target}/documents/${document.id}/vues`, {
          method: "POST", headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ views: [{ id: card.id, name: card.name, selected: true, type: card.type, level: card.level }] }),
        }).catch(() => null);
        const payload = response && response.ok ? await response.json().catch(() => null) : null;
        if (payload) apply(payload);
        else {
          autoLinked.current.delete(document.id);
          setPending((current) => current.some(entry => entry.documentId === document.id) ? current : [...current, { documentId: document.id, filename: document.filename, cards, pdf: views.pdf === true, pages: views.pages }]);
        }
      }
    }
  }, [apply]);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/documents`)
      .then((response) => (response.ok ? response.json() : Promise.reject(new Error("list"))))
      .then(async (payload) => {
        if (cancelled) return;
        apply(payload);
        setReadingViews(true);
        // LIASSES DÉJÀ DÉPOSÉES (ticket « PDF MULTIPAGE ») : la décomposition en pages n'existait
        // pas quand ces fichiers ont été envoyés. Les redemander ici évite d'avoir à re-déposer un
        // dossier de 22 pages pour bénéficier du correctif — et ne coûte rien quand le PDF n'a
        // qu'une page utile (le serveur répond alors `multiple: false`). Les PLANCHES CAD déjà
        // déposées suivent la même règle : un DWG multi-dessins bloqué au rôle « à préciser »
        // récupère ses régions sans re-dépôt.
        const list = Array.isArray(payload.documents) ? payload.documents as ProjectDocument[] : [];
        for (const document of list) {
          if (cancelled) return;
          if (document.isViewSource || document.sourceDocumentId) continue;
          const cad = /\.(dwg|dxf)$/i.test(document.filename) || /acad|vnd\.dwg|vnd\.dxf|application\/dxf/i.test(document.mimeType);
          if (document.mimeType !== "application/pdf" && !cad) continue;
          const views = await fetch(`/api/projects/${projectId}/documents/${document.id}/vues`)
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => null);
          if (cancelled) return;
          await considerViews(projectId, document, views);
        }
      })
      .catch(() => { /* dossier illisible : la zone de dépôt reste utilisable */ })
      .finally(() => { if (!cancelled) setReadingViews(false); });
    return () => { cancelled = true; };
  }, [projectId, apply, considerViews]);

  const upload = useCallback(async (dropped: File[]) => {
    // UN FICHIER NATIF (ArchiCAD, Revit, SketchUp, Blender…) n'est pas envoyé pour être refusé : on
    // dit tout de suite quel export faire, et les autres fichiers de la sélection continuent.
    const guidance = dropped.map((file) => nativeFormatGuidance(file.name)).filter((entry) => entry !== null);
    const files = dropped.filter((file) => nativeFormatGuidance(file.name) === null);
    if (guidance.length > 0) setNativeNotice(guidance.map((entry) => entry.message).join(" ")); else setNativeNotice(null);
    if (files.length === 0) return;
    setBusy("upload"); setError(null); setStartedAt(Date.now()); setUploadProgress({ done: 0, total: files.length });
    // Le projet est créé MAINTENANT, au premier fichier réellement déposé — et une seule fois :
    // les documents suivants rejoignent le même projet.
    let target = activeId;
    if (!target && ensureProjectId) {
      target = await ensureProjectId();
      if (target) setCreatedId(target);
    }
    if (!target) { setError("Impossible de créer le projet pour le moment."); setBusy("idle"); setUploadProgress(null); return; }
    try {
      // Un fichier par requête : chaque document apparaît dans la liste dès qu'il est réellement
      // enregistré, et le compteur affiché correspond à ce qui est arrivé sur le serveur.
      for (let index = 0; index < files.length; index += 1) {
        const file = files[index];
        // Refus IMMÉDIAT côté navigateur : inutile de faire monter 40 Mo pour se les faire refuser
        // à l'arrivée. Le message est le même que celui du serveur — une seule règle, une seule
        // formulation (voir upload-errors.ts).
        if (file.size > MAX_DOCUMENT_BYTES) {
          setError(uploadErrorMessage({ kind: "http", status: 413, filename: file.name, fileBytes: file.size }));
          break;
        }
        setBytes({ loaded: 0, total: file.size, filename: file.name });
        // XMLHttpRequest et non fetch : c'est la seule façon de connaître les octets RÉELLEMENT
        // envoyés (voir upload-request.ts). Pour un fichier de 17 Mo, l'attente devient lisible.
        const outcome = await uploadProjectDocument({
          projectId: target,
          file,
          onProgress: (loaded, total) => setBytes({ loaded, total: total ?? file.size, filename: file.name }),
        });
        if (!outcome.ok) { setError(uploadErrorMessage(outcome.failure ?? { kind: "network" })); break; }
        const payload = outcome.payload ?? {};
        apply(payload);
        setUploadProgress({ done: index + 1, total: files.length });
        setBytes(null);
        // Le fichier vient d'être enregistré : on demande au serveur ce qu'il contient RÉELLEMENT.
        // Un seul dessin sûr -> il devient ce dessin, le parcours reste automatique. Plusieurs ->
        // régions proposées (automatiquement liées si tous leurs rôles sont sûrs, sinon en attente
        // de validation), et rien n'est importé entre-temps sans validation.
        const added = Array.isArray(payload.documents) ? (payload.documents as ProjectDocument[]).at(-1) : undefined;
        if (added) {
          const views = await fetch(`/api/projects/${target}/documents/${added.id}/vues`)
            .then((response) => (response.ok ? response.json() : null))
            .catch(() => null);
          await considerViews(target, added, views);
        }
      }
    } catch (error) {
      // On n'arrive ici que si QUELQUE CHOSE D'AUTRE que l'envoi a échoué (création du projet,
      // lecture des vues) : l'envoi lui-même rend un échec typé, jamais une exception. Plus aucun
      // message n'accuse la connexion sans preuve.
      setError(error instanceof Error && error.message.length > 0 ? error.message : "Le dépôt n’a pas abouti — réessayez.");
    }
    finally { setBusy("idle"); setUploadProgress(null); setBytes(null); setStartedAt(null); }
  }, [activeId, ensureProjectId, apply, considerViews]);

  const patch = useCallback(async (patches: Array<{ id: string; type?: string; level?: unknown; order?: number; filename?: string }>) => {
    if (!activeId || documentUpdateInFlight.current) return false;
    documentUpdateInFlight.current = true;
    setUpdatingDocuments(true);
    setError(null);
    try {
      const response = await fetch(`/api/projects/${activeId}/documents`, { method: "PATCH", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ documents: patches }) });
      const payload = await response.json();
      if (response.ok) { apply(payload); return true; }
      setError(payload.error ?? "Mise à jour impossible.");
      return false;
    } catch { setError("Mise à jour impossible."); return false; }
    finally { documentUpdateInFlight.current = false; setUpdatingDocuments(false); }
  }, [activeId, apply]);

  const remove = useCallback(async (documentId: string) => {
    try {
      const response = await fetch(`/api/projects/${activeId}/documents/${documentId}`, { method: "DELETE" });
      if (response.ok) apply(await response.json());
    } catch { setError("Suppression impossible."); }
  }, [activeId, apply]);

  const move = useCallback((index: number, delta: number) => {
    const next = [...documents];
    const target = index + delta;
    if (target < 0 || target >= next.length) return;
    [next[index], next[target]] = [next[target], next[index]];
    setDocuments(next);
    void patch(next.map((document, order) => ({ id: document.id, order })));
  }, [documents, patch]);

  const setRole = useCallback((document: ProjectDocument, value: string) => {
    const choice = LEVEL_CHOICES.find((item) => item.value === value);
    if (!choice) return;
    void patch([{ id: document.id, type: choice.type, level: choice.level }]);
  }, [patch]);

  const importViews = useCallback(async (group: PendingViews) => {
    if (!activeId || viewImportInFlight.current) return;
    setError(null);
    // TOUTES les cartes sont envoyées, pas seulement les cochées : une page non exploitée reste
    // attachée au dossier (ticket « PDF MULTIPAGE RASTER », §6), et le serveur a besoin de son
    // libellé pour la nommer comme l'utilisateur l'a vue.
    const chosen = group.cards.map((card) => {
      const choice = choices[`${group.documentId}:${card.id}`] ?? { selected: card.selected, value: choiceValueFor(card) };
      const role = LEVEL_CHOICES.find((item) => item.value === choice.value);
      return { id: card.id, name: card.name, selected: choice.selected === true, ...(role ? { type: role.type, level: role.level } : {}) };
    });
    if (!chosen.some((card) => card.selected)) { setError("Cochez au moins une page à exploiter : les autres resteront attachées au dossier comme références."); return; }
    viewImportInFlight.current = true;
    setImportingViews(group.documentId);
    try {
      const response = await fetch(`/api/projects/${activeId}/documents/${group.documentId}/vues`, {
        method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ views: chosen }),
      });
      const payload = await response.json();
      if (!response.ok) { setError(payload.error ?? "Import des vues impossible."); return; }
      apply(payload);
      autoLinked.current.add(group.documentId);
      setPending((current) => current.filter((entry) => entry.documentId !== group.documentId));
      requestAnimationFrame(() => rebuildRef.current?.scrollIntoView({ block: "center" }));
    } catch { setError("Import des vues impossible."); }
    finally { viewImportInFlight.current = false; setImportingViews(null); }
  }, [activeId, choices, apply]);

  // LE LANCEMENT ET LE SUIVI VIVENT DANS RebuildLauncher (ticket « STUDIO : RELANCER LA
  // RECONSTRUCTION DU DOSSIER », point 2). Le même composant sert ici et dans le panneau Sources du
  // Studio : job asynchrone, étapes réelles, idempotence, reprise après rechargement, et la
  // confirmation qui annonce ce que le clic va recalculer — et ce qu'il va coûter.
  // Une planche dont les vues attendent d'être choisies n'est PAS un document au rôle incertain :
  // demander « est-ce une image de référence ? » pendant qu'on propose ses dessins serait une
  // deuxième question, contradictoire avec la première.
  const awaiting = new Set(pending.map((group) => group.documentId));
  const uncertain = analysableDocuments(documents).filter((document) => !awaiting.has(document.id) && needsConfirmation(document));
  const attachedPdfPages = documents.filter((document) => document.sourceDocumentId && document.mimeType === "application/pdf").length;
  const missingLevel = uncertain.some((document) => document.type === "floor_plan" && document.level === null);
  const confirmRoles = async () => {
    if (missingLevel || uncertain.length === 0) return;
    // Les pages rattachées lors de la réouverture n'ont plus de sélection à importer.
    // Confirmer leurs rôles conserve leurs identifiants, leurs types et leurs niveaux.
    if (await patch(uncertain.map((document) => ({ id: document.id })))) {
      requestAnimationFrame(() => rebuildRef.current?.scrollIntoView({ block: "center" }));
    }
  };
  const summary = summariseDocuments(documents);

  return <section className="documents-panel">
    <div className="subhead"><h2>{ui(title)}</h2><p>{ui("RDC, étages, toiture, plan masse, façades, coupes, références — tout dans le même projet.")}</p></div>

    <label
      className={`documents-drop${dragging ? " is-dragging" : ""}`}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={() => setDragging(false)}
      onDrop={(event) => { event.preventDefault(); setDragging(false); void upload(Array.from(event.dataTransfer.files)); }}
    >
      {/* Les fichiers natifs restent sélectionnables : c'est en les choisissant qu'on apprend quel export faire. */}
      <input ref={inputRef} type="file" multiple accept={`${accept},.pln,.pla,.rvt,.rfa,.skp,.blend,.vwx,.3dm,.dgn`} hidden
        onChange={(event) => { const files = Array.from(event.target.files ?? []); event.target.value = ""; void upload(files); }} />
      <Icon name="plan" size={30} />
      <strong>{ui("Déposez tous les documents de votre projet")}</strong>
      <span>{ui(formatsLabel)} {ui(" — plusieurs à la fois, en une seule sélection. ")}{MAX_DOCUMENT_MB} {ui(" Mo par document.")}</span>
      <span>{ui("ArchiCAD, Revit, SketchUp, Vectorworks, Blender : exportez en IFC (maquette complète) ou en DWG / PDF (plans).")}</span>
      {nativeNotice && <span role="alert" data-testid="native-format-notice" className="upload-error">{nativeNotice}</span>}
      <Button type="button" variant="secondary" onClick={() => inputRef.current?.click()}>{ui(busy === "upload" ? "Dépôt en cours…" : "Choisir des fichiers")}</Button>
    </label>

    {error && pending.length === 0 && <p className="upload-error" role="alert">{ui(error)}</p>}

    {/* Dépôt : les octets RÉELLEMENT envoyés pour le document en cours, et le compte des documents
        déjà enregistrés. Aucun pourcentage n'est affiché quand les octets ne sont pas mesurables —
        un faux pourcentage vaut moins qu'un indicateur indéterminé. */}
    {bytes && <OperationProgress
      label={ui("{0}{1}", formatUploadProgress(bytes.loaded, bytes.total, bytes.filename), uploadProgress && uploadProgress.total > 1 ? ` — document ${uploadProgress.done + 1} sur ${uploadProgress.total}` : "")}
      steps={[]} percent={uploadPercent(bytes.loaded, bytes.total) ?? undefined} startedAt={startedAt} compact />}
    {!bytes && uploadProgress && <OperationProgress label={ui(uploadProgress.done === uploadProgress.total ? "Lecture des pages du dossier…" : ui("Dépôt des documents — {0} sur {1}", uploadProgress.done, uploadProgress.total))} steps={[]} percent={uploadProgress.done === uploadProgress.total ? undefined : (uploadProgress.done / uploadProgress.total) * 100} startedAt={startedAt} compact />}
    {readingViews && !uploadProgress && <OperationProgress label={ui("Lecture des pages du dossier…")} steps={[]} startedAt={null} compact />}

    {/* Planche multi-vues : rien n'est importé avant que l'utilisateur ait vu et coché. */}
    {pending.map((group) => <div key={group.documentId} className="views-panel" data-testid="cad-views">
      <div className="views-head">
        <strong>{group.pdf
          ? <>{group.pages ?? group.cards.length} {ui(" pages détectées — confirmez votre dossier")}</>
          : <>{ui("Nous avons détecté plusieurs plans dans ce fichier ")}{ui(group.filename.toLowerCase().endsWith(".dwg") ? "DWG" : "CAD")}{ui(". Confirmez leur rôle.")}</>}</strong>
        <span>{group.filename} — {group.cards.length} {ui(group.pdf ? "pages à vérifier" : "dessins détectés sur la même planche")}{ui(". Vérifiez le rôle et le niveau de chacune : chaque page devient un document de CE projet, sans jamais recopier le fichier.")}{ui(group.pdf ? " Une page non exploitée reste attachée au dossier comme référence — elle n\u2019alimente simplement pas la géométrie." : "")}</span>
        {group.pdf && (group.ignored?.length ?? 0) > 0 && (
          <span className="views-ignored">{ui("Écartées : ")}{ui(group.ignored!.map((entry) => `p.${entry.page} ${entry.label}`).join(" · "))}.</span>
        )}
      </div>
      <div className="views-toolbar">
        <p>{ui("Vérifiez les pages sélectionnées, puis ajoutez-les au dossier pour préparer la 3D. Leurs rôles sont déjà proposés ci-dessous.")}</p>
        <Button type="button" onClick={() => void importViews(group)} disabled={importingViews !== null || busy !== "idle" || readingViews} data-testid="import-views">
          {ui(importingViews === group.documentId ? "Ajout des pages…" : group.pdf ? "Ajouter les pages au dossier" : "Importer les vues sélectionnées")}
        </Button>
        {error && <p className="upload-error" role="alert">{ui(error)}</p>}
      </div>
      <ul className="views-grid" aria-label={ui(group.pdf ? "Pages du PDF à vérifier" : "Vues à vérifier")} tabIndex={0} aria-busy={importingViews === group.documentId}>
        {group.cards.map((card) => {
          const key = `${group.documentId}:${card.id}`;
          const choice = choices[key] ?? { selected: card.selected, value: choiceValueFor(card) };
          return <li key={card.id} className={`view-card${choice.selected ? " is-selected" : ""}`} data-view={card.id}>
            <label className="view-pick">
              <input type="checkbox" checked={choice.selected} disabled={importingViews !== null}
                onChange={(event) => setChoices((current) => ({ ...current, [key]: { ...choice, selected: event.target.checked } }))} />
              <span>{ui(choice.selected ? "Exploitée" : "Non exploitée")}</span>
            </label>
            <span className="view-preview" aria-hidden="true">
              {card.preview
                // eslint-disable-next-line @next/next/no-img-element -- aperçu SVG tracé localement, jamais un fichier distant
                ? <img src={card.preview} alt="" />
                : <Icon name="plan" size={22} />}
            </span>
            <strong className="view-name">{card.name}</strong>
            <small className="view-reason">{ui(card.reason)}</small>
            {card.page === undefined
              ? <small className="view-counts">{card.counts.lines + card.counts.polylines} {ui(" traits · ")}{ui(card.layers.slice(0, 3).join(", "))}{ui(card.layers.length > 3 ? "…" : "")}</small>
              : <small className="view-counts">
                  {ui(card.pageTypeLabel)}{ui(card.scale ? ` · ${card.scale}` : "")}
                  {/* L'OUVRAGE, quand la page en nomme un autre que le bâtiment principal : c'est
                      ce qui empêche de fondre la loge du gardien dans la villa. */}
                  {card.structure ? <em className="view-structure"> · {ui(card.structure)}</em> : ""}
                  {ui((card.contributionAllowed?.length ?? 0) > 0 ? ui(" · apporte : {0}", card.contributionAllowed!.map((item) => CONTRIBUTION_LABELS[item] ?? item).join(", ")) : " · n'alimente pas la géométrie")}
                </small>}
            <select className="documents-role" aria-label={ui("Rôle de la vue {0}", card.name)} value={choice.value} disabled={importingViews !== null}
              onChange={(event) => setChoices((current) => ({ ...current, [key]: { selected: true, value: event.target.value } }))}>
              {/* Le vocabulaire des rôles ne contient ni « repérage menuiserie » ni « faux plafond » :
                  plutôt que d'afficher « À préciser… » sur une page dont le rôle est parfaitement
                  lu, on affiche CE rôle — et la liste reste ouverte pour le corriger. */}
              <option value="" disabled>{ui(card.pageTypeLabel ?? "À préciser…")}</option>
              {LEVEL_CHOICES.map((item) => <option key={item.value} value={item.value}>{ui(item.label)}</option>)}
            </select>
          </li>;
        })}
      </ul>
      <div className="views-footer">
        <span>{ui("Le fichier d'origine reste dans le dossier : rien n'est supprimé, et aucune page n'est perdue.")}</span>
        <span className="views-buttons">
          <Button type="button" variant="secondary" disabled={importingViews !== null} onClick={() => setPending((current) => current.filter((entry) => entry.documentId !== group.documentId))}>{ui("Plus tard")}</Button>
        </span>
      </div>
    </div>)}

    {documents.length > 0 && <>
      {pending.length === 0 && attachedPdfPages > 0 && !readingViews && (
        <p className="documents-summary" role="status" data-testid="pages-attached">
          {attachedPdfPages} {ui(" page")}{ui(attachedPdfPages > 1 ? "s" : "")} {ui(" déjà ajoutée")}{ui(attachedPdfPages > 1 ? "s" : "")} {ui(" au dossier. ")}{ui(uncertain.length > 0 ? "Vérifiez et confirmez les rôles proposés pour préparer la 3D." : readiness.ready ? "Vous pouvez passer à la création du bâtiment 3D." : "Vérifiez les rôles et niveaux ci-dessous pour préparer la 3D.")}
        </p>
      )}
      {uncertain.length > 0 && pending.length === 0 && !readingViews && (
        <div className="documents-notice documents-confirmation" data-testid="confirm-document-roles">
          <p role="status">{uncertain.length} {ui(" document")}{ui(uncertain.length > 1 ? "s" : "")} {ui(" à confirmer. Vérifiez leurs rôles dans la liste ci-dessous ; vous pouvez les corriger avant de valider.")}</p>
          <Button type="button" onClick={() => void confirmRoles()} disabled={missingLevel || updatingDocuments || busy !== "idle"} data-testid="confirm-roles">
            {ui(updatingDocuments ? "Confirmation…" : "Confirmer les rôles proposés")}
          </Button>
          {missingLevel && <p>{ui("Précisez d'abord le niveau de chaque plan dans la liste : RDC, étage ou sous-sol.")}</p>}
        </div>
      )}
      <details className="documents-details" open={documents.length <= 8 || uncertain.length > 0}>
      <summary>{documents.length} {ui(" document")}{ui(documents.length > 1 ? "s" : "")} {ui(" dans le dossier — voir les rôles et niveaux")}</summary>
      <ul className="documents-list">
        {documents.map((document, index) => {
          const pendingViews = awaiting.has(document.id);
          const unsure = !pendingViews && needsConfirmation(document);
          return <li key={document.id} className={`documents-row${unsure ? " is-unsure" : ""}`} data-document={document.id}>
            <span className="documents-order">{ui(String(index + 1).padStart(2, "0"))}</span>
            <span className="documents-thumb" aria-hidden="true">
              {DISPLAYABLE_THUMBNAILS.test(document.mimeType)
                // eslint-disable-next-line @next/next/no-img-element -- fichier privé servi par une route authentifiée, jamais optimisable par next/image
                ? <img src={`/api/projects/${document.projectId}/documents/${document.id}`} alt="" loading="lazy" />
                : <Icon name="plan" size={20} />}
            </span>
            <span className="documents-name">
              <strong>{document.filename}</strong>
              <small>
                {pendingViews
                  ? <>{ui("Planche multi-vues — choisissez ci-dessus les dessins à importer")}</>
                  : document.isViewSource
                  // Le fichier d'origine d'une planche découpée : il reste là, mais ce sont ses vues
                  // qui portent la géométrie — le dire évite de croire qu'il a été ignoré par erreur.
                  ? <>{ui("Fichier source — ses vues sont listées ci-dessous, il n'est pas analysé tel quel")}</>
                  : unsure
                    ? <>{ui("Nous pensons que c'est : ")}<em>{ui(DOCUMENT_TYPE_LABELS[document.type])}</em> {ui(" — confirmez")}</>
                    : <>{ui(document.viewName ? ui("Vue « {0} » · ", document.viewName) : "")}{ui(DOCUMENT_TYPE_LABELS[document.type])}{ui(document.confirmedByUser ? " · confirmé" : "")}</>}
                {ui(" · ")}{Math.max(1, Math.round(document.byteSize / 1024))} {ui(" Ko")}</small>
            </span>
            {document.isViewSource || pendingViews
              ? <span className="documents-role documents-role-static">{ui(pendingViews ? "Vues à choisir" : "Planche découpée")}</span>
              : <select className="documents-role" aria-label={ui("Rôle de {0}", document.filename)} value={LEVEL_VALUE(document)} disabled={updatingDocuments} onChange={(event) => setRole(document, event.target.value)}>
                  <option value="" disabled>{ui(document.type === "other" ? "Autre document" : "À préciser…")}</option>
                  {LEVEL_CHOICES.map((choice) => <option key={choice.value} value={choice.value}>{ui(choice.label)}</option>)}
                </select>}
            <span className="documents-actions">
              <button type="button" aria-label={ui("Monter")} disabled={index === 0 || updatingDocuments} onClick={() => move(index, -1)}>↑</button>
              <button type="button" aria-label={ui("Descendre")} disabled={index === documents.length - 1 || updatingDocuments} onClick={() => move(index, 1)}>↓</button>
              <button type="button" aria-label={ui("Supprimer {0}", document.filename)} disabled={updatingDocuments} data-action="delete" onClick={() => void remove(document.id)}><Icon name="trash" size={14} /></button>
            </span>
          </li>;
        })}
      </ul>
      </details>

      {/* Résumé AVANT lancement (point 6) : ce que le dossier contient réellement. */}
      <p className="documents-summary" data-field="summary">{ui(describeDocumentSet(summary).join(" · "))}</p>

      {/* Maquette BIM : ce que le MODÈLE contient, lu dans le fichier (ticket IFC). */}
      {documents.filter((document) => bim[document.id]).map((document) => {
        const model = bim[document.id];
        return <p key={document.id} className="documents-bim" data-field="bim-summary">
          <strong>{ui(describeBim(model))}</strong>
          <small>
            {ui(model.schema ? `${model.schema} · ` : "")}{ui(model.project ? `${model.project} · ` : "")}
            {ui("Niveaux lus : ")}{ui(model.levelNames.join(" → "))}
            {ui(model.elements > 0 ? ui(" · {0} objet{1} (dalles, toiture, escaliers…)", model.elements, model.elements > 1 ? "s" : "") : "")}
          </small>
          {/* Ce qui n'a pas pu être reconstruit, dit AVANT la création du projet. */}
          {(model.notes ?? []).map((note) => <small key={note} className="documents-bim-note">{ui(note)}</small>)}
        </p>;
      })}

      {/* Contrôle 2D de la géométrie RÉELLEMENT lue sur les pages vectorielles (ticket « PDF
          VECTORIEL »), avant toute construction 3D. Ne s'affiche que s'il y a une page de plan PDF
          à contrôler. */}
      {activeId && <PlanGeometryViewer projectId={activeId} documents={documents} />}

      <div ref={rebuildRef}>
      {pending.length === 0 && busy === "idle" && !readingViews && <RebuildLauncher
        projectId={activeId}
        disabled={!readiness.ready || busy !== "idle" || updatingDocuments}
        ctaLabel={ctaLabel}
        busyLabel={busyLabel}
        {...(onRebuilt ? { onRebuilt } : {})}
        aside={readiness.ready
          ? <p className="documents-ready">{ui("Dossier prêt : les plans de niveau seront analysés puis empilés en un seul bâtiment.")}</p>
          : <p className="documents-blocked">{ui(readiness.reason)}</p>}
      />}
      </div>
    </>}
  </section>;
}
