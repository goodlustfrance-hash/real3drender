import type { Room } from '../../types/index.ts';
import type { WorkshopRoomRef } from './types.ts';
import { insideRoom } from './furnishing-zones.ts';

export const ROOM_FUNCTIONS = [
  ['living_room', 'Salon'], ['kitchen', 'Cuisine'], ['dining_room', 'Salle à manger'],
  ['bedroom', 'Chambre'], ['bathroom', 'Salle de bain'], ['toilet', 'WC'],
  ['office', 'Bureau'], ['hallway', 'Entrée / couloir'], ['laundry', 'Buanderie'],
  ['garage', 'Garage'], ['storage', 'Rangement'], ['terrace', 'Terrasse'], ['other', 'Autre pièce'],
] as const;
export type RoomFunction = typeof ROOM_FUNCTIONS[number][0];
/** User semantics, separate from measured geometry. The anchor survives room renumbering. */
export interface RoomDefinition { reference: WorkshopRoomRef; name?: string; type?: RoomFunction; deleted?: boolean }
export const isRoomFunction = (value: unknown): value is RoomFunction => ROOM_FUNCTIONS.some(([id]) => id === value);
export function isRoomDefinition(value: unknown): value is RoomDefinition {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const d = value as RoomDefinition, r = d.reference;
  return !!r && typeof r === 'object' && typeof r.roomId === 'string' && r.roomId.length > 0
    && (r.levelId === undefined || typeof r.levelId === 'string')
    && !!r.anchor && [r.anchor.x, r.anchor.y].every(n => typeof n === 'number' && Number.isFinite(n))
    && (d.name === undefined || typeof d.name === 'string' && d.name.trim().length > 0 && d.name.length <= 100)
    && (d.type === undefined || isRoomFunction(d.type)) && (d.deleted === undefined || typeof d.deleted === 'boolean')
    && (d.name !== undefined || d.type !== undefined || d.deleted !== undefined);
}
export function definitionRoom(rooms: readonly Room[], reference: WorkshopRoomRef): Room | undefined {
  const sameLevel = rooms.filter(r => r.levelId === reference.levelId);
  const matches = sameLevel.filter(room => room.polygon?.length
    ? insideRoom(reference.anchor, room.polygon)
    : room.id === reference.roomId && Math.hypot(room.position.x - reference.anchor.x, room.position.y - reference.anchor.y) < .001);
  // Never let a reused ID on another level, or an ambiguous merged cell, carry a function over.
  return matches.find(r => r.id === reference.roomId) ?? (matches.length === 1 ? matches[0] : undefined);
}
export function applyRoomDefinitions(rooms: Room[], definitions: Record<string, RoomDefinition> | undefined): Room[] {
  if (!definitions || !Object.keys(definitions).length) return rooms;
  const matched = new Map<string, RoomDefinition[]>();
  for (const definition of Object.values(definitions)) {
    const room = definitionRoom(rooms, definition.reference);
    if (room) matched.set(room.id, [...(matched.get(room.id) ?? []), definition]);
  }
  return rooms.flatMap(room => {
    const matches = matched.get(room.id);
    if (!matches || matches.length !== 1) return [room];
    const d = matches[0];
    return d.deleted ? [] : [{ ...room, name: d.name ?? room.name, type: d.type ?? room.type, semanticSource: 'user' as const }];
  });
}
