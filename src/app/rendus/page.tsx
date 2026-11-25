import { getTranslations } from "@/lib/i18n/server";
import Image from "next/image";
import Link from "next/link";
import { redirect } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { PageHeader } from "@/components/ui/PageHeader";
import { EmptyState } from "@/components/ui/EmptyState";
import { getSession } from "@/lib/auth/session";
import { projectStore, toProjectSummary } from "@/lib/projects/project-store";
import { listUserRenders } from "@/lib/workspace/recent-media";

const QUALITY_LABEL: Record<string, string> = { preview: "Aperçu", high: "Haute qualité" };

function formatDate(iso: string, locale: string): string { return new Date(iso).toLocaleString(locale, { dateStyle: "medium", timeStyle: "short" }); }

// Galerie AGRÉGÉE des rendus réellement produits (étape "CONSOLIDATION PRODUIT", points 5/29/30) :
// jusqu'ici, un rendu n'était visible que dans l'historique du panneau Rendu, à l'intérieur du
// projet qui l'avait produit. Aucune donnée nouvelle n'est créée ici — cette page ne fait que lire
// ce que renderStore a déjà écrit (voir recent-media.ts).
export default async function RendersPage() {
  const ui = await getTranslations();

  const user = await getSession();
  if (!user) redirect("/connexion?from=/rendus");
  const projects = (await projectStore.list(user.userId)).map(toProjectSummary);
  const renders = await listUserRenders(user.userId, projects);

  return <AppShell>
    <PageHeader eyebrow={ui("Mes créations")} title={ui("Rendus")} description={ui("Vos images, disponibles en grand et téléchargeables sans comparaison obligatoire.")} action={<Link href="/projets" className="button button-primary">{ui("Ouvrir un projet ↗")}</Link>} />
    {renders.length === 0
      ? <EmptyState title={ui("Aucun rendu pour l'instant")} description={ui("Ouvrez un projet, choisissez une vue puis lancez un rendu photoréaliste : il apparaîtra ici, téléchargeable.")} />
      : <div className="media-grid">
        {renders.map((render) => (
          <article className="media-card" key={render.id}>
            <a href={render.url} target="_blank" rel="noreferrer" className="media-card-visual" aria-label={ui("Voir l’image de {0}", render.projectName)}>
              <Image src={render.url} alt={ui("Rendu de {0}", render.projectName)} fill sizes="(max-width: 900px) 100vw, 33vw" style={{ objectFit: "contain" }} unoptimized />
            </a>
            <div className="media-card-body">
              <strong>{render.projectName}</strong>
              <small>{ui(QUALITY_LABEL[render.quality] ?? render.quality)} · {ui(formatDate(render.createdAt, ui.formatLocale))}</small>
              <small>{ui(render.unverified ? "Illustration IA · fidélité à vérifier" : "Comparaison utilisateur enregistrée")}</small>
              <div className="media-card-actions">
                <a className="button button-secondary button-quiet" href={render.downloadUrl} download={`${render.unverified ? "illustration" : "rendu"}-real3drender-${render.id}.png`}>{ui("⬇ Télécharger")}</a>
                <Link className="button button-secondary button-quiet" href={`/projets/${render.projectId}`}>{ui("Ouvrir le projet ↗")}</Link>
              </div>
            </div>
          </article>
        ))}
      </div>}
  </AppShell>;
}
