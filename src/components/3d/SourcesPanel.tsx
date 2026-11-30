"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import { useCallback, useEffect, useState } from "react";
import type { ArchitectureSourcesResponse } from "@/lib/architecture/architecture-sources-handler";
import { Icon } from "@/components/ui/Icon";
import { RebuildLauncher } from "@/components/projects/RebuildLauncher";
import { PALM_LABEL } from "@/lib/3d/site-vegetation";

// Panneau « Sources architecturales » (ticket « COUPES / FAÇADES + DAT PDF », point 4).
//
// Il répond à UNE question, celle que pose le ticket : quel document a servi à quelle géométrie ?
// Le reste n'y est pas modifiable — c'est une lecture de la traçabilité produite par la
// reconstruction (voir architecture-analysis.ts). Les données sont chargées à l'ouverture plutôt
// que transmises par la page : un Studio ouvert depuis des heures doit montrer le dossier tel qu'il
// est, pas tel qu'il était au chargement.
//
// UNE SEULE ACTION Y VIT (ticket « STUDIO : RELANCER LA RECONSTRUCTION DU DOSSIER », point 1) :
// relancer la reconstruction depuis ce dossier. Elle est ici parce que c'est ici qu'on regarde le
// dossier — et parce qu'avant ce ticket, un projet ayant déjà un plan n'offrait AUCUN moyen de
// reconstruire : le panneau qui portait ce bouton n'existe que tant que le projet est vide. Les
// six pages de menuiserie rattachées au dossier réel étaient prêtes, sans rien pour les consommer.

const STATUS_LABEL: Record<string, string> = { geometry: "Géométrie", vertical: "Hauteurs", control: "Contrôle", site: "Terrain · piscine · terrasses · paysage", failed: "Lecture impossible", unused: "Non exploité" };
const SURFACE_LABEL: Record<string, string> = { terrace: "Terrasse", pool_deck: "Plage de piscine", lawn: "Jardin", path: "Cheminement", steps: "Emmarchement", parking: "Stationnement", other: "Surface extérieure" };
const ROLE_ORDER: Record<string, number> = { floor_plan: 0, roof_plan: 1, section: 2, elevation: 3, site_plan: 4, reference_image: 5, other: 6 };

