import { notFound } from "next/navigation";
import Link from "next/link";
import { AppShell } from "@/components/layout/AppShell";
import { Real3DScene } from "@/components/3d/Real3DScene";
import { demoProjectPlan } from "@/lib/3d/fixture";
import { diagnosticGltfCatalog, diagnosticGltfFurniture } from "@/lib/3d/furniture-diagnostic";

/** Surface de diagnostic technique du pipeline GLTF, exclue de la production.
 *  Elle monte le même Real3DScene que le produit, mais avec un catalogue pointant vers un
 *  fichier local volontairement corrompu : c'est le seul moyen d'observer réellement le
 *  chemin Suspense + ModelErrorBoundary tant qu'aucun GLB valide n'est versionné. */
export default function GltfDiagnosticPage() {
  if (process.env.NODE_ENV === "production") notFound();
  return <AppShell>
    <div className="detail-hero"><div><p className="eyebrow">Diagnostic technique</p><h1>Pipeline GLTF</h1><p>Catalogue de diagnostic · asset volontairement invalide · hors production</p></div></div>
    <section className="scene-demo">
      <div className="subhead"><div><p className="eyebrow">Chemin d&apos;erreur</p><h2>Chargement GLTF</h2></div><span className="scene-note">Le modèle doit échouer et retomber sur le placeholder</span></div>
      <Real3DScene plan={demoProjectPlan} furniture={diagnosticGltfFurniture} catalog={diagnosticGltfCatalog} />
    </section>
    <Link href="/projets" className="text-link" style={{ display: "inline-block", marginTop: 30 }}>← Retour aux projets</Link>
  </AppShell>;
}
