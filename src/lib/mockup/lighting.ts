import { PMREMGenerator, type Scene, type WebGLRenderer } from 'three';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';

/** Local image-based lighting for imported PBR finishes, with no network HDRI dependency. */
export function prepareMockupLighting(gl: WebGLRenderer, scene: Scene, strength = 1): () => void {
  const previous = scene.environment, intensity = scene.environmentIntensity;
  const room = new RoomEnvironment(), generator = new PMREMGenerator(gl);
  let environment: ReturnType<PMREMGenerator['fromScene']>;
  try { environment = generator.fromScene(room, 0.04); }
  finally { room.dispose(); generator.dispose(); }
  scene.environment = environment.texture;
  scene.environmentIntensity = strength;
  return () => {
    scene.environment = previous;
    scene.environmentIntensity = intensity;
    environment.dispose();
  };
}
