"use client";
import { createContext, useContext } from "react";
import type { ObjectDesign, ObjectPart } from "@/lib/object-workshop/design";
export interface MoodboardState {
  design: ObjectDesign;
  selectedId: string;
  select: (id: string) => void;
  update: (id: string, patch: Partial<ObjectPart>) => void;
  disabled: boolean;
}
export const MoodboardContext = createContext<MoodboardState | null>(null);
export function useMoodboard() {
  const value = useContext(MoodboardContext);
  if (!value) throw Error("Planche de couleurs hors de son atelier.");
  return value;
}
