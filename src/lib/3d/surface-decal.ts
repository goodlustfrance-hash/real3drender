import { BufferGeometry, Euler, Float32BufferAttribute, Matrix3, Mesh, Quaternion, Vector3 } from 'three';
import { DecalGeometry } from 'three/addons/geometries/DecalGeometry.js';

/** Project only onto the facing surface, keeping the image's aspect and full extent.
 * All working vertices are owned copies in world space; imported geometry is untouched. */
export function surfaceDecal(mesh: Mesh, point: Vector3, normal: Vector3, width: number, aspect: number, angle: number) {
  mesh.updateWorldMatrix(true, false);
  const direction = normal.clone().normalize();
  const rotation = new Quaternion().setFromUnitVectors(new Vector3(0, 0, 1), direction)
    .multiply(new Quaternion().setFromAxisAngle(new Vector3(0, 0, 1), angle));
  const inverse = rotation.clone().invert(), normalMatrix = new Matrix3().getNormalMatrix(mesh.matrixWorld);
  const source = mesh.geometry, positions = source.getAttribute('position'), normals = source.getAttribute('normal');
  const index = source.getIndex(), count = index?.count ?? positions.count;
  const vertices: number[] = [], shading: number[] = [];
  const min = new Vector3(Infinity, Infinity, Infinity), max = new Vector3(-Infinity, -Infinity, -Infinity);
  const a = new Vector3(), b = new Vector3(), c = new Vector3(), face = new Vector3(), edge = new Vector3(), local = new Vector3(), n = new Vector3();
  for (let i = 0; i < count; i += 3) {
    const ids = [index ? index.getX(i) : i, index ? index.getX(i + 1) : i + 1, index ? index.getX(i + 2) : i + 2];
    a.fromBufferAttribute(positions, ids[0]).applyMatrix4(mesh.matrixWorld);
    b.fromBufferAttribute(positions, ids[1]).applyMatrix4(mesh.matrixWorld);
    c.fromBufferAttribute(positions, ids[2]).applyMatrix4(mesh.matrixWorld);
    face.subVectors(b, a).cross(edge.subVectors(c, a)).normalize();
    if (face.dot(direction) < .35) continue;
    [a, b, c].forEach((v, j) => {
      vertices.push(v.x, v.y, v.z);
      n.copy(face); if (normals) n.fromBufferAttribute(normals, ids[j]).applyMatrix3(normalMatrix).normalize();
      shading.push(n.x, n.y, n.z);
      local.copy(v).sub(point).applyQuaternion(inverse); min.min(local); max.max(local);
    });
  }
  if (!vertices.length) throw Error('Cette face ne permet pas de poser le visuel. Choisissez une autre surface.');
  const maxWidth = Math.max(.0001, Math.min(max.x - min.x, (max.y - min.y) * aspect) * .96);
  let fittedWidth = Math.max(.0001, Math.min(width, maxWidth));
  const depth = Math.max(Math.abs(min.z), Math.abs(max.z)) * 2 + .002;
  const facing = new BufferGeometry();
  facing.setAttribute('position', new Float32BufferAttribute(vertices, 3));
  facing.setAttribute('normal', new Float32BufferAttribute(shading, 3));
  const proxy = new Mesh(facing, mesh.material);
  try {
    const project = (candidateWidth: number) => {
      const height = candidateWidth / aspect;
      const center = new Vector3(
        Math.max(min.x + candidateWidth / 2, Math.min(max.x - candidateWidth / 2, 0)),
        Math.max(min.y + height / 2, Math.min(max.y - height / 2, 0)), 0,
      ).applyQuaternion(rotation).add(point);
      const geometry = new DecalGeometry(proxy, center, new Euler().setFromQuaternion(rotation), new Vector3(candidateWidth, height, depth));
      const uv = geometry.getAttribute('uv');
      let coverage = 0;
      for (let i = 0; i < uv.count; i += 3) {
        coverage += Math.abs((uv.getX(i + 1) - uv.getX(i)) * (uv.getY(i + 2) - uv.getY(i)) - (uv.getY(i + 1) - uv.getY(i)) * (uv.getX(i + 2) - uv.getX(i))) / 2;
      }
      return {geometry, center, coverage};
    };
    let rejectedWidth: number | undefined;
    for (let attempt = 0; attempt < 24; attempt++) {
      let candidate = project(fittedWidth);
      if (candidate.coverage >= .999999) {
        // Refine the first fitting size instead of snapping down by 18%. Without this,
        // pulling a corner farther out could make the visible logo suddenly smaller.
        if (rejectedWidth !== undefined) {
          let high = rejectedWidth;
          for (let step = 0; step < 12; step++) {
            const middle = (fittedWidth + high) / 2, probe = project(middle);
            if (probe.coverage >= .999999) {
              candidate.geometry.dispose(); candidate = probe; fittedWidth = middle;
            } else {probe.geometry.dispose(); high = middle;}
          }
        }
        const {geometry, center} = candidate, uv = geometry.getAttribute('uv');
        for(let i=0;i<uv.count;i++)uv.setXY(i,Math.max(0,Math.min(1,uv.getX(i))),Math.max(0,Math.min(1,uv.getY(i))));
        return {geometry, width: fittedWidth, maxWidth, position: center, depth};
      }
      candidate.geometry.dispose(); rejectedWidth = fittedWidth; fittedWidth *= .82;
    }
    throw Error('Le visuel dépasse cette surface. Cliquez plus près de son centre ou choisissez une face plus large.');
  } finally { facing.dispose(); }
}
