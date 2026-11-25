"use client";
import { useEffect, useId, useRef, useState } from "react";
import { createPortal } from "react-dom";
import type { Coordinate, ProjectPlan } from "@/types";
import type { PartitionSuggestion } from "@/lib/plan-import/partition-recovery";
import type { ArchitectureSourcesResponse } from "@/lib/architecture/architecture-sources-handler";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import { Icon } from "@/components/ui/Icon";

function frameFor(points: Coordinate[], margin = 1.2) {
  const xs = points.map(p => p.x), ys = points.map(p => p.y);
  const minX = Math.min(...xs), maxX = Math.max(...xs), minY = Math.min(...ys), maxY = Math.max(...ys);
  const size = Math.max(maxX - minX, maxY - minY, 3) * margin;
  return { x: (minX + maxX - size) / 2, y: (minY + maxY - size) / 2, size };
}

function Drawing({ plan, suggestion, whole = false }: { plan: ProjectPlan; suggestion: PartitionSuggestion; whole?: boolean }) {
  const ui = useTranslations();
  const labels = (plan.documentedSpaces ?? []).filter(space => suggestion.separates.includes(space.label));
  const points = whole ? plan.walls.flatMap(wall => [wall.start, wall.end]) : [suggestion.start, suggestion.end, suggestion.source.start, suggestion.source.end, ...labels.map(space => space.point)];
  const frame = frameFor(points, whole ? 1.12 : 1.8);
  return <svg className="partition-drawing" viewBox={`${frame.x} ${frame.y} ${frame.size} ${frame.size}`} role="img" aria-label={ui("Extrait du plan : séparation proposée entre {0} et {1}", ...suggestion.separates)} data-field="suggestion-plan">
    {plan.rooms.map(room => room.polygon && <polygon key={room.id} points={room.polygon.map(p => `${p.x},${p.y}`).join(" ")} fill="#e8eee6" />)}
    {plan.walls.map(wall => <line key={wall.id} x1={wall.start.x} y1={wall.start.y} x2={wall.end.x} y2={wall.end.y} stroke="#344c44" strokeWidth={Math.max(wall.thickness ?? .1, frame.size * .003)} strokeLinecap="round" />)}
    <line x1={suggestion.source.start.x} y1={suggestion.source.start.y} x2={suggestion.source.end.x} y2={suggestion.source.end.y} stroke="#2563a0" strokeWidth={6} vectorEffect="non-scaling-stroke" data-field="suggestion-source" />
    <line x1={suggestion.start.x} y1={suggestion.start.y} x2={suggestion.end.x} y2={suggestion.end.y} stroke="#bd4b22" strokeWidth={4} strokeDasharray="9 6" vectorEffect="non-scaling-stroke" data-field="suggestion-preview" />
    {labels.map((space, index) => <text key={`${space.label}-${index}`} x={space.point.x} y={space.point.y} textAnchor="middle" fontSize={frame.size * .032} fill="#152c24" stroke="white" strokeWidth={frame.size * .008} paintOrder="stroke" fontWeight={600}>{space.label}</text>)}
  </svg>;
}

function Legend() {
  const ui = useTranslations();
  return <div className="partition-legend"><span><i />{ui("Murs reconstruits")}</span><span><i className="source" />{ui("Trait du document")}</span><span><i className="proposal" />{ui("Mur proposé")}</span></div>;
}

export function OriginalDocument({ projectId }: { projectId: string }) {
  const ui = useTranslations();
  const [documents, setDocuments] = useState<ArchitectureSourcesResponse["documents"]>([]);
  const [selected, setSelected] = useState("");
  const [status, setStatus] = useState("Chargement du dossier…");
  const [zoom, setZoom] = useState(1);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const controller = new AbortController();
    void (async () => {
      try {
        // This endpoint is read-only. Listing import documents may reconcile missing PDF pages.
        const response = await fetch(`/api/projects/${projectId}/architecture`, { signal: controller.signal });
        if (!response.ok) throw new Error();
        const data = await response.json() as ArchitectureSourcesResponse;
        if (controller.signal.aborted) return;
        const docs = data.documents.filter(doc => doc.mimeType === "application/pdf" || doc.mimeType?.startsWith("image/"));
        setDocuments(docs); setSelected(docs.find(doc => doc.type === "floor_plan")?.id ?? docs[0]?.id ?? "");
        setStatus(docs.length ? "" : "Aucun document image ou PDF disponible.");
      } catch { if (!controller.signal.aborted) setStatus("Le document n’a pas pu être chargé. Réessayez."); }
    })();
    return () => controller.abort();
  }, [projectId, attempt]);
  const doc = documents.find(entry => entry.id === selected);
  const url = doc ? `/api/projects/${projectId}/documents/${doc.id}` : "";
  const page = doc?.viewId?.match(/^p(\d+)$/)?.[1] ?? "1";
  return <div className="partition-original">
    <p>{ui("Comparez le même emplacement sur le document original. Le schéma de lecture n’est pas une copie de la feuille et ne montre pas tous ses détails.")}</p>
    {status && <p role="status">{ui(status)}{!documents.length && <button type="button" className="button button-secondary" onClick={() => { setStatus("Chargement du dossier…"); setAttempt(value => value + 1); }}>{ui("Réessayer")}</button>}</p>}
    {doc && <>
      <div className="partition-document-controls"><label>{ui("Document à comparer")}<select aria-label={ui("Document à comparer")} value={selected} onChange={event => { setSelected(event.target.value); setZoom(1); setFailed(false); }}>{documents.map(document => <option key={document.id} value={document.id}>{document.filename}</option>)}</select></label>
        <label>{ui("Grossissement")}<select aria-label={ui("Grossissement")} value={zoom} onChange={event => setZoom(Number(event.target.value))}>{[1, 1.5, 2, 3, 4].map(value => <option key={value} value={value}>{value * 100} %</option>)}</select></label>
        <a className="button button-secondary" href={url} target="_blank" rel="noopener noreferrer">{ui("Ouvrir le document")}</a>
      </div>
      <div className="partition-original-scroll" tabIndex={0} aria-label={ui("Document original")}>
        {failed ? <p role="alert">{ui("Aperçu indisponible. Utilisez « Ouvrir le document » pour le consulter.")}</p> :
          /* eslint-disable-next-line @next/next/no-img-element -- private architectural document, full-resolution zoom */
          <img key={selected} src={doc.mimeType === "application/pdf" ? `${url}?page=${page}` : url} alt={doc.filename} onError={() => setFailed(true)} style={{ width: `${zoom * 100}%`, maxWidth: "none" }} />}
      </div>
    </>}
  </div>;
}

