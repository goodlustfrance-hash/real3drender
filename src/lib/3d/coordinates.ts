import type { Coordinate, Dimensions, ImageToPlanTransform, PlanUnit } from "../../types";
import type { WorldCoordinate } from "./types";

const unitToMeters: Record<PlanUnit, number> = { m: 1, cm: 0.01, mm: 0.001 };
const finite = (value: number, label: string) => { if (!Number.isFinite(value)) throw new RangeError(`${label} doit être fini.`); return value; };

export function toMeters(value: number, unit: PlanUnit): number { return finite(value, "La valeur") * unitToMeters[unit]; }
export function convertUnit(value: number, from: PlanUnit, to: PlanUnit): number { return toMeters(value, from) / unitToMeters[to]; }
export function pixelToPlanCoordinate(pixel: Coordinate, transform: ImageToPlanTransform): Coordinate { finite(pixel.x, "pixel.x"); finite(pixel.y, "pixel.y"); if (!Number.isFinite(transform.scaleX) || !Number.isFinite(transform.scaleY) || transform.scaleX <= 0 || transform.scaleY <= 0) throw new RangeError("Les échelles image doivent être positives et finies."); const radians = finite(transform.rotationDegrees, "rotationDegrees") * Math.PI / 180; const scaledX = pixel.x * transform.scaleX + finite(transform.offsetX, "offsetX"); const scaledY = pixel.y * transform.scaleY + finite(transform.offsetY, "offsetY"); return { x: scaledX * Math.cos(radians) - scaledY * Math.sin(radians), y: scaledX * Math.sin(radians) + scaledY * Math.cos(radians), space: "plan" }; }
export function planToWorldCoordinate(point: Coordinate, unit: PlanUnit, elevationZ: number): WorldCoordinate { return { x: toMeters(point.x, unit), y: finite(elevationZ, "elevationZ"), z: toMeters(point.y, unit) }; }
/** Inverse partielle de planToWorldCoordinate, pour le seul plan horizontal (X/Z monde) : utilisée
 *  par le glisser-déposer depuis le catalogue (voir SceneDropTarget.tsx), qui résout un point du
 *  SOL par lancer de rayon — l'élévation monde (Y) n'a pas de sens à convertir ici, un meuble
 *  déposé reste toujours au niveau du sol (elevationZ: 0), exactement comme un meuble ajouté par
 *  clic (voir addFurniture dans Real3DScene.tsx). */
export function worldToPlanCoordinate(point: { x: number; z: number }, unit: PlanUnit): Coordinate { return { x: convertUnit(finite(point.x, "x"), "m", unit), y: convertUnit(finite(point.z, "z"), "m", unit) }; }
export function dimensionsToMeters(dimensions: Dimensions, unit: PlanUnit): Dimensions { if (!Number.isFinite(dimensions.width) || !Number.isFinite(dimensions.height) || dimensions.width < 0 || dimensions.height < 0) throw new RangeError("Les dimensions doivent être finies et positives ou nulles."); return { width: toMeters(dimensions.width, unit), height: toMeters(dimensions.height, unit) }; }