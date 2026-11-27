// LA VIDÉO DE VISITE, ENREGISTRÉE DEPUIS LA MAQUETTE.
//
// Chaque image est la scène 3D du projet, rendue par le moteur de l'application le long d'un
// parcours de caméra (tour-path.ts), puis encodée DANS LE NAVIGATEUR. Aucun service extérieur,
// aucun crédit : la vidéo existe dès que la maquette existe, et montre exactement le projet.
//
// DEUX ENCODAGES :
//   - WebCodecs + MP4 (H.264) quand le navigateur l'offre : les images sont produites une à une,
//     hors du temps réel. La vidéo est fluide et complète même sur un appareil lent, et le MP4 se
//     publie partout (réseaux sociaux, messageries, sites d'annonces).
//   - à défaut, MediaRecorder : la scène est filmée en temps réel, au format que le navigateur
//     sait écrire (WebM le plus souvent).
import { ArrayBufferTarget, Muxer } from "mp4-muxer";
import { Box3, PerspectiveCamera, Vector2, type Camera, type Scene, type WebGLRenderer } from "three";
import { visibleModelBounds } from "./scene-render-camera.ts";
import { azimuthFrom, FLYOVER_FOV_DEGREES, loopingTour, tourPose, type TourBounds, type TourKind } from "./tour-path.ts";

export interface TourVideoSettings { kind: TourKind; seconds: number; width: number; height: number; fps: number }
export interface TourVideoResult { blob: Blob; mimeType: string; extension: "mp4" | "webm"; width: number; height: number; seconds: number; frames: number; realtime: boolean }

const DEFAULT_FOV = 40;
/** Débit visé : ~12 Mbit/s en 1080p30, ~5 Mbit/s en 720p30 — net sur des arêtes d'architecture. */
const BITS_PER_PIXEL_FRAME = 0.19;
/** Profils H.264 essayés, du plus efficace au plus répandu ; puis VP9, que certains navigateurs
 *  sans H.264 savent encoder dans un MP4. */
const CODECS: Array<{ codec: string; container: "avc" | "vp9" }> = [
  { codec: "avc1.640028", container: "avc" }, { codec: "avc1.4d0028", container: "avc" }, { codec: "avc1.42e028", container: "avc" },
  { codec: "avc1.42001f", container: "avc" }, { codec: "vp09.00.40.08", container: "vp9" },
];
const RECORDER_TYPES = ["video/mp4;codecs=avc1.42E01E", "video/webm;codecs=vp9", "video/webm;codecs=vp8", "video/webm"];

const pause = (milliseconds: number) => new Promise<void>((resolve) => setTimeout(resolve, milliseconds));

function boundsOf(scene: Scene): TourBounds {
  const box: Box3 = visibleModelBounds(scene);
  if (box.isEmpty()) throw new Error("La maquette est vide : il n’y a rien à filmer.");
  return { min: { x: box.min.x, y: box.min.y, z: box.min.z }, max: { x: box.max.x, y: box.max.y, z: box.max.z } };
}

async function pickEncoder(settings: TourVideoSettings, bitrate: number): Promise<{ config: VideoEncoderConfig; container: "avc" | "vp9" } | null> {
  if (typeof VideoEncoder === "undefined" || typeof VideoFrame === "undefined") return null;
  for (const { codec, container } of CODECS) {
    const config: VideoEncoderConfig = { codec, width: settings.width, height: settings.height, bitrate, framerate: settings.fps };
    try { if ((await VideoEncoder.isConfigSupported(config)).supported) return { config, container }; } catch { /* profil suivant */ }
  }
  return null;
}

/** Enregistre la vidéo. `camera` : la vue actuelle de l'utilisateur — elle donne le point de départ
 *  du parcours et n'est jamais déplacée. Le moteur de rendu retrouve sa taille en sortant. */