export function SourcesPanel({ projectId, onClose }: { projectId: string | null; onClose: () => void }) {
  const ui = useTranslations();

  const [data, setData] = useState<ArchitectureSourcesResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  // Une reconstruction réussie change la traçabilité affichée ici : ce jeton la fait relire, en
  // plus du rafraîchissement de la page qui, lui, met à jour la scène 3D.
  const [reloadToken, setReloadToken] = useState(0);
  const onRebuilt = useCallback(() => setReloadToken((token) => token + 1), []);

  useEffect(() => {
    if (!projectId) return;
    let cancelled = false;
    void (async () => {
      try {
        const response = await fetch(`/api/projects/${projectId}/architecture`, { cache: "no-store" });
        if (!response.ok) throw new Error("SOURCES_FAILED");
        const payload = (await response.json()) as ArchitectureSourcesResponse;
        if (!cancelled) setData(payload);
      } catch {
        if (!cancelled) setError("Les sources du projet n'ont pas pu être chargées.");
      }
    })();
    return () => { cancelled = true; };
  }, [projectId, reloadToken]);

  const contributionOf = (documentId: string) => data?.contributions.find((entry) => entry.documentId === documentId) ?? null;
  const documents = [...(data?.documents ?? [])].sort((a, b) => (ROLE_ORDER[a.type] ?? 9) - (ROLE_ORDER[b.type] ?? 9));

  return <aside className="inspector-panel" aria-label={ui("Sources architecturales")} data-panel="sources">
    <div className="panel-head">
      <h3>{ui("Sources")}</h3>
      <button type="button" className="panel-close" onClick={onClose} aria-label={ui("Fermer")}>✕</button>
    </div>

    {!projectId && <p className="panel-hint">{ui("Ce projet n'est pas encore enregistré : aucun dossier de documents ne lui est rattaché.")}</p>}
    {error && <p className="upload-error">{ui(error)}</p>}
    {projectId && !data && !error && <p className="panel-hint">{ui("Chargement du dossier…")}</p>}

    {projectId && <RebuildLauncher
      projectId={projectId}
      variant="panel"
      ctaLabel="Reconstruire depuis le dossier"
      busyLabel="Reconstruction en cours…"
      onRebuilt={onRebuilt}
    />}

    {/* AJOUTER OU RETIRER DES PLANS : le dossier s'édite sur son propre écran (dépôt, classement,
        niveaux), puis la reconstruction ramène ici. */}
    {projectId && <a className="panel-action" href={`/projets/${projectId}?dossier=1`} data-testid="edit-dossier">
      <Icon name="plan" size={15} /> {ui("Ajouter ou retirer des plans")}
    </a>}
    {/* CORRIGER EN 2D : murs, portes et fenêtres se retracent par-dessus le plan (éditeur de tracé). */}
    {projectId && <a className="panel-action" href={`/projets/${projectId}?tracer=1`} data-testid="trace-plan">
      <Icon name="plan" size={15} /> {ui("Corriger ou tracer les murs en 2D")}
    </a>}

    {data && data.inconsistencies.length > 0 && <div className="panel-group" data-section="inconsistencies">
      <p className="side-label">{ui("Incohérence détectée (")}{data.inconsistencies.length})</p>
      {data.inconsistencies.map((entry) => <div key={entry.id} className="source-issue" data-inconsistency={entry.id}>
        <strong>{ui(entry.label)}</strong>
        <p>{ui(entry.detail)}</p>
        <small>{ui(entry.resolution === "document" ? ui("Retenu : {0}", entry.documentName) : entry.resolution === "plan" ? "Retenu : valeur du plan" : "À confirmer — aucune valeur n'a été appliquée")}</small>
      </div>)}
    </div>}

    {/* CONTRÔLE AVANT EXTRUSION (ticket « MENUISERIES + FAÇADES + COUPES + HSP », point 7). Chaque
        constat nomme ses DEUX sources : le ticket interdit de trancher un conflit en silence, donc
        l'interface doit montrer ce qui s'oppose plutôt qu'un verdict. */}
    {data?.extrusion && data.extrusion.issues.length > 0 && <div className="panel-group" data-section="extrusion">
      <p className="side-label">{ui("Contrôle avant extrusion (")}{data.extrusion.issues.length})</p>
      {data.extrusion.issues.map((issue, index) => <div key={`${issue.code}-${index}`} className="source-issue" data-issue={issue.code} data-severity={issue.severity}>
        <p>{ui(issue.message)}</p>
        {issue.sources.length > 0 && <small>{ui(issue.sources.map((source) => `${source.label} : ${source.value}`).join(" · "))}</small>}
      </div>)}
    </div>}

    {data?.joinery && <div className="panel-group" data-section="joinery">
      <p className="side-label">{ui("Menuiseries (")}{data.joinery.applied}/{data.joinery.read} {ui(" appliquées)")}</p>
      {data.joinery.otherStructures > 0 && <p className="panel-hint" data-field="other-structures">{data.joinery.otherStructures} {ui(" fiche(s) d'un autre ouvrage du dossier : lues, jamais appliquées à ce bâtiment.")}</p>}
      {data.joinery.items.map((item) => <div key={`${item.structure ?? ""}-${item.level ?? ""}-${item.reference}`} className="source-joinery" data-reference={item.reference} data-applied={item.applied}>
        <div className="source-joinery-head">
          <strong>{ui(item.reference)}</strong>
          <span className="source-tag">{ui(item.kind)}</span>
          <span>{ui(item.size)}</span>
        </div>
        <small>{ui("Allège ")}{ui(item.sill)} {ui(" · linteau ")}{ui(item.lintel)}{ui(item.material ? ` · ${item.material}` : "")}{ui(item.operation ? ` · ${item.operation}` : "")}</small>
        <small>{ui(item.structure ? ui("Ouvrage « {0} » — non appliqué", item.structure) : item.applied ? ui("Appliquée — {0}", item.method) : "Non rapprochée d'une ouverture du plan")}</small>
      </div>)}
      {data.joinery.unmatched.length > 0 && <ul className="source-contrib" data-field="unmatched">
        {data.joinery.unmatched.map((entry, index) => <li key={`${entry.reference}-${index}`}>{ui(entry.reference)} — {ui(entry.reason)}</li>)}
      </ul>}
    </div>}

    {/* AMÉNAGEMENT EXTÉRIEUR (ticket « PLAN DE MASSE / AMÉNAGEMENT », point 9). La page de masse
        affichait « NON EXPLOITÉ » alors qu'elle porte tout l'extérieur du projet. Elle a désormais
        sa section, et cette section dit ce qui a été MESURÉ — y compris l'échelle réelle de la page,
        qui n'était pas celle de son cartouche. */}
    {data?.site && <div className="panel-group" data-section="site">
      <p className="side-label">{ui("Plan de masse — terrain, piscine, terrasses, paysage — p.")}{data.site.page}</p>
      {/* LE TERRAIN d'abord : c'est le support sur lequel tout le reste est posé, et c'est la seule
          ligne qui dit d'où vient la limite de propriété (ticket « TERRAIN / PARCELLE RÉELLE »). */}
      {data.site.parcel && <div className="source-measure" data-field="parcel">
        <span>{ui("Terrain")}</span>
        <strong>{Math.round(data.site.parcel.areaM2)} m²</strong>
        <small>
          {ui("Parcelle relevée sur l'enceinte dessinée")}{ui(data.site.parcel.boundaryThickness !== null ? ui(" (mur de clôture de {0} m, mesuré sur sa double ligne)", data.site.parcel.boundaryThickness.toFixed(2)) : "")}
          {ui(" · ")}{ui("terrain naturel à ")}{ui(data.site.parcel.elevationZ >= 0 ? "+" : "")}{ui(data.site.parcel.elevationZ.toFixed(2))} m
          {ui(data.site.parcel.platformElevationZ !== null ? ui(", villa posée {0} m au-dessus", (data.site.parcel.platformElevationZ - data.site.parcel.elevationZ).toFixed(2)) : "")}
        </small>
      </div>}
      {data.site.boundary && <div className="source-measure" data-field="boundary">
        <span>{ui("Mur de clôture")}</span>
        <strong>{ui(data.site.boundary.totalLength.toFixed(0))} m · {ui(data.site.boundary.thickness.toFixed(2))} m</strong>
        <small>
          {data.site.boundary.runs} {ui(" tronçons bâtis")}{ui(data.site.boundary.openings.length > 0 && ui(" · {0} ouverture{1} de {2}{3}", data.site.boundary.openings.length, data.site.boundary.openings.length > 1 ? "s" : "", data.site.boundary.openings.map((opening) => `${opening.width.toFixed(2)} m`).join(" et "), data.site.boundary.openings.every((opening) => opening.widthStatus === "measured") ? " confirmées par leurs cotes imprimées" : ""))}
          {ui(data.site.boundary.heightStatus === "documented"
            ? ui(" · hauteur {0} m ({1})", data.site.boundary.height?.toFixed(2), data.site.boundary.heightSource)
            : ui(" · hauteur à confirmer — aucune n'est écrite dans le dossier, les {0} m affichés sont un aperçu", data.site.boundary.previewHeight.toFixed(2)))}
          {ui(data.site.boundary.openings.some((opening) => opening.nature === null) && " · nature des accès à confirmer : le plan ne les nomme pas")}
        </small>
      </div>}
      {data.site.pools.map((pool, index) => <div key={`pool-${index}`} className="source-measure" data-field="pool">
        <span>{ui("Piscine")}</span>
        <strong>{ui(pool.length.toFixed(2))} × {ui(pool.width.toFixed(2))} m</strong>
        <small>{ui(pool.depth !== null
          ? ui("Profondeur {0} m — cotée sur le plan ({1})", pool.depth.toFixed(2), pool.depthMarks.map((mark) => `-${(mark * 100).toFixed(0)} cm`).join(", "))
          : "Profondeur non cotée sur le plan — la 3D en montre une, le dossier n'en donne aucune")}</small>
      </div>)}
      {data.site.surfaces.map((surface, index) => <div key={`surface-${index}`} className="source-measure" data-field="surface">
        <span>{ui(SURFACE_LABEL[surface.kind] ?? surface.kind)}</span>
        <strong>{ui(surface.width.toFixed(2))} × {ui(surface.depth.toFixed(2))} m</strong>
        <small>{ui(surface.label ?? "—")} · {ui(surface.elevationZ >= 0 ? "+" : "")}{ui(surface.elevationZ.toFixed(2))} {ui(" m par rapport au plancher")}</small>
      </div>)}
      {(data.site.trees > 0 || data.site.plantings > 0) && <p className="panel-hint" data-field="landscape">
        {data.site.trees} {ui(" arbre")}{ui(data.site.trees > 1 ? "s" : "")} {ui(" et ")}{data.site.plantings} {ui(" massif")}{ui(data.site.plantings > 1 ? "s" : "")} {ui(" relevés sur le calque végétation.")}{/* Le plan de masse dessine des CERCLES d'implantation, jamais un nom d'essence : la 3D
            annonce donc la silhouette qu'elle a choisie, et s'arrête là. */}
        {ui(data.site.trees > 0 ? ui(" Représentés en « {0} » : la page n'imprime aucune essence.", PALM_LABEL) : "")}
      </p>}
      {data.site.pergolas === 0 && <p className="panel-hint" data-field="no-pergola">{ui("Aucune pergola : le mot n'apparaît nulle part sur cette page, et une zone plantée n'en est pas une.")}</p>}
      <p className="panel-hint" data-field="site-scale">
        {ui("Échelle mesurée sur ")}{data.site.scale.matches} {ui(" cotes imprimées")}{ui(data.site.scale.nominalDeviation !== null && data.site.scale.nominalDeviation > 0.01
          ? ui(" — le cartouche annonçait {0} % de plus", (data.site.scale.nominalDeviation * 100).toFixed(1))
          : "")}{ui(". Recalé à ")}{ui((data.site.registration.matchRatio * 100).toFixed(0))} {ui(" % sur les murs du rez-de-chaussée (")}{ui(data.site.registration.drawn.width.toFixed(2))} × {ui(data.site.registration.drawn.height.toFixed(2))} {ui(" m dessinés contre ")}{ui(data.site.registration.built.width.toFixed(2))} × {ui(data.site.registration.built.height.toFixed(2))} {ui(" m reconstruits).")}</p>
      {data.site.refused.length > 0 && <ul className="source-contrib" data-field="site-refused">
        {data.site.refused.map((entry, index) => <li key={index}>{ui(entry.label)} — {ui(entry.reason)}</li>)}
      </ul>}
    </div>}

    {data && data.altitudes.length > 0 && <div className="panel-group" data-section="altitudes">
      <p className="side-label">{ui("Cotes d'altitude lues (")}{data.altitudes.length})</p>
      {data.altitudes.map((mark) => <div key={`${mark.altitude}-${mark.element}`} className="source-measure" data-altitude={mark.altitude.toFixed(2)}>
        <span>{ui(mark.altitude >= 0 ? "+" : "")}{ui(mark.altitude.toFixed(2))} m</span>
        <small>{ui(mark.element)}{ui(mark.label ? ` — « ${mark.label} »` : "")}</small>
      </div>)}
    </div>}

    {data && data.ceilings.length > 0 && <div className="panel-group" data-section="ceilings">
      <p className="side-label">{ui("Hauteurs sous plafond")}</p>
      <p className="panel-hint">{ui("Plafond LOCAL, sous la dalle : jamais la hauteur structurelle du niveau.")}</p>
      {data.ceilings.map((zone) => <div key={`${zone.levelId}-${zone.height}-${zone.kind}`} className="source-measure" data-ceiling={zone.height.toFixed(2)}>
        <span>{ui(zone.height.toFixed(2))} m</span>
        <small>{ui(zone.kind === "double-height" ? "Double hauteur" : "Faux plafond")} · {zone.count} {ui(" zone")}{ui(zone.count > 1 ? "s" : "")}</small>
      </div>)}
    </div>}

    {data && data.heights.length > 0 && <div className="panel-group" data-section="heights">
      <p className="side-label">{ui("Hauteurs retenues")}</p>
      {data.heights.map((height) => <div key={height.level} className="source-measure" data-height={height.level}>
        <span>{ui("Niveau ")}{ui(height.level)}</span>
        <strong>{ui(height.value.toFixed(2))} m</strong>
        <small>{ui(height.origin)}{ui(height.documentName ? ` · ${height.documentName}` : "")}</small>
      </div>)}
    </div>}

    {data && data.roof.length > 0 && <div className="panel-group" data-section="roof">
      <p className="side-label">{ui("Toiture et terrain")}</p>
      {data.roof.map((entry) => <div key={entry.label} className="source-measure">
        <span>{ui(entry.label)}</span>
        <strong>{ui(entry.value)}</strong>
        {entry.documentName && <small>{ui(entry.documentName)}</small>}
      </div>)}
    </div>}

    {data && <div className="panel-group" data-section="documents">
      <p className="side-label">{ui("Documents du dossier (")}{documents.length})</p>
      {documents.length === 0 && <p className="panel-hint">{ui("Ce projet a été créé à partir d'un plan unique : il n'a pas de dossier multi-documents.")}</p>}
      {documents.map((document) => {
        const contribution = contributionOf(document.id);
        const status = contribution?.status ?? (document.analysisStatus === "failed" ? "failed" : "unused");
        return <div key={document.id} className="source-document" data-document={document.id} data-status={status}>
          <div className="source-document-head">
            <strong>{document.filename}</strong>
            <span className="source-tag">{ui(STATUS_LABEL[status] ?? status)}</span>
          </div>
          <small>{ui(document.typeLabel)}{ui(contribution?.levelName ? ` · ${contribution.levelName}` : "")}</small>
          {contribution && contribution.contributed.length > 0 && <ul className="source-contrib">
            {contribution.contributed.map((line) => <li key={line}>{ui(line)}</li>)}
          </ul>}
        </div>;
      })}
    </div>}

    {data?.generatedAt && <p className="panel-hint">{ui("Analyse croisée du ")}{ui(new Date(data.generatedAt).toLocaleString(ui.formatLocale, { dateStyle: "medium", timeStyle: "short" }))}.</p>}
    {projectId && <a className="panel-action" href={`/livrables?projet=${projectId}`} data-action="open-deliverables"><Icon name="plan" size={15} /> {ui(" Préparer une présentation client")}</a>}
  </aside>;
}
