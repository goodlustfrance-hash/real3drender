import Image from "next/image";
import { BackLink } from "@/components/ui/BackLink";
import Link from "next/link";
import { notFound } from "next/navigation";
import { AppShell } from "@/components/layout/AppShell";
import { Icon } from "@/components/ui/Icon";
import { getSession } from "@/lib/auth/session";
import { projectStore } from "@/lib/projects/project-store";
import { findTool, TOOL_CATALOG } from "@/lib/workspace/tool-catalog";

// Page de détail d'un outil (passe « PATCH PRODUIT COURT », point 3).
//
// Le problème corrigé ici : sur /outils, une carte comme « Matériaux » ou « Piscine » menait vers
// /projets — la LISTE des projets. L'utilisateur cliquait sur un outil et arrivait sur un inventaire,
// sans savoir quoi faire ensuite. Désormais chaque carte ouvre cette page, qui montre le visuel de
// l'outil, dit ce qu'il fait, et propose UNE action qui mène réellement quelque part :
//   - outil vivant dans un projet  -> /projets/<projet le plus récent>?outil=<panneau>, qui ouvre
//     le Studio AVEC le bon panneau déjà déplié (voir Real3DScene, initialAction) ; s'il n'existe
//     encore aucun projet, on propose honnêtement d'en créer un ;
//   - outil ayant sa propre route (Photo Studio, Mes rendus, Mes vidéos, import) -> cette route.
// Aucun bouton ne renvoie vers /outils : ce serait une boucle.
export function generateStaticParams() {
  return TOOL_CATALOG.map((tool) => ({ slug: tool.id }));
}

export default async function ToolDetailPage({ params }: { params: Promise<{ slug: string }> }) {
  const { slug } = await params;
  const tool = findTool(slug);
  if (!tool) notFound();

  // La destination réelle du bouton principal. Pour un outil de scène, elle dépend de ce que
  // l'utilisateur possède : on ne promet pas d'ouvrir un projet qui n'existe pas.
  let target = tool.href;
  let secondary: { href: string; label: string } | null = null;
  if (tool.action) {
    const user = await getSession();
    const projects = user ? await projectStore.list(user.userId) : [];
    const latest = projects.find((project) => project.plan);
    if (latest) {
      target = `/projets/${latest.id}?outil=${tool.action}`;
      secondary = { href: "/projets", label: "Choisir un autre projet" };
    } else {
      target = "/projets/nouveau?type=plan";
      secondary = null;
    }
  }
  const needsProject = Boolean(tool.action) && target.startsWith("/projets/nouveau");
  const family = TOOL_CATALOG.filter((item) => item.family === tool.family && item.id !== tool.id).slice(0, 4);

  return <AppShell>
      <BackLink href="/outils" label="Retour aux outils" />
    <p className="eyebrow" style={{ marginBottom: 10 }}><Link href="/outils" className="text-link">Les outils</Link> / {tool.family}</p>

    <article className="tool-detail">
      <div className="tool-detail-visual">
        {/* Même règle que sur la carte : un outil dont le sujet EST un mouvement se montre en
           vidéo. Ici la vidéo est le visuel principal de la page, donc chargée normalement —
           `autoPlay muted loop playsInline` et jamais de son, jamais de contrôles. */}
        {tool.videoPreview
          ? <video src={tool.videoPreview.src} poster={tool.videoPreview.poster} autoPlay muted loop playsInline aria-hidden="true" tabIndex={-1} style={{ width: "100%", height: "100%", objectFit: "cover", display: "block" }} />
          : tool.preview
            ? <Image src={tool.preview} alt="" fill sizes="(max-width: 900px) 100vw, 560px" style={{ objectFit: "cover" }} priority />
            : <span className="tool-detail-icon" aria-hidden="true"><Icon name={tool.icon} size={46} /></span>}
      </div>
      <div className="tool-detail-body">
        <h1>{tool.label}</h1>
        <p className="tool-detail-lead">{tool.description}</p>
        <p className="tool-detail-text">{tool.detail}</p>
        <div className="tool-detail-actions">
          <Link href={target} className="button button-primary">{needsProject ? "Créer un projet" : tool.cta} ↗</Link>
          {secondary && <Link href={secondary.href} className="button button-secondary">{secondary.label}</Link>}
        </div>
        {needsProject && <p className="tool-detail-note">Cet outil s&apos;utilise à l&apos;intérieur d&apos;un projet. Vous n&apos;en avez pas encore : importez un plan, puis revenez ici.</p>}
      </div>
    </article>

    {family.length > 0 && <>
      <div className="subhead" style={{ marginTop: 44 }}><h2>Dans la même famille</h2></div>
      <div className="catalog-filters">
        {family.map((item) => <Link key={item.id} href={`/outils/${item.id}`} className="filter"><Icon name={item.icon} size={14} /> {item.label}</Link>)}
      </div>
    </>}
  </AppShell>;
}
