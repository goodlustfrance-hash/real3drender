"use client";
import { useEffect } from "react";
import { useThree } from "@react-three/fiber";
import { useProgress } from "@react-three/drei";
import { prepareProductMockup } from "@/lib/3d/product-mockup";
export function ProductMockup({
  enabled,
  entityId,
  revision,
  onError,
}: {
  enabled: boolean;
  entityId?: string;
  revision?: string;
  onError?: (message: string) => void;
}) {
  const { gl, scene, invalidate } = useThree(),
    loading = useProgress((s) => s.active);
  useEffect(() => {
    if (!enabled || loading) return;
    let restore: (() => void) | undefined;
    try {
      restore = prepareProductMockup(gl, scene, entityId);
      invalidate();
    } catch (e) {
      onError?.(
        e instanceof Error ? e.message : "Studio produit indisponible.",
      );
    }
    return () => {
      restore?.();
      invalidate();
    };
  }, [gl, scene, enabled, entityId, revision, loading, invalidate, onError]);
  return null;
}
