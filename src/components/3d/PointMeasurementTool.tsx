"use client";
import { useEffect, useRef } from 'react';
import { useThree } from '@react-three/fiber';
import { Html, Line } from '@react-three/drei';
import { Raycaster, Vector2 } from 'three';
import { ScenePointerGesture } from '@/lib/3d/pointer-gesture';
import { pickMeasurementPoint, pointDistance, formatPointDistance, type MeasuredPoint } from '@/lib/3d/point-measurement';
import styles from './PointMeasurement.module.css';

export function PointMeasurementTool({ points, labels, onPoint, onCancel }: {
  points: MeasuredPoint[]; labels: ReadonlyMap<string, string>;
  onPoint: (point: MeasuredPoint | null) => void; onCancel: () => void;
}) {
  const { gl, camera, scene } = useThree();
  const handlers = useRef({ onPoint, onCancel, labels });
  useEffect(() => { handlers.current = { onPoint, onCancel, labels }; }, [onPoint, onCancel, labels]);
  useEffect(() => {
    const canvas = gl.domElement, gesture = new ScenePointerGesture(), raycaster = new Raycaster();
    const down = (event: PointerEvent) => gesture.down(event);
    const move = (event: PointerEvent) => gesture.move(event);
    const up = (event: PointerEvent) => {
      if (!gesture.up(event)) return;
      const rect = canvas.getBoundingClientRect();
      camera.updateMatrixWorld();
      raycaster.setFromCamera(new Vector2((event.clientX - rect.left) / rect.width * 2 - 1, 1 - (event.clientY - rect.top) / rect.height * 2), camera);
      handlers.current.onPoint(pickMeasurementPoint(scene, raycaster, handlers.current.labels));
    };
    const cancel = (event: PointerEvent) => gesture.cancel(event.pointerId);
    const stopSelection = (event: MouseEvent) => event.stopImmediatePropagation();
    const key = (event: KeyboardEvent) => { if (event.key === 'Escape') handlers.current.onCancel(); };
    canvas.addEventListener('pointerdown', down, true); canvas.addEventListener('pointermove', move, true);
    canvas.addEventListener('pointerup', up, true); canvas.addEventListener('pointercancel', cancel, true);
    canvas.addEventListener('click', stopSelection, true); window.addEventListener('keydown', key);
    return () => {
      canvas.removeEventListener('pointerdown', down, true); canvas.removeEventListener('pointermove', move, true);
      canvas.removeEventListener('pointerup', up, true); canvas.removeEventListener('pointercancel', cancel, true);
      canvas.removeEventListener('click', stopSelection, true); window.removeEventListener('keydown', key);
    };
  }, [gl, camera, scene]);
  return <group userData={{ renderHelper: true }}>
    {points.length === 2 && <Line points={points.map(p => [p.x, p.y, p.z])} color="#c76516" lineWidth={2} depthTest={false} />}
    {points.length === 2 && <Html position={[(points[0].x+points[1].x)/2,(points[0].y+points[1].y)/2,(points[0].z+points[1].z)/2]} center style={{pointerEvents:'none'}}><span className={styles.distance} data-testid="measure-on-scene"><small>A ↔ B</small>{formatPointDistance(pointDistance(points[0],points[1]).direct)}</span></Html>}
    {points.map((point, i) => <Html key={i} position={[point.x, point.y, point.z]} center style={{ pointerEvents: 'none' }}><span className={styles.point}>{i === 0 ? 'A' : 'B'}</span></Html>)}
  </group>;
}
