"use client";
import { useCallback, useSyncExternalStore } from "react";
import { readStudioMode, serverStudioMode, subscribeStudioMode, writeStudioMode, type StudioMode } from "@/lib/workspace/studio-mode";

/** Le mode Simple/Pro, partagé par tous les écrans qui en dépendent (Studio 3D, Photo Studio).
 *  `useSyncExternalStore` plutôt qu'un effet : le stockage local est une source EXTERNE à React, et
 *  le lire dans un effet provoquerait un rendu en cascade au montage — tout en faisant diverger le
 *  HTML rendu par le serveur de celui hydraté si on le lisait à l'initialisation. Le changement se
 *  propage aussi d'un onglet à l'autre (événement `storage`). */
export function useStudioMode(): [StudioMode, (mode: StudioMode) => void] {
  const mode = useSyncExternalStore(subscribeStudioMode, readStudioMode, serverStudioMode);
  return [mode, useCallback((next: StudioMode) => writeStudioMode(next), [])];
}
