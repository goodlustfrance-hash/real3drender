"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Suspense, useCallback, useEffect, useMemo, useRef, useState } from "react";
import Link from "next/link";
import { Canvas } from "@react-three/fiber";
import type { ProjectPlan } from "@/types";
import type { FurnitureAssetRef, SceneEdits } from "@/lib/3d/types";
import { toMeters } from "@/lib/3d/coordinates";
import { resolveLevels } from "@/lib/3d/levels";
import { findEnvironmentPreset } from "@/lib/3d/environment-catalog";
import { findLightingPreset, temperatureToLightColor } from "@/lib/3d/lighting-catalog";
import { SceneRendererConfig } from "@/components/3d/SceneRendererConfig";
import { useDynamicFurnitureCatalog } from "@/components/3d/use-dynamic-furniture-catalog";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";
import { clampTourFov, TOUR_FOV, type TourPoint, tourHotspotsFrom, tourLevelElevations, tourPointWorldPosition, visitableTourPoints } from "@/lib/3d/tour";
import { roomCamera } from "@/lib/3d/room-camera";
import { effectivePlan } from "@/lib/3d/effective-plan";
import { TourCamera } from "@/components/tour/TourCamera";
import { Html } from "@react-three/drei";
import { TourPanorama, PanoramaBoundary } from "@/components/tour/TourPanorama";
import { TourHotspot } from "@/components/tour/TourHotspot";
import { Icon } from "@/components/ui/Icon";

const DEFAULT_BACKGROUND = "#dfe1e4";
const DEFAULT_AMBIENT_INTENSITY = 1.1;
const DEFAULT_SUN_INTENSITY = 1.5;

/** Lecteur de visite virtuelle 360°.
 *
 *  Aucune interface d'édition : ni barre d'outils, ni inspecteur, ni gizmo, ni sélection. On ne
 *  peut RIEN modifier depuis cette vue — c'est un mode de consultation, et les composants d'édition
 *  du Studio n'y sont pas montés du tout (pas seulement masqués).
 *
 *  La scène affichée est celle du projet, montée par le même ProjectPlanScene que le Studio : il
 *  n'existe pas de second modèle du bâtiment. */
