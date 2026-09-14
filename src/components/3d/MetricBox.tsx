"use client";
import { useEffect, useMemo } from 'react';
import { metricBoxGeometry } from '@/lib/3d/metric-box';
export function MetricBox({width,height,depth,offset=0}:{width:number;height:number;depth:number;offset?:number}) {
  const geometry=useMemo(()=>metricBoxGeometry(width,height,depth,offset),[width,height,depth,offset]);
  useEffect(()=>()=>geometry.dispose(),[geometry]);
  return <primitive attach="geometry" object={geometry}/>;
}
