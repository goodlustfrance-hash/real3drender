"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useMemo, useState } from "react";
import type { ProjectDocument } from "@/lib/projects/project-document";
import type { ExtractedOpening, ExtractedWall } from "@/lib/plan-import/pdf-vector-walls";

// VIEWER DE CONTRÔLE 2D (ticket « PDF VECTORIEL → GÉOMÉTRIE XY MÉTRIQUE RÉELLE », point 8).
//
// Son seul rôle : permettre de VÉRIFIER À L'ŒIL que les murs mesurés tombent sur les murs dessinés,
// avant que quoi que ce soit ne parte en 3D. Trois états, exactement comme demandé — le dessin seul,
// l'extraction seule, et la superposition.
//
// La géométrie est en MÈTRES et le fond est la page rendue : le passage de l'un à l'autre est la
// transformation RÉELLEMENT utilisée lors de la lecture (mètres par point), jamais un recalage
// visuel. Si les murs ne tombaient pas au bon endroit, ce serait donc visible ici — c'est tout
// l'intérêt de ne rien réajuster pour l'affichage.
type Mode = "original" | "extraction" | "overlay";

interface Geometry {
  sourceKind: "pdf_vector" | "hybrid" | "raster";
  page: { width: number; height: number; number: number };
  scale: { label: string; metresPerPoint: number; verified: boolean; checks: Array<{ label: string; expected: number; measured: number; deltaPercent: number; ok: boolean }> };
  extent: { width: number; height: number };
  totalWallLength: number;
  strokeWidth: number;
  dropped: { nonOrthogonal: number; unpaired: number; thinStrokes: number };
  walls: ExtractedWall[];
  openings: ExtractedOpening[];
}

const MODES: Array<{ value: Mode; label: string }> = [
  { value: "original", label: "Original" },
  { value: "extraction", label: "Extraction" },
  { value: "overlay", label: "Superposition" },
];

