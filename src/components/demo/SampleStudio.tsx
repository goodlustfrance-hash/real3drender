"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useState } from "react";
import { useRouter } from "next/navigation";
import Link from "next/link";
import { Real3DScene } from "@/components/3d/Real3DScene";
import { demoFurnitureCatalog } from "@/lib/3d/furniture-catalog";
import type { SceneEdits } from "@/lib/3d/types";
import type { ProjectPlan } from "@/types";

// Un projet DÉMO ouvert dans le Studio RÉEL (ticket « MES PROJETS ≠ PROJETS DÉMO »).
//
// C'est le même moteur, la même scène et les mêmes outils que pour un vrai projet — mais aucun
// `projectId` n'est transmis : l'autosave des éditions est donc structurellement impossible (voir
// use-scene-edits-autosave.ts, qui n'est même pas monté ici). Rien de ce que le visiteur touche
// n'est enregistré, et le bandeau ci-dessous le DIT plutôt que de le laisser découvrir après coup.
//
// La seule façon de travailler dessus est de le dupliquer : cela crée un projet personnel ordinaire
// (POST /api/demo/[slug]/dupliquer), qui devient alors un projet comme les autres.
export function SampleStudio({ slug, title, plan, edits }: { slug: string; title: string; plan: ProjectPlan; edits: SceneEdits | null }) {
  const ui = useTranslations();

  const router = useRouter();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function duplicate() {
    setBusy(true);
    setError(null);
    try {
      const response = await fetch(`/api/demo/${slug}/dupliquer`, { method: "POST" });
      const body = (await response.json().catch(() => null)) as { projectId?: string; error?: string } | null;
      if (!response.ok || !body?.projectId) {
        setError(body?.error ?? "La copie a échoué. Réessayez dans un instant.");
        setBusy(false);
        return;
      }
      // Le projet personnel est ouvert immédiatement : la copie n'a d'intérêt que si l'on peut
      // travailler dessus tout de suite.
      router.push(`/projets/${body.projectId}`);
    } catch {
      setError("La copie a échoué. Réessayez dans un instant.");
      setBusy(false);
    }
  }

  return <>
    <Real3DScene plan={plan} catalog={demoFurnitureCatalog} initialEdits={edits ?? undefined} backHref="/dashboard" projectName={title} />
    <div className="sample-banner" data-testid="sample-banner">
      <span className="sample-banner-text">
        <small>{ui("Vos modifications ne sont pas enregistrées ici. Dupliquez ce projet pour travailler dessus.")}</small>
      </span>
      <span className="sample-banner-actions">
        <Link href="/dashboard" className="button button-ghost">{ui("Retour")}</Link>
        <button type="button" className="button button-primary" onClick={duplicate} disabled={busy} data-testid="sample-duplicate">
          {ui(busy ? "Copie en cours…" : "Dupliquer dans mes projets")}
        </button>
      </span>
      {error && <small className="sample-banner-error" role="alert">{ui(error)}</small>}
    </div>
  </>;
}
