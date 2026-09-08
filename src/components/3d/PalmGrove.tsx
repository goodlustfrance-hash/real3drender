"use client";
import { useLayoutEffect, useMemo, useRef } from "react";
import * as THREE from "three";
import { useFrame } from "@react-three/fiber";
import { toMeters } from "@/lib/3d/coordinates";
import { buildPalm, PALM_VARIANTS, type PalmDetail } from "@/lib/3d/palm-geometry";
import type { SitePalmPlacement } from "@/lib/3d/site-vegetation";
import type { PlanUnit } from "@/types";

// LES PALMIERS DU JARDIN, EN INSTANCES
// (ticket « PALMIERS PREMIUM + VÉGÉTATION EXTÉRIEURE HAUT DE GAMME »).
//
// La géométrie vient de palm-geometry.ts ; ce composant ne fait que la POSER. Trois décisions y
// tiennent tout le budget du point 2 :
//
//  1. GÉOMÉTRIE PARTAGÉE. Onze sujets, trois silhouettes : au plus trois géométries par finesse,
//     jamais onze. Le cache est au niveau du module, donc changer de niveau ou rouvrir le panneau
//     ne reconstruit rien.
//  2. INSTANCIATION. Un seul appel de dessin par (silhouette, finesse) réellement à l'écran, au lieu
//     d'un appel par sujet. Le modèle glTF précédent en demandait deux par sujet, soit vingt-deux.
//  3. NIVEAU DE DÉTAIL. Un palmier à quatre-vingts mètres occupe quelques dizaines de pixels :
//     lui compter ses folioles est une dépense sans contrepartie. Le sujet bascule alors sur une
//     palme à limbe plein, de MÊME silhouette et de même nombre de palmes — c'est le détail qui
//     tombe, pas la forme, et c'est pour cela que la bascule ne se voit pas.
//
// Une seule matière pour tout : la couleur est portée par les SOMMETS (`vertexColors`), ce qui
// remplace les textures — rien à télécharger, rien à décoder, et le stipe garde quand même ses
// nuances entre creux et arêtes. `DoubleSide` est obligatoire : une foliole est une surface sans
// épaisseur, et la moitié de la couronne serait invisible sans lui.

const DETAILS: PalmDetail[] = ["near", "medium", "far"];
/** Au-delà de ces distances (mètres, caméra → pied du sujet), la finesse baisse d'un cran. */
const NEAR_LIMIT_M = 28;
const MEDIUM_LIMIT_M = 70;
/** Les distances ne sont réexaminées que quatre fois par seconde : une bascule de finesse ne se
 *  décide pas à l'image près, et onze mesures par image seraient onze de trop. */
const REFRESH_S = 0.25;

const geometries = new Map<string, THREE.BufferGeometry>();
export function palmGeometry(variant: number, detail: PalmDetail): THREE.BufferGeometry {
  const key = `${variant}:${detail}`;
  const known = geometries.get(key);
  if (known) return known;
  const data = buildPalm(variant, detail);
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute("position", new THREE.BufferAttribute(data.positions, 3));
  geometry.setAttribute("normal", new THREE.BufferAttribute(data.normals, 3));
  geometry.setAttribute("color", new THREE.BufferAttribute(data.colors, 3));
  geometry.setIndex(new THREE.BufferAttribute(data.indices, 1));
  geometry.computeBoundingSphere();
  geometry.name = `palm:${key}`;
  geometries.set(key, geometry);
  return geometry;
}

let material: THREE.Material | null = null;
function palmMaterial(): THREE.Material {
  if (material) return material;
  material = new THREE.MeshStandardMaterial({ vertexColors: true, side: THREE.DoubleSide, roughness: 0.88, metalness: 0 });
  material.name = "site:palm";
  return material;
}

