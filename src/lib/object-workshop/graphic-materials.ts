import {
  CanvasTexture,
  ClampToEdgeWrapping,
  Group,
  Matrix3,
  Mesh,
  MeshStandardMaterial,
  RepeatWrapping,
  SRGBColorSpace,
  Vector3,
} from "three";
import { surfaceDecal } from "../3d/surface-decal.ts";
import type { ObjectDesign, ObjectPart } from "./design.ts";
import type { GraphicDecal, GraphicTexture } from "./graphics.ts";
import { graphicCanvas } from "./graphic-canvas.ts";
import { applyFinishMap, configureObjectMaterial } from "./material-finish.ts";

export type GraphicCanvases = Record<string, HTMLCanvasElement>;
export async function loadGraphicCanvases(
  design: Pick<ObjectDesign, "graphics">,
  signal?: AbortSignal,
): Promise<GraphicCanvases> {
  return Object.fromEntries(
    await Promise.all(
      Object.values(design.graphics ?? {}).map(
        async (asset) =>
          [asset.id, await graphicCanvas(asset, signal)] as const,
      ),
    ),
  );
}
export function configurePattern(
  texture: CanvasTexture,
  settings: GraphicTexture,
) {
  texture.wrapS = texture.wrapT = RepeatWrapping;
  texture.colorSpace = SRGBColorSpace;
  texture.repeat.set(...settings.repeat);
  texture.offset.set(...settings.offset);
  texture.center.set(0.5, 0.5);
  texture.rotation = settings.rotation;
  texture.updateMatrix();
}
/** Update PBR parameters and UV transforms without rebuilding the model's geometry. */
export function updateGraphicMaterials(
  model: Group,
  design: ObjectDesign,
  canvases: GraphicCanvases,
) {
  model.traverse((node) => {
    if (
      !(node instanceof Mesh) ||
      node.userData.graphicDecal ||
      !(node.material instanceof MeshStandardMaterial)
    )
      return;
    const part = design.parts.find((p) => p.id === node.userData.partId);
    if (!part) return;
    const material = node.material;
    configureObjectMaterial(material,part);
    const canvas = part.texture ? canvases[part.texture.assetId] : undefined;
    if (!canvas) { applyFinishMap(material,part); return; }
    material.userData.finishPattern=undefined;
    if (material.map?.image !== canvas) {
      material.map?.dispose();
      material.map = new CanvasTexture(canvas);
      material.needsUpdate = true;
    }
    configurePattern(material.map as CanvasTexture, part.texture!);
  });
}
export function createGraphicDecals(
  model: Group,
  design: ObjectDesign,
  canvases: GraphicCanvases,
): Group {
  const group = new Group();
  group.name = "Branding";
  group.userData.graphicDecal = true;
  model.updateMatrixWorld(true);
  for (const part of design.parts) {
    const target = model.children.find(
      (node) => node instanceof Mesh && node.userData.partId === part.id,
    ) as Mesh | undefined;
    if (!target) continue;
    const dimensions = new Vector3(
        part.width,
        part.height,
        part.depth,
      ).multiplyScalar(0.01),
      edge = Math.max(...dimensions.toArray());
    for (const decal of part.decals ?? []) {
      const canvas = canvases[decal.assetId];
      if (!canvas) continue;
      const position = target.localToWorld(
        new Vector3(...decal.position).multiply(dimensions),
      );
      const normal = new Vector3(...decal.normal)
        .divide(dimensions)
        .normalize()
        .applyMatrix3(new Matrix3().getNormalMatrix(target.matrixWorld))
        .normalize();
      const geometry = surfaceDecal(target, position, normal, decal.size[0] * edge, canvas.width / canvas.height, decal.rotation).geometry;
      const texture = new CanvasTexture(canvas);
      texture.colorSpace = SRGBColorSpace;
      texture.wrapS = texture.wrapT = ClampToEdgeWrapping;
      const material = new MeshStandardMaterial({
        map: texture,
        transparent: true,
        depthWrite: false,
        polygonOffset: true,
        polygonOffsetFactor: -4,
        roughness: 0.65,
      });
      const mesh = new Mesh(geometry, material);
      mesh.name = `Logo · ${design.graphics?.[decal.assetId]?.name ?? decal.id}`;
      mesh.userData = { partId: part.id, graphicDecal: true, decalId: decal.id };
      mesh.raycast = () => {};
      group.add(mesh);
    }
  }
  return group;
}
export function decalAtHit(
  part: ObjectPart,
  mesh: Mesh,
  point: Vector3,
  normal: Vector3,
  options: {
    assetId: string;
    widthCm: number;
    aspect: number;
    rotation: number;
  },
): GraphicDecal {
  const dimensions = new Vector3(
      part.width,
      part.height,
      part.depth,
    ).multiplyScalar(0.01),
    edge = Math.max(...dimensions.toArray());
  const fitted = surfaceDecal(mesh, point, normal.clone().applyMatrix3(new Matrix3().getNormalMatrix(mesh.matrixWorld)).normalize(), options.widthCm / 100, options.aspect, options.rotation);
  fitted.geometry.dispose();
  const position = mesh.worldToLocal(fitted.position.clone()).divide(dimensions);
  // face.normal is already in the mesh's local space; undo dimension scaling for persistence.
  const unitNormal = normal.clone().multiply(dimensions).normalize();
  const width = fitted.width,
    height = width / options.aspect,
    depth = Math.max(
      0.001,
      Math.min(width * 0.3, Math.min(...dimensions.toArray()) * 0.5),
    );
  return {
    id: crypto.randomUUID(),
    assetId: options.assetId,
    position: position.toArray(),
    normal: unitNormal.toArray(),
    size: [width / edge, height / edge, depth / edge],
    rotation: options.rotation,
  };
}
