"use client";
import { Html, Line } from '@react-three/drei';
import type { Wall, PlanUnit } from '@/types';
import type { WallConnection } from '@/lib/3d/wall-connections';
import { toMeters } from '@/lib/3d/coordinates';
import styles from './PointMeasurement.module.css';

export function WallConnectionGuide({wall,unit,connections,elevation}:{wall:Wall;unit:PlanUnit;connections:WallConnection[];elevation:number}) {
  const height = elevation + toMeters((wall.baseElevationZ ?? 0) + (wall.height ?? 0),unit);
  return <group userData={{renderHelper:true}}>
    {(['start','end'] as const).map((end,i)=><Html key={end} position={[toMeters(wall[end].x,unit),height+.03,toMeters(wall[end].y,unit)]} center style={{pointerEvents:'none'}}><span className={styles.point}>{i?'B':'A'}</span></Html>)}
    {connections.map(c=><Line key={c.end} points={[[toMeters(wall[c.end].x,unit),height,toMeters(wall[c.end].y,unit)],[toMeters(c.point.x,unit),height,toMeters(c.point.y,unit)]]} color="#bc6e28" lineWidth={3} dashed dashSize={.05} gapSize={.03} depthTest={false} />)}
  </group>;
}
