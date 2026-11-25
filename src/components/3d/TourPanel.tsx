"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import type { ResolvedLevel } from "@/lib/3d/types";
import type { TourPoint } from "@/lib/3d/tour";
import { DEFAULT_EYE_HEIGHT_M, sortedTourPoints, TOUR_LIMITS, TOUR_POINT_SUGGESTIONS } from "@/lib/3d/tour";
import { Icon } from "@/components/ui/Icon";

// Panneau « Visite 360° » (ticket « VISITE VIRTUELLE 360° »). Comme StructurePanel, il ne calcule
// rien : il déclenche des opérations d'édition (tour-point-*), donc annulables, sauvegardées avec
// le projet et refusées proprement quand elles ne tiennent pas.
//
// Placement : un point est posé à la position RÉELLE de la caméra du Studio, avec son orientation.
// C'est le geste le plus direct — on cadre ce qu'on veut montrer, on pose le point, et la visite
// démarrera exactement sur cette vue. Le niveau, la hauteur d'œil et l'orientation restent
// modifiables ensuite champ par champ.

export interface TourPanelApi {
  points: TourPoint[];
  levels: ResolvedLevel[];
  activeLevelId: string | null;
  /** Pose un point à la position/orientation courantes de la caméra du Studio. */
  onAddHere: (name: string, eyeHeight: number) => string | null;
  onUpdate: (pointId: string, patch: Partial<Omit<TourPoint, "id">>) => void;
  onDelete: (pointId: string) => void;
  onMove: (pointId: string, direction: -1 | 1) => void;
  /** Replace un point existant à la position/orientation courantes de la caméra. */
  onRelocate: (pointId: string) => void;
  /** Cadre la scène du Studio sur ce point, pour vérifier ce qu'il montre avant d'ouvrir la visite. */
  onPreview: (pointId: string) => void;
  onGeneratePanorama?: (pointId: string, signal: AbortSignal) => Promise<string | null>;
  tourHref: string | null;
}

function PointRow({ point, index, total, levels, api }: { point: TourPoint; index: number; total: number; levels: ResolvedLevel[]; api: TourPanelApi }) {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  const [capture, setCapture] = useState<AbortController | null>(null);
  const [captureError, setCaptureError] = useState("");
  async function generate() {
    const controller = new AbortController(); setCapture(controller); setCaptureError("");
    try { setCaptureError(await api.onGeneratePanorama?.(point.id, AbortSignal.any([controller.signal, AbortSignal.timeout(120_000)])) ?? ""); }
    catch { setCaptureError("La capture a échoué. Réessayez."); }
    finally { setCapture(null); }
  }
  const levelName = levels.find((level) => level.id === point.levelId)?.name;
  return <div className="tour-point" data-tour-point={point.id}>
    <div className="tour-point-head">
      <span className="tour-point-order">{ui(String(index + 1).padStart(2, "0"))}</span>
      <div className="tour-point-identity">
        <input value={point.name} maxLength={TOUR_LIMITS.name.max} data-field="name" aria-label={ui("Nom du point {0}", index + 1)}
          onChange={(event) => api.onUpdate(point.id, { name: event.target.value })} />
        {/* Un point rattaché à un niveau supprimé n'est pas effacé — on le dit, et il reste
            réattachable à un autre niveau. */}
        <small>{ui(levelName ?? "niveau supprimé")} · {ui(point.eyeHeight.toFixed(2))} m · {Math.round(point.yaw)}°</small>
      </div>
      <div className="tour-point-actions">
        <button type="button" onClick={() => api.onMove(point.id, -1)} disabled={index === 0} aria-label={ui("Monter")} data-action="move-up">↑</button>
        <button type="button" onClick={() => api.onMove(point.id, 1)} disabled={index === total - 1} aria-label={ui("Descendre")} data-action="move-down">↓</button>
        <button type="button" onClick={() => setOpen(!open)} aria-expanded={open} data-action="edit-point">{ui("Régler")}</button>
      </div>
    </div>
    {api.onGeneratePanorama && <div className="tour-point-form-actions">
      <button type="button" data-action="capture-panorama" disabled={!!capture} onClick={() => void generate()}>{ui(capture ? "Création du panorama…" : point.panoramaUrl ? "Actualiser le panorama 3D" : "Créer le panorama 3D")}</button>
      {capture && <button type="button" onClick={() => capture.abort()}>{ui("Annuler")}</button>}
      {point.panoramaUrl && <small>{ui("Panorama 3D enregistré · à actualiser après modification de la scène.")}</small>}
      {captureError && <p role="alert">{ui(captureError)}</p>}
    </div>}
    {open && <div className="tour-point-form">
      <label>{ui("Niveau")}<select value={point.levelId} data-field="level" onChange={(event) => api.onUpdate(point.id, { levelId: event.target.value })}>
          {levels.map((level) => <option key={level.id} value={level.id}>{level.name}</option>)}
        </select>
      </label>
      <label>{ui("Hauteur de caméra (m)")}<input type="number" step="0.05" min={TOUR_LIMITS.eyeHeight.min} max={TOUR_LIMITS.eyeHeight.max} value={point.eyeHeight} data-field="eye-height"
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) api.onUpdate(point.id, { eyeHeight: value }); }} />
      </label>
      <label>{ui("Orientation initiale (°)")}<input type="number" step="5" value={Math.round(point.yaw)} data-field="yaw"
          onChange={(event) => { const value = Number(event.target.value); if (Number.isFinite(value)) api.onUpdate(point.id, { yaw: value }); }} />
      </label>
      <div className="tour-point-form-actions">
        <button type="button" onClick={() => api.onPreview(point.id)} data-action="preview-point">{ui("Voir dans le Studio")}</button>
        <button type="button" onClick={() => api.onRelocate(point.id)} data-action="relocate-point">{ui("Replacer ici")}</button>
        <button type="button" className="is-danger" onClick={() => { if (window.confirm(`Supprimer le point « ${point.name} » de la visite ?`)) api.onDelete(point.id); }} data-action="delete-point">{ui("Supprimer")}</button>
      </div>
    </div>}
  </div>;
}