function EnlargedPlan({ plan, suggestion, projectId, onClose }: { plan: ProjectPlan; suggestion: PartitionSuggestion; projectId: string; onClose: () => void }) {
  const ui = useTranslations();
  const dialog = useRef<HTMLDialogElement>(null);
  const id = useId();
  const [tab, setTab] = useState<"drawing" | "original">("drawing");
  const [whole, setWhole] = useState(false);
  const [zoom, setZoom] = useState(1);
  const drag = useRef<{ x: number; y: number; left: number; top: number } | null>(null);
  useEffect(() => {
    const element = dialog.current, previousFocus = document.activeElement as HTMLElement | null;
    element?.showModal();
    return () => { element?.close(); previousFocus?.focus(); };
  }, []);
  return createPortal(<dialog ref={dialog} className="partition-dialog" aria-labelledby={id} onCancel={event => { event.preventDefault(); onClose(); }} onClick={event => { if (event.target === event.currentTarget) onClose(); }}>
    <header><div><small>{ui("Comprendre avant de confirmer")}</small><h2 id={id}>{suggestion.separates.join(" · ")}</h2></div><button type="button" className="button button-secondary" onClick={onClose}>{ui("Fermer")}</button></header>
    <div className="partition-tabs" role="group" aria-label={ui("Vue de contrôle")}>
      <button type="button" aria-pressed={tab === "drawing"} onClick={() => setTab("drawing")}>{ui("Schéma de lecture")}</button>
      <button type="button" aria-pressed={tab === "original"} onClick={() => setTab("original")}>{ui("Document original")}</button>
    </div>
    {tab === "original" ? <OriginalDocument projectId={projectId} /> : <>
      <div className="partition-view-tools">
        <button type="button" className="button button-secondary" aria-pressed={whole} onClick={() => { setWhole(!whole); setZoom(1); }}>{ui(whole ? "Centrer sur la séparation" : "Voir le plan entier")}</button>
        <button type="button" className="button button-secondary" aria-label={ui("Dézoomer le plan")} disabled={zoom <= 1} onClick={() => setZoom(value => Math.max(1, value - .5))}>−</button>
        <output>{Math.round(zoom * 100)} %</output>
        <button type="button" className="button button-secondary" aria-label={ui("Zoomer le plan")} disabled={zoom >= 4} onClick={() => setZoom(value => Math.min(4, value + .5))}>+</button>
        <button type="button" className="button button-secondary" onClick={() => { setWhole(false); setZoom(1); }}>{ui("Recentrer")}</button>
      </div>
      <p className="partition-dialog-hint">{ui("Agrandissez avec +, puis faites défiler ou glissez pour déplacer le plan. Consultez aussi l’onglet Document original avant de décider.")}</p>
      <div className="partition-plan-scroll" tabIndex={0} aria-label={ui("Schéma de lecture")} onPointerDown={event => { if (event.pointerType !== "mouse" || event.button !== 0) return; drag.current = { x: event.clientX, y: event.clientY, left: event.currentTarget.scrollLeft, top: event.currentTarget.scrollTop }; event.currentTarget.setPointerCapture(event.pointerId); }} onPointerMove={event => { if (!drag.current) return; event.currentTarget.scrollLeft = drag.current.left - event.clientX + drag.current.x; event.currentTarget.scrollTop = drag.current.top - event.clientY + drag.current.y; }} onPointerUp={() => { drag.current = null; }} onPointerCancel={() => { drag.current = null; }} onLostPointerCapture={() => { drag.current = null; }}>
        <div style={{ width: `${zoom * 100}%`, height: `${zoom * 100}%` }}><Drawing plan={plan} suggestion={suggestion} whole={whole} /></div>
      </div>
      <Legend />
    </>}
    <footer>{ui("Fermez cet aperçu pour répondre. « Oui » ajoute le mur proposé ; « Non » ou « Je ne sais pas » enregistrent votre réponse sans ajouter de mur.")}</footer>
  </dialog>, document.body);
}

export function PartitionPlanView({ plan, suggestion, projectId }: { plan: ProjectPlan; suggestion: PartitionSuggestion; projectId: string }) {
  const ui = useTranslations();
  const [expanded, setExpanded] = useState(false);
  return <div className="partition-plan-view">
    <button type="button" className="partition-preview-button" onClick={() => setExpanded(true)} aria-label={ui("Agrandir le plan et comparer au document")}><Drawing plan={plan} suggestion={suggestion} /><span><Icon name="expand" size={16} />{ui("Agrandir et comparer")}</span></button>
    <Legend />
    {expanded && <EnlargedPlan plan={plan} suggestion={suggestion} projectId={projectId} onClose={() => setExpanded(false)} />}
  </div>;
}
