"use client";
import { PerspectiveCamera } from "@react-three/drei";
import type { WorldCoordinate } from "@/lib/3d/types";

export function SceneCamera({ position = { x: 8, y: 7, z: 9 }, fieldOfView = 45 }: { position?: WorldCoordinate; fieldOfView?: number }) { return <PerspectiveCamera makeDefault position={[position.x, position.y, position.z]} fov={fieldOfView} near={0.1} far={Math.max(200, Math.hypot(position.x, position.y, position.z) * 4)} />; }