export async function recordTourVideo(gl: WebGLRenderer, scene: Scene, camera: Camera, settings: TourVideoSettings, signal: AbortSignal, progress: (done: number) => void): Promise<TourVideoResult> {
  const { kind, seconds, fps } = settings;
  const width = Math.max(2, Math.round(settings.width / 2) * 2), height = Math.max(2, Math.round(settings.height / 2) * 2);
  if (!(seconds > 0 && seconds <= 120) || !(fps >= 10 && fps <= 60)) throw new Error("Réglages de vidéo invalides");
  const bounds = boundsOf(scene);
  const fov = kind === "flyover" ? FLYOVER_FOV_DEGREES : camera instanceof PerspectiveCamera ? camera.fov : DEFAULT_FOV;
  const aspect = width / height;
  const start = azimuthFrom(camera.getWorldPosition(camera.position.clone()), bounds);
  const reach = Math.hypot(bounds.max.x - bounds.min.x, bounds.max.y - bounds.min.y, bounds.max.z - bounds.min.z);
  const tourCamera = new PerspectiveCamera(fov, aspect, 0.1, Math.max(500, reach * 20));
  const frames = Math.max(2, Math.round(seconds * fps));
  const place = (index: number) => {
    // Un tour complet ne répète pas sa première image ; les autres parcours finissent sur la dernière.
    const pose = tourPose(kind, loopingTour(kind) ? index / frames : index / (frames - 1), bounds, aspect, fov, start);
    tourCamera.position.set(pose.position.x, pose.position.y, pose.position.z);
    tourCamera.lookAt(pose.target.x, pose.target.y, pose.target.z);
    tourCamera.updateMatrixWorld(true);
    gl.render(scene, tourCamera);
  };

  const previousSize = gl.getSize(new Vector2()), previousRatio = gl.getPixelRatio(), previousTarget = gl.getRenderTarget();
  try {
    gl.setRenderTarget(null);
    gl.setPixelRatio(1);
    gl.setSize(width, height, false);
    await gl.compileAsync(scene, tourCamera);
    signal.throwIfAborted();
    const bitrate = Math.round(width * height * fps * BITS_PER_PIXEL_FRAME);
    const encoding = await pickEncoder({ ...settings, width, height }, bitrate);
    if (encoding) {
      const began = performance.now();
      const target = new ArrayBufferTarget();
      const muxer = new Muxer({ target, video: { codec: encoding.container, width, height, frameRate: fps }, fastStart: "in-memory" });
      let failure: Error | null = null;
      const encoder = new VideoEncoder({ output: (chunk, meta) => muxer.addVideoChunk(chunk, meta), error: (error) => { failure = error; } });
      encoder.configure(encoding.config);
      try {
        for (let index = 0; index < frames; index += 1) {
          signal.throwIfAborted();
          if (failure) throw failure;
          place(index);
          const frame = new VideoFrame(gl.domElement, { timestamp: Math.round((index * 1e6) / fps), duration: Math.round(1e6 / fps) });
          encoder.encode(frame, { keyFrame: index % (fps * 2) === 0 });
          frame.close();
          // L'encodeur travaille en arrière-plan : on l'attend plutôt que d'empiler les images.
          while (encoder.encodeQueueSize > 6) await pause(4);
          if (index % 4 === 0) { progress(index / frames); await pause(0); }
        }
        await encoder.flush();
        if (failure) throw failure;
        muxer.finalize();
      } finally { if (encoder.state !== "closed") encoder.close(); }
      progress(1);
      console.info("tour-video", JSON.stringify({ kind, width, height, frames, codec: encoding.config.codec, bytes: target.buffer.byteLength, calculationMs: Math.round(performance.now() - began) }));
      return { blob: new Blob([target.buffer], { type: "video/mp4" }), mimeType: "video/mp4", extension: "mp4", width, height, seconds: frames / fps, frames, realtime: false };
    }

    // SANS WebCodecs : la scène est filmée en temps réel.
    const mimeType = typeof MediaRecorder === "undefined" ? undefined : RECORDER_TYPES.find((type) => MediaRecorder.isTypeSupported(type));
    if (!mimeType || typeof gl.domElement.captureStream !== "function") throw new Error("Ce navigateur ne sait pas enregistrer de vidéo. Essayez avec Chrome, Edge ou Safari récents.");
    const stream = gl.domElement.captureStream(fps);
    const recorder = new MediaRecorder(stream, { mimeType, videoBitsPerSecond: bitrate });
    const chunks: Blob[] = [];
    recorder.ondataavailable = (event) => { if (event.data.size > 0) chunks.push(event.data); };
    const stopped = new Promise<void>((resolve, reject) => { recorder.onstop = () => resolve(); recorder.onerror = () => reject(new Error("L’enregistrement vidéo a échoué.")); });
    place(0);
    recorder.start(250);
    const began = performance.now();
    try {
      for (;;) {
        signal.throwIfAborted();
        const elapsed = (performance.now() - began) / 1000;
        if (elapsed >= seconds) break;
        place(Math.min(frames - 1, Math.floor(elapsed * fps)));
        progress(elapsed / seconds);
        await new Promise<void>((resolve) => requestAnimationFrame(() => resolve()));
      }
    } finally { if (recorder.state !== "inactive") recorder.stop(); stream.getTracks().forEach((track) => track.stop()); }
    await stopped;
    progress(1);
    const container = mimeType.startsWith("video/mp4") ? "mp4" : "webm";
    return { blob: new Blob(chunks, { type: mimeType.split(";")[0] }), mimeType: mimeType.split(";")[0], extension: container, width, height, seconds, frames, realtime: true };
  } finally {
    gl.setPixelRatio(previousRatio);
    gl.setSize(previousSize.x, previousSize.y, false);
    gl.setRenderTarget(previousTarget);
  }
}
