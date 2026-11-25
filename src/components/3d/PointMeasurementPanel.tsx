"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { formatPointDistance, pointDistance, type MeasuredPoint } from '@/lib/3d/point-measurement';
import styles from './PointMeasurement.module.css';

export function PointMeasurementPanel({ points, error, onReset, onClose }: {
  points: MeasuredPoint[]; error: string; onReset: () => void; onClose: () => void;
}) {
  const ui = useTranslations();
  const distance = points.length === 2 ? pointDistance(points[0], points[1]) : null;
  return <section className={styles.panel} aria-label={ui("Mesure entre deux éléments")} aria-live="polite">
    <div className={styles.heading}><strong>{ui("Deux clics, une distance")}</strong><div>
      {points.length > 0 && <button type="button" onClick={onReset}>{ui("Nouvelle mesure")}</button>}
      <button type="button" onClick={onClose}>{ui("Terminer la mesure")}</button>
    </div></div>
    {!distance && <p>{ui(points.length ? 'Point A posé. Cliquez sur le point à mesurer du second élément.' : '1 · Cliquez sur le tronc du palmier, un mur ou tout autre point. 2 · Cliquez sur le bord de la piscine ou sur votre point d’arrivée.')}</p>}
    {points.length > 0 && <p className={styles.targets}>A · {points[0].label}{points[1] && <> → B · {points[1].label}</>}</p>}
    {distance && <dl className={styles.results}>
      <div><dt>{ui("Distance directe A → B")}</dt><dd data-testid="measure-direct">{formatPointDistance(distance.direct)}</dd></div>
      <div><dt>{ui("Distance au sol")}</dt><dd data-testid="measure-horizontal">{formatPointDistance(distance.horizontal)}</dd></div>
      <div><dt>{ui("Différence de hauteur B − A")}</dt><dd data-testid="measure-height">{distance.height > 0 ? '+' : ''}{formatPointDistance(distance.height)}</dd></div>
    </dl>}
    {error && <p role="status">{error}</p>}
    <small>{ui("Mesure des points cliqués sur la 3D, selon l’échelle du plan. Pour un palmier, cliquez sur le tronc pour mesurer depuis le tronc. Glissez pour tourner ; clic droit ou deux doigts pour déplacer la vue.")}</small>
  </section>;
}
