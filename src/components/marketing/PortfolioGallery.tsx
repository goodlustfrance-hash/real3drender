"use client";
import { useCallback, useEffect, useMemo, useState } from "react";
import Image from "next/image";
import { PORTFOLIO_CATEGORY_LABELS, type PortfolioCategory, type PublicPortfolioItem } from "@/lib/portfolio/portfolio-types";

interface LightboxMedia { url: string; type: "image" | "video"; poster?: string }

/** Médias d'une réalisation, dans l'ordre : la couverture d'abord, puis les vues ajoutées. La
 *  vidéo de couverture garde son poster — une lightbox qui ouvrirait un `<video>` sans image
 *  d'attente donnerait un rectangle noir le temps du chargement. */
function mediaOf(item: PublicPortfolioItem): LightboxMedia[] {
  const cover: LightboxMedia = {
    url: `/api/portfolio/${item.id}/media`,
    type: item.mediaType,
    ...(item.posterFile ? { poster: `/api/portfolio/${item.id}/poster` } : {}),
  };
  const extra = (item.gallery ?? []).map((media, index) => ({ url: `/api/portfolio/${item.id}/g${index}`, type: media.type }));
  return [cover, ...extra];
}
function coverOf(item: PublicPortfolioItem): string {
  return item.mediaType === "video" && item.posterFile ? `/api/portfolio/${item.id}/poster` : `/api/portfolio/${item.id}/media`;
}

/** Galerie portfolio RÉELLE : masonry, filtres catégorie, et une vue détaillée premium au clic
 *  (ticket « FINITION ADMIN & VITRINE », point 10) — jamais l'ouverture brute du fichier.
 *
 *  Ne montre que des PortfolioItem `published` (voir /api/portfolio) — jamais un média utilisateur
 *  privé publié automatiquement : chaque élément est ajouté explicitement depuis /admin/portfolio. */
/** `covers` (homepage seulement) : vignette d'illustration par identifiant. Elle ne remplace QUE
 *  l'image de la tuile — la vue détaillée ouvre toujours le média réellement publié. */
export function PortfolioGallery({ items, covers }: { items: PublicPortfolioItem[]; covers?: Record<string, string> }) {
  const [category, setCategory] = useState<PortfolioCategory | "tous">("tous");
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [index, setIndex] = useState(0);

  const categories = Array.from(new Set(items.map((item) => item.category)));
  const shown = category === "tous" ? items : items.filter((item) => item.category === category);
  const selected = useMemo(() => items.find((item) => item.id === selectedId) ?? null, [items, selectedId]);
  const media = useMemo(() => (selected ? mediaOf(selected) : []), [selected]);

  const close = useCallback(() => setSelectedId(null), []);
  const go = useCallback((delta: number) => setIndex((current) => (media.length ? (current + delta + media.length) % media.length : 0)), [media.length]);

  // Clavier ET défilement : une lightbox qui laisse la page défiler derrière elle n'est pas une
  // vue détaillée, c'est une superposition.
  useEffect(() => {
    if (!selected) return;
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
      if (event.key === "ArrowRight") go(1);
      if (event.key === "ArrowLeft") go(-1);
    };
    document.addEventListener("keydown", onKey);
    const previous = document.body.style.overflow;
    document.body.style.overflow = "hidden";
    return () => { document.removeEventListener("keydown", onKey); document.body.style.overflow = previous; };
  }, [selected, close, go]);

  function open(item: PublicPortfolioItem) { setSelectedId(item.id); setIndex(0); }

  if (items.length === 0) {
    return <div className="empty-state"><h3>Le portfolio se prépare</h3><p>Les premières réalisations et démonstrations seront publiées ici prochainement.</p></div>;
  }

  const current = media[index];

  return <>
    <div className="catalog-filters">
      <button className={`filter ${category === "tous" ? "active" : ""}`} onClick={() => setCategory("tous")}>Tous</button>
      {categories.map((item) => <button className={`filter ${category === item ? "active" : ""}`} key={item} onClick={() => setCategory(item)}>{PORTFOLIO_CATEGORY_LABELS[item]}</button>)}
    </div>

    <div className="portfolio-masonry">
      {shown.map((item) => {
        const count = 1 + (item.gallery?.length ?? 0);
        return <button type="button" className="portfolio-tile" key={item.id} data-portfolio-tile={item.id} onClick={() => open(item)}>
          <Image src={covers?.[item.id] ?? coverOf(item)} alt={item.title} fill className="portfolio-tile-image" sizes="(max-width: 900px) 100vw, 33vw" />
          <div className="portfolio-tile-overlay" aria-hidden="true" />
          <div className="portfolio-tile-tags">
            {item.isDemo && <span className="soon-tag">Démo</span>}
            {count > 1 && <span className="soon-tag">{count} vues</span>}
            {item.mediaType === "video" && <span className="soon-tag">Vidéo</span>}
          </div>
          <div className="portfolio-tile-caption"><span className="text-label" style={{ color: "var(--accent-bright)" }}>{PORTFOLIO_CATEGORY_LABELS[item.category]}</span><h3>{item.title}</h3></div>
        </button>;
      })}
    </div>

    {selected && current && (
      <div className="modal-backdrop portfolio-lightbox-backdrop" role="presentation" onClick={close}>
        <div className="portfolio-lightbox" role="dialog" aria-modal="true" aria-label={selected.title} data-lightbox onClick={(event) => event.stopPropagation()}>
          <button className="modal-close portfolio-lightbox-close" onClick={close} aria-label="Fermer">×</button>

          <div className="portfolio-lightbox-stage">
            {current.type === "video"
              ? <video key={current.url} src={current.url} poster={current.poster} controls autoPlay playsInline className="portfolio-lightbox-media" />
              : <Image key={current.url} src={current.url} alt={selected.title} fill sizes="(max-width: 900px) 100vw, 70vw" className="portfolio-lightbox-media" priority />}
            {media.length > 1 && <>
              <button type="button" className="portfolio-lightbox-nav is-prev" aria-label="Média précédent" onClick={() => go(-1)}>←</button>
              <button type="button" className="portfolio-lightbox-nav is-next" aria-label="Média suivant" onClick={() => go(1)}>→</button>
              <span className="portfolio-lightbox-count">{index + 1} / {media.length}</span>
            </>}
          </div>

          <div className="portfolio-lightbox-info">
            <p className="eyebrow">{PORTFOLIO_CATEGORY_LABELS[selected.category]}{selected.isDemo ? " · Démonstration" : ""}</p>
            <h2>{selected.title}</h2>
            {selected.description && <p className="portfolio-lightbox-desc">{selected.description}</p>}
            {media.length > 1 && <div className="portfolio-lightbox-thumbs">
              {media.map((entry, position) => (
                <button type="button" key={entry.url} className={position === index ? "is-active" : ""} aria-label={`Vue ${position + 1}`} aria-current={position === index} onClick={() => setIndex(position)}>
                  {/* Une vidéo sans poster n'a AUCUNE image d'aperçu réelle : on affiche la pastille
                      vidéo seule plutôt que de passer un .mp4 à l'optimiseur d'images, qui échouerait. */}
                  {entry.type === "image" || entry.poster ? <Image src={entry.poster ?? entry.url} alt="" fill sizes="90px" /> : <span className="portfolio-lightbox-thumb-empty" aria-hidden="true" />}
                  {entry.type === "video" && <span className="portfolio-lightbox-play" aria-hidden="true">▶</span>}
                </button>
              ))}
            </div>}
          </div>
        </div>
      </div>
    )}
  </>;
}
