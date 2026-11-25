"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useEffect, useRef, useState, type PointerEvent } from "react";
import { CatmullRomCurve3, SplineCurve, Vector2, Vector3 } from "three";
import type { ObjectPart, Point2 } from "@/lib/object-workshop/design";
import { organicProblem } from "@/lib/object-workshop/organic";
import { MAX_STROKE_POINTS, prepareFreehandStroke } from "@/lib/object-workshop/freehand";
import styles from "./ObjectWorkshop.module.css";

const OUTLINE: Point2[] = [{ x: .1, y: .15 }, { x: .5, y: .05 }, { x: .9, y: .15 }, { x: .8, y: .8 }, { x: .2, y: .8 }];
const PROFILE: Point2[] = [{ x: .18, y: .05 }, { x: .4, y: .2 }, { x: .2, y: .55 }, { x: .3, y: .95 }];
const LAMP: Point2[] = [{ x: .25, y: .05 }, { x: .52, y: .35 }, { x: .15, y: .44 }, { x: .12, y: .68 }, { x: .4, y: .95 }];

export function SplineEditor({ part, onApply, initiallyOpen = false, disabled = false }: {
  part: ObjectPart; onApply: (patch: Partial<ObjectPart>) => void; initiallyOpen?: boolean; disabled?: boolean;
}) {
  const ui = useTranslations();
  const [lathe, setLathe] = useState(part.shape === "lathe");
  const [points, setPoints] = useState<Point2[]>(part.points ?? OUTLINE);
  const [mode, setMode] = useState<'draw' | 'points'>('draw');
  const [active, setActive] = useState<number | null>(null);
  const [raw, setRaw] = useState<Point2[] | null>(null);
  const [error, setError] = useState('');
  const [previous, setPrevious] = useState<Point2[] | null>(null);
  const canvas = useRef<HTMLCanvasElement>(null);
  const drag = useRef<{ pointer: number; index: number } | null>(null);
  const stroke = useRef<{ pointer: number; points: Point2[] } | null>(null);
  const problem = error || organicProblem(points, lathe);

  useEffect(() => {
    const c = canvas.current, ctx = c?.getContext("2d");
    if (!c || !ctx) return;
    c.width = 720; c.height = 560;
    ctx.fillStyle = "#f8f6ef"; ctx.fillRect(0, 0, 720, 560);
    ctx.strokeStyle = "#dce2d5"; ctx.lineWidth = 1;
    for (let i = 0; i <= 10; i++) {
      ctx.beginPath(); ctx.moveTo(i * 72, 0); ctx.lineTo(i * 72, 560);
      ctx.moveTo(0, i * 56); ctx.lineTo(720, i * 56); ctx.stroke();
    }
    if (lathe) {
      ctx.strokeStyle = '#ad702c'; ctx.lineWidth = 4; ctx.setLineDash([10, 8]);
      ctx.beginPath(); ctx.moveTo(2, 0); ctx.lineTo(2, 560); ctx.stroke(); ctx.setLineDash([]);
      ctx.fillStyle = '#755023'; ctx.font = '18px sans-serif'; ctx.fillText('AXE DE ROTATION', 14, 30);
    }
    const path = raw ?? (points.length >= 2 ? (lathe
      ? new SplineCurve(points.map(p => new Vector2(p.x, p.y)))
      : new CatmullRomCurve3(points.map(p => new Vector3(p.x, p.y, 0)), true, 'centripetal')).getPoints(96) : points);
    if (path.length) {
      ctx.beginPath(); path.forEach((p, i) => i ? ctx.lineTo(p.x * 720, p.y * 560) : ctx.moveTo(p.x * 720, p.y * 560));
      if (!lathe && !raw) { ctx.closePath(); ctx.fillStyle = '#d7a65844'; ctx.fill(); }
      ctx.lineWidth = 4; ctx.strokeStyle = error ? '#a24126' : '#31563d'; ctx.lineJoin = 'round'; ctx.lineCap = 'round'; ctx.stroke();
    }
    if (!raw) points.forEach((p, i) => {
      ctx.beginPath(); ctx.arc(p.x * 720, p.y * 560, i === active ? 13 : 8, 0, Math.PI * 2);
      ctx.fillStyle = i === active ? '#b86d33' : '#31563d'; ctx.fill();
      if (mode === 'points') { ctx.fillStyle = '#213c30'; ctx.font = '20px sans-serif'; ctx.fillText(String(i + 1), p.x * 720 + 14, p.y * 560 - 12); }
    });
  }, [points, lathe, active, raw, mode, error]);

  const point = (event: PointerEvent<HTMLCanvasElement>): Point2 => {
    const r = event.currentTarget.getBoundingClientRect();
    return { x: Math.min(1, Math.max(0, (event.clientX - r.left) / r.width)), y: Math.min(1, Math.max(0, (event.clientY - r.top) / r.height)) };
  };
  const preset = (nextLathe: boolean, nextPoints: Point2[]) => {
    setLathe(nextLathe); setPoints(nextPoints); setActive(null); setRaw(null); setError(''); setPrevious(null);
  };
  const updatePoint = (index: number, patch: Partial<Point2>) => {
    setPoints(v => v.map((p, i) => i === index ? { ...p, ...patch } : p)); setRaw(null); setError('');
  };
  const cancel = () => { stroke.current = null; drag.current = null; setRaw(null); };
  return <details id="atelier-formes" open={initiallyOpen} className={styles.details}>
    <summary>{ui("Dessin à main levée & courbes → 3D")}</summary>
    <div className={styles.lesson}>
      <strong>{ui("Je transforme : ")}{part.name}</strong>
      <ol className={styles.drawingSteps}><li>{ui("Choisissez un contour ou un profil tourné.")}</li><li>{ui("Dessinez en gardant la souris, le doigt ou le stylet appuyé.")}</li><li>{ui("Cliquez sur « Générer ma forme en 3D ».")}</li></ol>
      <p>{ui("Un contour devient un volume avec l’épaisseur choisie. Un profil tourne autour de l’axe pour former une lampe, un vase ou un pied. Assemblez plusieurs éléments pour créer un meuble complet.")}</p>
    </div>
    <label>Construction<select aria-label="Construction" value={lathe ? 'lathe' : 'spline'} onChange={e => preset(e.target.value === 'lathe', e.target.value === 'lathe' ? PROFILE : OUTLINE)}>
      <option value="spline">{ui("Contour + épaisseur · dossier, panneau, objet libre")}</option>
      <option value="lathe">{ui("Profil tourné à 360° · lampe, vase, pied")}</option>
    </select></label>
    <div className={styles.actions} aria-label="Exemples de courbes">
      <button type="button" onClick={() => preset(false, OUTLINE)}>{ui("Contour arrondi")}</button>
      <button type="button" onClick={() => preset(true, PROFILE)}>{ui("Pied sculpté")}</button>
      <button type="button" onClick={() => preset(true, LAMP)}>{ui("Silhouette de lampe")}</button>
    </div>
    <div className={styles.tabs} role="group" aria-label="Outil de dessin">
      <button type="button" aria-pressed={mode === 'draw'} onClick={() => setMode('draw')}>{ui("✎ Main levée")}</button>
      <button type="button" aria-pressed={mode === 'points'} onClick={() => setMode('points')}>{ui("Ajuster les points")}</button>
    </div>
    <p className={styles.hint}>{mode === 'draw' ? lathe ? ui('Dessinez le bord droit de votre objet, de haut en bas. Le bord gauche du cadre est l’axe. Chaque nouveau trait remplace le tracé précédent.') : ui('Dessinez le contour de face en un seul trait. Il se referme automatiquement. Chaque nouveau trait remplace le tracé précédent.') : ui('Déplacez les points ou touchez un espace libre pour en ajouter. Vous pouvez aussi saisir leurs coordonnées ci-dessous.')}</p>
    <canvas ref={canvas} className={styles.spline} aria-label={ui("Éditeur de courbe")} aria-describedby="curve-status" style={{ cursor: mode === 'draw' ? 'crosshair' : 'grab' }}
      onPointerDown={e => {
        if (disabled || !e.isPrimary || e.button !== 0) return;
        e.preventDefault(); const p = point(e); e.currentTarget.setPointerCapture(e.pointerId);
        if (mode === 'draw') { setPrevious(points); setError(''); setActive(null); stroke.current = { pointer: e.pointerId, points: [p] }; setRaw([p]); return; }
        const index = points.findIndex(q => Math.hypot(q.x - p.x, q.y - p.y) < .045);
        if (index >= 0) { drag.current = { pointer: e.pointerId, index }; setActive(index); }
        else if (points.length < 32) { setPoints(v => [...v, p]); setActive(points.length); setRaw(null); setError(''); }
      }}
      onPointerMove={e => {
        if (disabled) return;
        if (stroke.current?.pointer === e.pointerId) {
          const p = point(e), trace = stroke.current.points;
          if (Math.hypot(p.x - trace.at(-1)!.x, p.y - trace.at(-1)!.y) >= .002) {
            if (trace.length >= MAX_STROKE_POINTS) { setError('Tracé trop long : relâchez puis dessinez une forme plus simple.'); return; }
            trace.push(p); setRaw([...trace]);
          }
        } else if (drag.current?.pointer === e.pointerId) updatePoint(drag.current.index, point(e));
      }}
      onPointerUp={e => {
        if (stroke.current?.pointer === e.pointerId) {
          const trace = stroke.current.points; const result = prepareFreehandStroke(trace, lathe);
          stroke.current = null;
          if (trace.length >= MAX_STROKE_POINTS) setError('Tracé trop long. Redessinez une forme plus simple.');
          else if (result.error) setError(result.error);
          else { setPoints(result.points); setRaw(null); setError(''); setActive(null); }
        }
        drag.current = null;
        if (e.currentTarget.hasPointerCapture(e.pointerId)) e.currentTarget.releasePointerCapture(e.pointerId);
      }}
      onPointerCancel={cancel}
      onLostPointerCapture={() => { if (stroke.current || drag.current) cancel(); }}
    />
    <div className={styles.actions}>
      <button type="button" disabled={!previous} onClick={() => { setPoints(previous!); setPrevious(null); setRaw(null); setError(''); setActive(null); }}>{ui("Annuler le tracé")}</button>
      <button type="button" onClick={() => { setPrevious(points); setPoints([]); setActive(null); setRaw(null); setError(''); }}>{ui("Effacer pour dessiner")}</button>
    </div>
    {mode === 'points' && <>
      <label>{ui("Point à ajuster")}<select aria-label={ui("Point à ajuster")} value={active ?? ''} onChange={e => setActive(e.target.value === '' ? null : Number(e.target.value))}>
        <option value="">{ui("Choisir un point")}</option>{points.map((_, i) => <option key={i} value={i}>{ui("Point ")}{i + 1}</option>)}
      </select></label>
      {active !== null && points[active] && <div className={styles.grid}>{(['x', 'y'] as const).map(axis => <label key={axis}>{axis === 'x' ? ui('Horizontal') : ui('Vertical')} (%)
        <input type="number" min={0} max={100} value={Math.round(points[active][axis] * 100)} onChange={e => updatePoint(active, { [axis]: Math.min(100, Math.max(0, Number(e.target.value))) / 100 })}/>
      </label>)}</div>}
      <button type="button" disabled={active === null} onClick={() => { setPoints(v => v.filter((_, i) => i !== active)); setActive(null); setRaw(null); setError(''); }}>{ui("Retirer ce point")}</button>
    </>}
    <p id="curve-status" role="status" className={styles.hint}>{problem || `${points.length} points · votre courbe est prête. Dimensions : ${part.width} × ${part.depth} × ${part.height} cm.`}</p>
    <button type="button" className={`${styles.primary} ${styles.fullButton}`} disabled={disabled || !!problem || !!raw} onClick={() => onApply({ shape: lathe ? 'lathe' : 'spline', points })}>{ui("Générer ma forme en 3D")}</button>
    <p className={styles.hint}>{ui("La forme remplace uniquement « ")}{part.name}{ui(" ». Les autres éléments restent en place. Les profils tournés créent des volumes pleins ; pour une pièce creuse, un travail de modélisation supplémentaire est nécessaire.")}</p>
  </details>;
}
