"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { Html, Line } from "@react-three/drei";
import { centimeters, type PlacementFootprint, type PlacementMeasurement } from "@/lib/3d/placement-measurements";

export function PlacementMeasureOverlay({ source, target, measurement }: { source:PlacementFootprint;target:PlacementFootprint|null;measurement:PlacementMeasurement|null }) {
  const ui = useTranslations();
  const height=Math.max(source.elevation,target?.elevation??0)+.08;
  const badge={background:"#fffaf2",color:"#4b3822",border:"1px solid #bc955f",padding:"6px 9px",borderRadius:8,fontSize:13,whiteSpace:"nowrap" as const,pointerEvents:"none" as const,boxShadow:"0 2px 8px #0004"};
  return <group userData={{renderHelper:true}}>
    <Html position={[source.center.x,source.elevation+.25,source.center.y]} center style={{pointerEvents:"none"}}><span style={badge}>↕ {centimeters(source.elevation)}{ui(" cm · niveau 0")}</span></Html>
    {measurement&&!measurement.overlapping&&<>
      <Line points={[[measurement.start.x,height,measurement.start.y],[measurement.end.x,height,measurement.end.y]]} color="#b85f19" lineWidth={2} depthTest={false}/>
      <Html position={[(measurement.start.x+measurement.end.x)/2,height+.15,(measurement.start.y+measurement.end.y)/2]} center style={{pointerEvents:"none"}}><span style={badge}>{ui("Bords au sol : ")}{centimeters(measurement.gap)}{ui(" cm")}</span></Html>
    </>}
  </group>;
}