/** Les sujets d'une même silhouette, répartis entre les trois finesses selon leur éloignement. */
function PalmVariant({ variant, matrices }: { variant: number; matrices: THREE.Matrix4[] }) {
  const meshes = useRef<Array<THREE.InstancedMesh | null>>([null, null, null]);
  const buckets = useRef<number[]>([]);
  const wait = useRef(0);
  const anchors = useMemo(() => matrices.map((matrix) => new THREE.Vector3().setFromMatrixPosition(matrix)), [matrices]);

  const apply = (next: number[]) => {
    for (let detail = 0; detail < DETAILS.length; detail += 1) {
      const mesh = meshes.current[detail];
      if (!mesh) continue;
      let count = 0;
      for (let index = 0; index < matrices.length; index += 1) {
        if (next[index] !== detail) continue;
        mesh.setMatrixAt(count, matrices[index]);
        count += 1;
      }
      mesh.count = count;
      mesh.visible = count > 0;
      mesh.instanceMatrix.needsUpdate = true;
    }
    buckets.current = next;
  };

  // Avant la première image, tout est en finesse maximale : un sujet affiché trop fin pendant un
  // quart de seconde se remarquerait, l'inverse non. Un rendu ultérieur ne REMET PAS tout au plus
  // fin : il réécrit la répartition courante, sinon changer de niveau ferait clignoter le jardin.
  // eslint-disable-next-line react-hooks/exhaustive-deps
  useLayoutEffect(() => { apply(matrices.map((_, index) => buckets.current[index] ?? 0)); }, [matrices]);

  useFrame((state, delta) => {
    wait.current += delta;
    if (wait.current < REFRESH_S) return;
    wait.current = 0;
    const camera = state.camera.position;
    const next = anchors.map((anchor) => {
      const distance = anchor.distanceTo(camera);
      return distance < NEAR_LIMIT_M ? 0 : distance < MEDIUM_LIMIT_M ? 1 : 2;
    });
    if (next.every((detail, index) => detail === buckets.current[index])) return;
    apply(next);
  });

  return <>
    {DETAILS.map((detail, index) => <instancedMesh
      key={detail}
      ref={(mesh) => { meshes.current[index] = mesh; }}
      args={[undefined, undefined, Math.max(1, matrices.length)]}
      geometry={palmGeometry(variant, detail)}
      material={palmMaterial()}
      // Maillage et matière sont PARTAGÉS entre tous les sujets et survivent au démontage du groupe
      // (changement de projet, passage en plein écran) : les laisser libérer avec la scène les
      // rendrait inutilisables au remontage suivant.
      dispose={null}
      // Onze sujets répartis sur tout le terrain : les trier par troncature de frustum coûterait
      // plus cher que les trois appels de dessin ainsi économisés, et une InstancedMesh dont la
      // sphère englobante n'est pas retenue à chaque bascule ferait disparaître des arbres.
      frustumCulled={false}
    />)}
  </>;
}

/** Toute la palmeraie du plan de masse. Les positions viennent du dossier et ne sont pas touchées :
 *  ce composant ne décide que de la silhouette, de l'orientation et de la finesse. */
export function PalmGrove({ palms, unit }: { palms: SitePalmPlacement[]; unit: PlanUnit }) {
  const byVariant = useMemo(() => {
    const groups = new Map<number, THREE.Matrix4[]>();
    for (const palm of palms) {
      const matrix = new THREE.Matrix4().compose(
        new THREE.Vector3(toMeters(palm.position.x, unit), palm.elevationZ, toMeters(palm.position.y, unit)),
        new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 1, 0), palm.rotationY),
        // Le palmier est construit à hauteur 1 : la hauteur EST l'échelle, et elle est uniforme —
        // un palmier étiré en hauteur seule aurait des palmes ovales.
        new THREE.Vector3(palm.height, palm.height, palm.height),
      );
      const variant = ((palm.variant % PALM_VARIANTS) + PALM_VARIANTS) % PALM_VARIANTS;
      const group = groups.get(variant);
      if (group) group.push(matrix); else groups.set(variant, [matrix]);
    }
    return [...groups.entries()].sort((first, second) => first[0] - second[0]);
  }, [palms, unit]);

  if (byVariant.length === 0) return null;
  return <group
    name="site-palms"
    userData={{ entityType: "site-vegetation", kind: "palm", label: palms[0].label, note: palms[0].note, zones: palms.map((palm) => palm.zoneId) }}
  >
    {byVariant.map(([variant, matrices]) => <PalmVariant key={variant} variant={variant} matrices={matrices} />)}
  </group>;
}