export function PlanGeometryViewer({ projectId, documents }: { projectId: string; documents: ProjectDocument[] }) {
  const ui = useTranslations();

  // Seules les pages de plan d'un PDF ont une géométrie à lire : une façade ou un repérage
  // menuiserie n'est pas un plan de murs.
  const pages = useMemo(
    () => documents.filter((document) => document.mimeType === "application/pdf" && (document.type === "floor_plan" || document.type === "roof_plan") && document.viewId),
    [documents],
  );
  const [selected, setSelected] = useState<string | null>(null);
  const [mode, setMode] = useState<Mode>("overlay");
  const [geometry, setGeometry] = useState<Geometry | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(true);

  const active = pages.find((page) => page.id === selected) ?? pages[0] ?? null;

  // La lecture est déclenchée par un effet mais l'état n'est écrit QUE dans les rappels de la
  // promesse : écrire pendant le rendu de l'effet forcerait un second rendu synchrone à chaque
  // changement de page (react-hooks/set-state-in-effect).
  const documentId = active?.id ?? null;
  useEffect(() => {
    if (!documentId) return;
    let cancelled = false;
    fetch(`/api/projects/${projectId}/documents/${documentId}/geometrie`)
      .then(async (response) => ({ ok: response.ok, payload: await response.json() }))
      .then(({ ok, payload }) => {
        if (cancelled) return;
        setBusy(false);
        if (ok) { setGeometry(payload as Geometry); setError(null); }
        else { setGeometry(null); setError((payload as { error?: string }).error ?? "Lecture impossible."); }
      })
      .catch(() => { if (!cancelled) { setBusy(false); setGeometry(null); setError("Lecture impossible : vérifiez votre connexion."); } });
    return () => { cancelled = true; };
  }, [projectId, documentId]);

  if (pages.length === 0) return null;

  // Points -> mètres : la transformation de la lecture. L'image de fond est rendue à 1,5× le point
  // (voir renderPdfPage) ; le SVG travaille donc dans le repère de la PAGE, en points.
  const perPoint = geometry?.scale.metresPerPoint ?? 1;
  const toPoints = (metres: number) => metres / perPoint;

  return (
    <section className="geometry-viewer" data-testid="geometry-viewer">
      <div className="subhead">
        <h2>{ui("Contrôle de la géométrie lue")}</h2>
        <p>{ui("Les murs sont MESURÉS sur les traits du PDF, pas devinés. Vérifiez qu'ils tombent sur le dessin avant de construire le bâtiment.")}</p>
      </div>

      <div className="geometry-toolbar">
        <div className="geometry-pages" role="tablist" aria-label={ui("Pages de plan")}>
          {pages.map((page) => (
            <button key={page.id} type="button" role="tab" aria-selected={active?.id === page.id}
              className={`filter ${active?.id === page.id ? "active" : ""}`}
              onClick={() => setSelected(page.id)}>
              {page.viewName ?? page.filename}
            </button>
          ))}
        </div>
        <div className="geometry-modes" role="group" aria-label={ui("Affichage")}>
          {MODES.map((entry) => (
            <button key={entry.value} type="button" className={`filter ${mode === entry.value ? "active" : ""}`}
              aria-pressed={mode === entry.value} data-mode={entry.value} onClick={() => setMode(entry.value)}>
              {ui(entry.label)}
            </button>
          ))}
        </div>
      </div>

      {busy && <p className="page-description">{ui("Lecture des traits du PDF…")}</p>}
      {/* ÉCHELLE NON CONFIRMÉE : un AVERTISSEMENT, pas un blocage caché (ticket « CRÉER MON BÂTIMENT
          3D NE FAIT RIEN », point 3, décision B). Sur le dossier réel, seule la page de terrasse de
          toiture est concernée — le RDC et l'étage sont vérifiés au 1/100. La construction reste donc
          possible, et le bouton reste actif : ce qui manquait, c'était de DIRE ce qu'il advient de
          cette page-là plutôt que de laisser un « 1 plan illisible » en fin de course. */}
      {error && <p className="upload-error" role="alert" data-testid="geometry-error">
        {ui(error)}
        {ui(" ")}{ui("Cette page ne sera pas mesurée sur ses traits : la construction du bâtiment reste possible avec les autres, et ce qui n'a pas pu être lu sera nommé à l'arrivée.")}</p>}

      {geometry && active && (
        <>
          <div className="geometry-stage" data-mode={mode}>
            {mode !== "extraction" && (
              /* eslint-disable-next-line @next/next/no-img-element -- page privée rendue par une route authentifiée, jamais optimisable par next/image */
              <img className="geometry-page" alt={ui("Page {0} du plan", geometry.page.number)} src={`/api/projects/${projectId}/documents/${active.id}?page=${geometry.page.number}`} />
            )}
            <svg className="geometry-layer" viewBox={`0 0 ${geometry.page.width} ${geometry.page.height}`} preserveAspectRatio="xMidYMid meet" aria-hidden="true"
              style={{ opacity: mode === "original" ? 0 : 1 }}>
              {geometry.walls.map((wall) => (
                <line key={wall.id} data-wall={wall.id}
                  x1={toPoints(wall.start.x)} y1={toPoints(wall.start.y)} x2={toPoints(wall.end.x)} y2={toPoints(wall.end.y)}
                  strokeWidth={toPoints(wall.thickness)} className="geometry-wall" />
              ))}
              {geometry.openings.map((opening) => {
                const wall = geometry.walls.find((entry) => entry.id === opening.hostWallId);
                const half = toPoints(opening.width) / 2;
                const x = toPoints(opening.position.x), y = toPoints(opening.position.y);
                return <line key={opening.id} data-opening={opening.id} className="geometry-opening"
                  x1={wall?.axis === "v" ? x : x - half} y1={wall?.axis === "v" ? y - half : y}
                  x2={wall?.axis === "v" ? x : x + half} y2={wall?.axis === "v" ? y + half : y}
                  strokeWidth={wall ? toPoints(wall.thickness) : 2} />;
              })}
            </svg>
          </div>

          <dl className="geometry-facts">
            <div><dt>{ui("Source")}</dt><dd data-field="source">{ui(geometry.sourceKind === "pdf_vector" ? "PDF vectoriel" : geometry.sourceKind === "hybrid" ? "PDF mixte" : "Raster")}</dd></div>
            <div><dt>{ui("Échelle")}</dt><dd data-field="scale">{ui(geometry.scale.label)} {ui(geometry.scale.verified ? "— vérifiée" : "— non vérifiée, mesures indicatives")}</dd></div>
            <div><dt>{ui("Emprise")}</dt><dd data-field="extent">{ui(geometry.extent.width.toFixed(2))} × {ui(geometry.extent.height.toFixed(2))} m</dd></div>
            <div><dt>{ui("Murs")}</dt><dd data-field="walls">{geometry.walls.length}</dd></div>
            <div><dt>{ui("Ouvertures")}</dt><dd data-field="openings">{geometry.openings.length}</dd></div>
            <div><dt>{ui("Linéaire")}</dt><dd data-field="linear">{ui(geometry.totalWallLength.toFixed(0))} m</dd></div>
          </dl>

          <ul className="geometry-checks">
            {geometry.scale.checks.map((check) => (
              <li key={check.label} data-ok={check.ok}>
                {ui(check.ok ? "✓" : "✗")} {ui(check.label)} {ui(" — attendu ")}{check.expected} {ui(" m, mesuré ")}{check.measured} m
                {ui(check.deltaPercent > 0 ? ui(" (écart {0} %)", check.deltaPercent) : "")}
              </li>
            ))}
            {/* Ce qui a été ÉCARTÉ : sans cela, on ne saurait pas si le silence vient d'un dessin
                propre ou d'un filtre trop large. */}
            <li data-ok="true">
              ✓ {ui(geometry.dropped.thinStrokes.toLocaleString(ui.formatLocale))} {ui(" traits fins écartés (cotes, axes, mobilier, végétation),")}{ui(" ")}{geometry.dropped.nonOrthogonal} {ui(" non orthogonaux, ")}{geometry.dropped.unpaired} {ui(" bords sans vis-à-vis")}</li>
          </ul>
        </>
      )}
    </section>
  );
}
