import type { VideoFormat } from './types';

export interface VideoModel {
  id: string;
  name: string;
  durations: number[];
  formats: VideoFormat[];
  firstFrame: boolean;
  lastFrame: boolean;
  requiresLastFrame?: boolean;
  unavailableReason?: string;
}
export interface VideoAiSelection { source: 'credits' | 'personal'; provider: 'openrouter' | 'fal'; model: string }
export const VIDEO_FORMATS: VideoFormat[] = ['16:9', '9:16', '1:1'];
export const validVideoDuration = (value: unknown): value is number => typeof value === 'number' && Number.isInteger(value) && value >= 2 && value <= 30;
/** Some published fal contracts use seconds with a suffix (e.g. Veo's "8s"). */
export function declaredVideoSeconds(value: unknown): number {
  if(typeof value==='number')return value;
  return typeof value==='string'&&/^\d+s?$/.test(value)?Number(value.replace(/s$/,'')):NaN;
}
export function usableVideoModels(models: VideoModel[], hasEnd?: boolean): VideoModel[] {
  return models.filter(model => model.firstFrame && !model.unavailableReason && model.durations.length > 0 && model.formats.length > 0
    && (hasEnd === undefined || (hasEnd ? model.lastFrame : !model.requiresLastFrame)));
}
export function videoModelProblem(model: VideoModel | undefined, duration: number, format: VideoFormat, hasEnd: boolean): string | null {
  if (!model) return 'Choisissez un modèle du catalogue disponible.';
  if (model.unavailableReason) return model.unavailableReason;
  if (!model.firstFrame) return 'Ce modèle ne sait pas animer une image de départ.';
  if (hasEnd && !model.lastFrame) return 'Ce modèle ne prend pas en charge une image de fin. Choisissez un modèle Départ + fin.';
  if (!hasEnd && model.requiresLastFrame) return 'Ce modèle exige aussi une image de fin.';
  if (!model.durations.includes(duration)) return 'Choisissez une durée acceptée par cette IA.';
  if (!model.formats.includes(format)) return 'Choisissez un format accepté par cette IA.';
  return null;
}
export function selectVideoModels(payload: unknown): VideoModel[] {
  const entries = (payload as {data?: unknown})?.data;
  if (!Array.isArray(entries)) return [];
  return entries.filter(m => m && typeof m.id === 'string').map(m => ({
    id: m.id, name: typeof m.name === 'string' ? m.name : m.id,
    durations: Array.isArray(m.supported_durations) ? [...new Set<number>(m.supported_durations.filter(validVideoDuration))].sort((a,b)=>a-b) : [],
    formats: VIDEO_FORMATS.filter(f => Array.isArray(m.supported_aspect_ratios) && m.supported_aspect_ratios.includes(f)),
    firstFrame: Array.isArray(m.supported_frame_images) && m.supported_frame_images.includes('first_frame'),
    lastFrame: Array.isArray(m.supported_frame_images) && m.supported_frame_images.includes('last_frame'),
  }));
}