export function TourViewer({ plan, edits, projectId, projectName }: { plan: ProjectPlan; edits: SceneEdits; projectId: string; projectName: string }) {
  const ui = useTranslations();

  const { refs: dynamicRefs } = useDynamicFurnitureCatalog();
  const catalog = useMemo<FurnitureAssetRef[]>(() => {
    const ids = new Set(demoFurnitureCatalog.map((asset) => asset.id));
    return [...demoFurnitureCatalog, ...dynamicRefs.filter((asset) => !ids.has(asset.id))];
  }, [dynamicRefs]);

  const levels = useMemo(() => resolveLevels(plan.levels, edits), [plan.levels, edits]);
  const elevations = useMemo(() => tourLevelElevations(levels, (value, unit) => toMeters(value, unit)), [levels]);
  const points = useMemo(() => visitableTourPoints(edits.tour, elevations), [edits.tour, elevations]);

  const [activeId, setActiveId] = useState<string | null>(points[0]?.id ?? null);
  const [roomPreview, setRoomPreview] = useState<TourPoint | null>(null);
  const active = roomPreview ?? points.find((point) => point.id === activeId) ?? points[0] ?? null;
  const [heading, setHeading] = useState({ yaw: active?.yaw ?? 0, pitch: active?.pitch ?? 0 });
  const [fov, setFov] = useState<number>(TOUR_FOV.default);
  const [resetCount, setResetCount] = useState(0);
  const shellRef = useRef<HTMLDivElement>(null);
  const [fullscreen, setFullscreen] = useState(false);
  const [panoramaError, setPanoramaError] = useState(false);
  const [liveScene, setLiveScene] = useState(false);

  const world = useMemo(() => (active ? tourPointWorldPosition(active, elevations) : { x: 0, y: 1.6, z: 0 }), [active, elevations]);
  const hotspots = useMemo(() => (active ? tourHotspotsFrom(active, points, elevations) : []), [active, points, elevations]);

  const rooms = useMemo(() => effectivePlan(plan, edits).rooms.filter(room => (room.polygon?.length ?? 0) >= 3 && levels.some(level => level.id === room.levelId && !level.hidden)), [plan, edits, levels]);
  const repeatedPositions = points.some((point, i) => points.slice(0, i).some(other => other.levelId === point.levelId && Math.hypot(other.position.x - point.position.x, other.position.z - point.position.z) < .5));

  function enterRoom(id: string) {
    const room = rooms.find(entry => entry.id === id);
    const level = levels.find(entry => entry.id === room?.levelId);
    if (!room?.polygon || !level) return;
    const view = roomCamera(room.polygon.map(p => ({ x: toMeters(p.x, plan.unit), y: toMeters(p.y, plan.unit) })), 0, (level.height > 0 ? toMeters(level.height, level.unit) : 2.7), window.innerWidth / window.innerHeight, true);
    const point: TourPoint = { id: `preview-${room.id}`, name: room.name, levelId: level.id, position: { x: view.position.x, z: view.position.z }, eyeHeight: view.position.y, yaw: Math.atan2(view.target.x - view.position.x, -(view.target.z - view.position.z)) * 180 / Math.PI, pitch: 0, order: 0 };
    setRoomPreview(point); setLiveScene(true); setPanoramaError(false);
    setHeading({ yaw: point.yaw, pitch: 0 }); setFov(TOUR_FOV.default); setResetCount(count => count + 1);
  }

  const goTo = useCallback((pointId: string) => {
    const point = points.find((entry) => entry.id === pointId);
    if (!point) return;
    setRoomPreview(null); setFov(TOUR_FOV.default); setResetCount(count => count + 1);
    setActiveId(pointId); setPanoramaError(false); setLiveScene(false);
    setHeading({ yaw: point.yaw, pitch: point.pitch });
  }, [points]);

  // Plein écran sur le conteneur entier (et non le seul canvas) : les hotspots et la barre de
  // navigation sont du DOM au-dessus du canvas, ils doivent rester visibles en plein écran.
  const toggleFullscreen = useCallback(() => {
    const element = shellRef.current;
    if (!element) return;
    if (document.fullscreenElement) void document.exitFullscreen().catch(() => {});
    else void element.requestFullscreen?.().catch(() => {});
  }, []);
  useEffect(() => {
    const onChange = () => setFullscreen(Boolean(document.fullscreenElement));
    document.addEventListener("fullscreenchange", onChange);
    return () => document.removeEventListener("fullscreenchange", onChange);
  }, []);

  const environment = edits.environmentId ? findEnvironmentPreset(edits.environmentId) ?? null : null;
  const lighting = edits.lightingId ? findLightingPreset(edits.lightingId) ?? null : null;
  const background = environment?.background ?? DEFAULT_BACKGROUND;
  const ambient = lighting?.ambientIntensity ?? DEFAULT_AMBIENT_INTENSITY;
  const sun = lighting?.sunIntensity ?? DEFAULT_SUN_INTENSITY;
  const levelName = levels.find((level) => level.id === active?.levelId)?.name ?? "";

  if (!active) {
    return <div className="tour-empty">
      <h1>{ui("Aucun point de visite")}</h1>
      <p>{ui("Ce projet n'a pas encore de point de visite. Ouvrez le Studio, choisissez l'outil ")}<strong>{ui("Visite 360°")}</strong>{ui(", cadrez une vue et posez un premier point.")}</p>
      <Link className="button" href={`/projets/${projectId}`}>{ui("Ouvrir le Studio")}</Link>
    </div>;
  }

  return <div className={`tour-shell${fullscreen ? " is-fullscreen" : ""}`} ref={shellRef} data-tour-shell>
    <div className="tour-canvas" data-tour-canvas>
      <Canvas dpr={[1, 2]} gl={{ antialias: true }}>
        <color attach="background" args={[background]} />
        <TourCamera key={`${active.id}:${resetCount}`} position={world} yaw={heading.yaw} pitch={heading.pitch} fov={fov} onFovChange={setFov} label={ui("Vue 360° : flèches pour tourner, + et − pour zoomer, 0 pour recentrer")} />
        <ambientLight intensity={ambient * 0.5} />
        <hemisphereLight args={[background, "#8d8577", ambient * .9]} />
        <directionalLight position={[5, 12, 4]} intensity={sun} color={temperatureToLightColor(lighting?.temperature)} />
        <SceneRendererConfig exposure={1} />
        {/* Suspense : un GLB d'asset personnel ou commun se charge de façon asynchrone. Sans
            frontière, le premier chargement suspendrait tout le canvas et la visite resterait
            noire — ici la scène s'affiche et les modèles apparaissent au fil de leur chargement. */}
        <Suspense fallback={<Html center><p className="tour-hint">{ui("Chargement de la visite…")}</p></Html>}>
          <PanoramaBoundary key={`${active.id}:${liveScene}`} onError={() => setPanoramaError(true)}>
            <TourPanorama position={world} panoramaUrl={liveScene ? undefined : active.panoramaUrl} plan={plan} edits={edits} catalog={catalog} />
          </PanoramaBoundary>
          {hotspots.map((hotspot) => <TourHotspot key={hotspot.point.id} hotspot={hotspot} onSelect={goTo} />)}
        </Suspense>
      </Canvas>
    </div>

    {panoramaError && !liveScene && <div className="tour-bar" role="alert" style={{ top: 80, left: 16, right: 16, padding: 16 }}>
      {ui("Panorama indisponible. Retournez au Studio pour le recréer.")}<button type="button" onClick={() => setLiveScene(true)}>{ui("Afficher la scène 3D")}</button>
    </div>}
    <header className="tour-bar tour-bar-top">
      <Link href={`/projets/${projectId}`} className="tour-exit" data-action="exit-tour"><Icon name="arrow-left" size={15} /> {ui(" Studio")}</Link>
      <div className="tour-title">
        <strong data-field="point-name">{active.name}</strong>
        <small data-field="level-name">{projectName}{levelName ? ` · ${levelName}` : ""}{roomPreview ? ` · ${ui("Aperçu libre")}` : ""}</small>
      </div>
      <button type="button" className="tour-icon-button" onClick={toggleFullscreen} data-action="fullscreen" aria-label={ui(fullscreen ? "Quitter le plein écran" : "Plein écran")}>
        <Icon name={fullscreen ? "collapse" : "expand"} size={16} />
      </button>
    </header>

    <div className="tour-navigation" aria-label={ui("Navigation dans la visite")}>
      <div className="tour-zoom-controls">
        <button type="button" aria-label={ui("Dézoomer")} disabled={fov >= TOUR_FOV.max} onClick={() => setFov(value => clampTourFov(value + 8))}>−</button>
        <output data-tour-fov={fov} aria-label={ui("Zoom")}>{Math.round(Math.tan(TOUR_FOV.default * Math.PI / 360) / Math.tan(fov * Math.PI / 360) * 100)} %</output>
        <button type="button" aria-label={ui("Zoomer")} disabled={fov <= TOUR_FOV.min} onClick={() => setFov(value => clampTourFov(value - 8))}>+</button>
        <button type="button" onClick={() => { setFov(TOUR_FOV.default); setHeading({ yaw: active.yaw, pitch: 0 }); setResetCount(count => count + 1); }}><Icon name="undo" size={16} />{ui("Vue horizontale")}</button>
      </div>
      {rooms.length > 0 && <label className="tour-room-picker">{ui("Vue trop proche ? Entrer dans une pièce")}
        <select aria-label={ui("Choisir une pièce reconnue")} value={roomPreview?.id.replace(/^preview-/, "") ?? ""} onChange={event => enterRoom(event.target.value)}>
          <option value="" disabled>{ui("Choisir une pièce reconnue")}</option>
          {rooms.map(room => <option key={room.id} value={room.id}>{room.name} · {levels.find(level => level.id === room.levelId)?.name}</option>)}
        </select>
      </label>}
      <details className="tour-help"><summary>{ui("Comment se déplacer ?")}</summary>
        <p>{ui("Glissez pour tourner la tête. La molette, le pincement ou les boutons +/− changent le zoom, sans déplacer la caméra.")}</p>
        <p>{ui("Pour changer d’endroit, choisissez un point en bas ou une pièce reconnue. L’aperçu d’une pièce ne modifie pas les points enregistrés.")}</p>
        {repeatedPositions && <p>{ui("Plusieurs points sont au même endroit. Changer leur nom ne déplace pas la caméra. Dans le Studio, centrez la vue sur une autre pièce, puis utilisez « Régler » et « Replacer ici ».")}</p>}
        <Link href={`/projets/${projectId}?outil=tour`}>{ui("Régler les points dans le Studio")}</Link>
      </details>
    </div>

    {/* Barre de points : la même navigation que les hotspots, toujours atteignable — y compris
        quand on regarde dans une direction où aucun hotspot n'est visible. */}
    <nav className="tour-bar tour-bar-bottom" aria-label={ui("Points de la visite")}>
      <ul className="tour-points">
        {points.map((point, index) => <li key={point.id}>
          <button type="button" className={`tour-point-chip${point.id === active.id ? " is-active" : ""}`} data-tour-goto={point.id}
            aria-current={point.id === active.id ? "true" : undefined} onClick={() => goTo(point.id)}>
            <span className="tour-point-chip-index">{ui(String(index + 1).padStart(2, "0"))}</span>
            {point.name}
          </button>
        </li>)}
      </ul>
      <p className="tour-hint" data-field="hint">{ui("Glissez pour regarder autour de vous · molette ou pincement pour zoomer")}</p>
    </nav>
  </div>;
}