export function TourPanel({ onClose, api }: { onClose: () => void; api: TourPanelApi }) {
  const ui = useTranslations();

  const [name, setName] = useState("");
  const [eyeHeight, setEyeHeight] = useState(DEFAULT_EYE_HEIGHT_M);
  const [error, setError] = useState("");
  const points = sortedTourPoints(api.points);
  const full = points.length >= TOUR_LIMITS.points.max;

  function add() {
    const label = name.trim();
    if (label.length === 0) { setError("Nommez le point avant de le poser (Salon, Cuisine, Terrasse…)."); return; }
    const failure = api.onAddHere(label, eyeHeight);
    setError(failure ?? "");
    if (!failure) setName("");
  }

  return <aside className="inspector-panel" aria-label={ui("Visite virtuelle 360°")} data-panel="tour">
    <div className="panel-head">
      <h3>{ui("Visite 360°")}</h3>
      <button type="button" className="panel-close" onClick={onClose} aria-label={ui("Fermer")}>✕</button>
    </div>

    <p className="panel-hint">{ui("Placez le centre du cadrage à l’endroit souhaité, nommez le point, puis posez-le : la visite y placera la caméra à hauteur d’œil. Les points sont enregistrés avec le projet.")}</p>
    <ol className="structure-howto">
      <li>{ui("Passez en vue Dessus et déplacez le cadrage avec le clic droit pour placer le centre de l’écran dans la pièce, loin des murs.")}</li>
      <li>{ui("Gardez une hauteur de caméra de 1,60 m pour une visite à hauteur d’œil. Donner un nom au point ne choisit pas sa pièce.")}</li>
      <li>{ui("Posez le point, puis vérifiez avec « Régler » → « Voir dans le Studio ». Pour le déplacer, recadrez une autre zone et choisissez « Replacer ici ».")}</li>
    </ol>

    <div className="panel-group" data-section="add-point">
      <label className="panel-field">{ui("Nom du point")}<input value={name} maxLength={TOUR_LIMITS.name.max} placeholder={ui("Salon")} list="tour-point-suggestions" data-field="new-name"
          onChange={(event) => setName(event.target.value)} onKeyDown={(event) => { if (event.key === "Enter") add(); }} />
      </label>
      <datalist id="tour-point-suggestions">
        {TOUR_POINT_SUGGESTIONS.map((suggestion) => <option key={suggestion} value={suggestion} />)}
      </datalist>
      <label className="panel-field">{ui("Hauteur de caméra (m)")}<input type="number" step="0.05" min={TOUR_LIMITS.eyeHeight.min} max={TOUR_LIMITS.eyeHeight.max} value={eyeHeight} data-field="new-eye-height"
          onChange={(event) => setEyeHeight(Number(event.target.value))} />
      </label>
      <button type="button" className="panel-action" onClick={add} disabled={full} data-action="add-point">
        <Icon name="camera" size={15} /> {ui(" Poser un point ici")}</button>
      {full && <p className="panel-hint">{ui("Limite atteinte : ")}{TOUR_LIMITS.points.max} {ui(" points au maximum.")}</p>}
      {error && <p className="upload-error" data-field="tour-error">{ui(error)}</p>}
    </div>

    <div className="panel-group" data-section="points">
      <p className="side-label">{ui("Parcours (")}{points.length})</p>
      {points.length === 0
        ? <p className="panel-hint">{ui("Aucun point pour l'instant. Posez-en au moins deux pour que la visite propose une navigation.")}</p>
        : points.map((point, index) => <PointRow key={point.id} point={point} index={index} total={points.length} levels={api.levels} api={api} />)}
    </div>

    {/* Le lien n'apparaît QUE lorsque la visite est réellement praticable : un seul point ne
        permet aucune navigation, et un projet non enregistré n'a pas d'URL. */}
    {api.tourHref && points.length > 0 && <a className="panel-action is-primary" href={api.tourHref} data-action="open-tour">
      <Icon name="outdoor" size={15} /> {ui(" Ouvrir la visite 360°")}</a>}
  </aside>;
}
