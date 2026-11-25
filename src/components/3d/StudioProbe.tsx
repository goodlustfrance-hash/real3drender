"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useFrame, useThree, type RootState } from "@react-three/fiber";
import { useRef, useState, type RefObject } from "react";
import { Vector2 } from "three";

/** SONDE ET PANNEAU DE MESURE DU STUDIO.
 *
 *  N'existent QUE si `NEXT_PUBLIC_STUDIO_PROBE=1` (build de preview) : aucun coût, aucun code,
 *  aucune donnée exposée en production. Ils mesurent ce qu'un serveur sans carte graphique ne peut
 *  pas mesurer : la fluidité réelle sur la machine de l'utilisateur.
 *
 *  - `window.__studioProbe` : l'état du dernier rendu (draw calls, triangles, meshes visibles…),
 *    lu par les scripts de recette.
 *  - Le PANNEAU « Mesures de fluidité » : FPS médian, temps d'image au 95e centile, draw calls,
 *    triangles, carte graphique et définition de rendu, sur les 5 dernières secondes — lisibles et
 *    copiables sans aucun outil de développeur. */
export const STUDIO_PROBE = process.env.NEXT_PUBLIC_STUDIO_PROBE === "1";

/** Fenêtre glissante de mesure : 5 secondes d'images. */
const WINDOW_MS = 5000;

interface ProbeState { frames: number; stamps: number[]; lastText: number; renderer: string | null; size: Vector2 }
type ProbeRenderer = RootState["gl"];
type ProbeScene = RootState["scene"];

/** Une image de mesure. Hors du composant : c'est un effet de bord par image, pas un rendu React. */
function measureFrame(state: ProbeState, gl: ProbeRenderer, scene: ProbeScene, camera: RootState["camera"], panel: HTMLPreElement | null, regressed: boolean) {
  const now = window.performance.now();
  state.stamps.push(now);
  while (state.stamps.length > 2 && now - state.stamps[0] > WINDOW_MS) state.stamps.shift();
  state.frames += 1;

  // Le panneau : deux fois par seconde, écrit directement dans son nœud — aucun rendu React.
  if (panel && now - state.lastText > 500) {
    state.lastText = now;
    if (state.renderer === null) {
      const context = gl.getContext();
      const debug = context.getExtension("WEBGL_debug_renderer_info");
      state.renderer = String(debug ? context.getParameter(debug.UNMASKED_RENDERER_WEBGL) : context.getParameter(context.RENDERER));
    }
    const intervals = state.stamps.slice(1).map((stamp, index) => stamp - state.stamps[index]).sort((a, b) => a - b);
    const median = intervals.length ? intervals[Math.floor(intervals.length / 2)] : 0;
    const p95 = intervals.length ? intervals[Math.min(intervals.length - 1, Math.floor(intervals.length * 0.95))] : 0;
    gl.getDrawingBufferSize(state.size);
    panel.textContent = [
      `FPS médian      ${median ? (1000 / median).toFixed(1) : "—"}`,
      `Image P95       ${p95.toFixed(1)} ms`,
      `Draw calls      ${gl.info.render.calls}`,
      `Triangles       ${gl.info.render.triangles.toLocaleString("fr-FR")}`,
      `Définition      ${state.size.x} × ${state.size.y} (×${gl.getPixelRatio().toFixed(2)}${regressed ? ", allégée pendant le geste" : ""})`,
      `Carte graphique ${state.renderer}`,
      `Fenêtre         ${intervals.length} images, ${(WINDOW_MS / 1000).toFixed(0)} s`,
    ].join("\n");
  }

  if (state.frames % 15 !== 0) return;
  let meshes = 0, visible = 0, triangles = 0;
  scene.traverse((object) => {
    const mesh = object as unknown as { isMesh?: boolean; visible?: boolean; geometry?: { index?: { count: number } | null; attributes?: { position?: { count: number } } } };
    if (!mesh.isMesh) return;
    meshes += 1;
    if (!mesh.visible) return;
    visible += 1;
    const index = mesh.geometry?.index, position = mesh.geometry?.attributes?.position;
    triangles += index ? index.count / 3 : position ? position.count / 3 : 0;
  });
  // La scène elle-même, pour l'audit « chaque objet visible » des scripts de recette (preview seulement).
  (window as unknown as Record<string, unknown>).__studioScene = scene;
  (window as unknown as Record<string, unknown>).__studioCamera = camera;
  (window as unknown as Record<string, unknown>).__studioProbe = {
    drawCalls: gl.info.render.calls, trianglesDrawn: gl.info.render.triangles,
    programs: gl.info.programs?.length ?? null, geometries: gl.info.memory.geometries, textures: gl.info.memory.textures,
    meshes, visibleMeshes: visible, trianglesInScene: Math.round(triangles),
    shadowsEnabled: gl.shadowMap.enabled, clippingPlanes: gl.clippingPlanes.length, pixelRatio: gl.getPixelRatio(),
    renders: (window as unknown as { __studioRenders?: Record<string, number> }).__studioRenders ?? {},
  };
}

export function StudioProbe({ panel }: { panel?: RefObject<HTMLPreElement | null> }) {
  const { gl, scene, camera, performance: regression } = useThree();
  const state = useRef<ProbeState>({ frames: 0, stamps: [], lastText: 0, renderer: null, size: new Vector2() });
  useFrame(() => measureFrame(state.current, gl, scene, camera, panel?.current ?? null, regression.current < 1));
  return null;
}

/** Le panneau affiché hors du canvas. Le texte y est écrit par StudioProbe, sans rendu React. */
export function StudioDiagnosticPanel({ panel }: { panel: RefObject<HTMLPreElement | null> }) {
  const ui = useTranslations();

  const [open, setOpen] = useState(false);
  const [copied, setCopied] = useState(false);
  return <div className={`studio-diagnostic${open ? " is-open" : ""}`}>
    <button type="button" onClick={() => setOpen((value) => !value)} aria-expanded={open}>{ui("Mesures de fluidité")}</button>
    <div hidden={!open}>
      <pre ref={panel} aria-live="off">{ui("Mesure en cours…")}</pre>
      <p>{ui("Manipulez la caméra, puis un objet, pendant quelques secondes : les chiffres portent sur les 5 dernières secondes.")}</p>
      <button type="button" onClick={() => { void navigator.clipboard?.writeText(panel.current?.textContent ?? "").then(() => { setCopied(true); window.setTimeout(() => setCopied(false), 1500); }); }}>{ui(copied ? "Copié" : "Copier les chiffres")}</button>
    </div>
  </div>;
}

/** Compteur de rendus React d'un composant, actif seulement avec la sonde. */
export function countRender(name: string) {
  if (!STUDIO_PROBE || typeof window === "undefined") return;
  const store = (window as unknown as { __studioRenders?: Record<string, number> });
  store.__studioRenders = store.__studioRenders ?? {};
  store.__studioRenders[name] = (store.__studioRenders[name] ?? 0) + 1;
}
