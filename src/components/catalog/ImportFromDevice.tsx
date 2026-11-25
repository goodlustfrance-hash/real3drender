"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";

import Image from "next/image";
import { useCallback, useRef, useState } from "react";
import { ImportedModelPreview } from "@/components/catalog/ImportedModelPreview";
import { ASSET_ACCEPT_ANY, ASSET_ACCEPT_IMAGES, ASSET_ACCEPT_MODELS, MAX_ASSET_DIMENSION_M, MIN_ASSET_DIMENSION_M } from "@/lib/projects/project-asset-limits";

// IMPORTER DEPUIS MON APPAREIL (ticket « IMPORT LOCAL », points 5A à 5I).
//
// La troisième source, à côté de la bibliothèque personnelle et de la collection commune :
// l'utilisateur n'est plus limité à ce qui est déjà catalogué. Il photographie un fauteuil en
// magasin, ou dépose le GLB que son fournisseur lui a envoyé, et s'en sert immédiatement.
//
// Ce qui rend le parcours court (point 5I) : un seul écran. Choisir le fichier, le voir, corriger
// sa taille si nécessaire, l'utiliser. Aucune fiche produit n'est imposée — « Utiliser une fois »
// existe justement pour ça (point 5C).
//
// Ce qui le rend honnête :
//   • le fichier est validé PAR LE SERVEUR, sur ses octets (voir project-asset-validation.ts). Un
//     GLB cassé ou un glTF à ressources externes est refusé AVANT d'atteindre une scène, avec un
//     message qui dit quoi faire ;
//   • il est stocké côté serveur et référencé par une URL stable, jamais par un blob: local qui
//     mourrait au rechargement (point 5G) ;
//   • une IMAGE seule ne devient jamais un objet 3D. Le composant le dit au lieu de fabriquer un
//     faux volume (point 5E).
export interface ImportedAsset {
  assetId: string;
  url: string;
  name: string;
  kind: "image" | "model";
  extension: string;
  pixels?: { width: number; height: number };
  /** Encombrement en MÈTRES : mesuré sur la géométrie pour un modèle, saisi sinon. */
  dimensions?: { width: number; depth: number; height: number };
}

/** Ce que l'écran appelant sait accepter. « Studio 3D » n'accepte un objet plaçable que s'il porte
 *  une géométrie — une photo y reste utile, mais pour Photo Studio. */
export type ImportTarget = "photo" | "scene";

const DIMENSION_FIELDS = [
  { key: "width" as const, label: "Largeur" },
  { key: "depth" as const, label: "Profondeur" },
  { key: "height" as const, label: "Hauteur" },
];

function formatMetres(value: number): string { return value >= 1 ? value.toFixed(2) : value.toFixed(3); }

export function ImportFromDevice({ projectId, target, onUse, onAddToLibrary, busy }: {
  projectId: string;
  target: ImportTarget;
  /** « Utiliser une fois » : l'objet part directement dans le parcours en cours. */
  onUse: (asset: ImportedAsset) => void;
  /** « Ajouter à ma bibliothèque » : absent = l'écran ne le propose pas. */
  onAddToLibrary?: (asset: ImportedAsset, file: File) => void;
  busy?: boolean;
}) {
  const ui = useTranslations();

  const [status, setStatus] = useState<"idle" | "uploading" | "ready" | "failed">("idle");
  const [error, setError] = useState<string | null>(null);
  const [asset, setAsset] = useState<ImportedAsset | null>(null);
  // Le fichier d'origine est conservé pour « Ajouter à ma bibliothèque » : la fiche produit a son
  // propre magasin (catalog-product-store.ts), qui refait sa propre validation. On ne recopie pas
  // l'octet depuis le projet, on renvoie le fichier que l'utilisateur a choisi.
  const [sourceFile, setSourceFile] = useState<File | null>(null);
  const [measured, setMeasured] = useState<{ width: number; depth: number; height: number } | null>(null);
  const [edited, setEdited] = useState<{ width: string; depth: string; height: string } | null>(null);
  const fileRef = useRef<HTMLInputElement | null>(null);
  const cameraRef = useRef<HTMLInputElement | null>(null);

  const accept = target === "scene" ? ASSET_ACCEPT_ANY : ASSET_ACCEPT_IMAGES;

  const upload = useCallback(async (file: File | undefined) => {
    if (!file) return;
    setStatus("uploading");
    setError(null);
    setAsset(null);
    setSourceFile(file);
    setMeasured(null);
    setEdited(null);
    try {
      const body = new FormData();
      body.set("file", file);
      const response = await fetch(`/api/projects/${projectId}/assets`, { method: "POST", body, signal: AbortSignal.timeout(120_000) });
      const payload = await response.json().catch(() => ({})) as { asset?: ImportedAsset; error?: string };
      // Le serveur a le dernier mot, et son message est celui qu'on montre : il sait POURQUOI il a
      // refusé (signature, ressources externes, taille), l'écran ne le devine pas.
      if (!response.ok || !payload.asset) throw new Error(payload.error ?? "L'import a échoué.");
      setAsset(payload.asset);
      setStatus("ready");
    } catch (uploadError) {
      setError(uploadError instanceof Error && uploadError.name === "TimeoutError" ? "L'envoi a dépassé 120 secondes. Vérifiez votre connexion, puis réessayez." : uploadError instanceof Error ? uploadError.message : "L'import a échoué.");
      setStatus("failed");
    }
  }, [projectId]);

  const onMeasured = useCallback((size: { width: number; depth: number; height: number }) => {
    setMeasured(size);
    // Un côté mesuré sous le millimètre est une géométrie PLATE (tapis, panneau, affiche) : la
    // recopier telle quelle afficherait « 0.000 » dans un champ qui bloque ensuite sans que rien
    // ne l'explique. Le champ reste vide — ce qui se voit — et le texte dit quoi faire.
    const show = (value: number) => (value >= MIN_ASSET_DIMENSION_M ? formatMetres(value) : "");
    setEdited((current) => current ?? { width: show(size.width), depth: show(size.depth), height: show(size.height) });
  }, []);

  const parsed = edited
    ? DIMENSION_FIELDS.reduce<Record<string, number>>((accumulator, field) => {
      const value = Number(edited[field.key].replace(",", "."));
      if (Number.isFinite(value) && value >= MIN_ASSET_DIMENSION_M && value <= MAX_ASSET_DIMENSION_M) accumulator[field.key] = value;
      return accumulator;
    }, {})
    : {};
  const dimensionsComplete = DIMENSION_FIELDS.every((field) => parsed[field.key] !== undefined);
  const dimensions = dimensionsComplete ? { width: parsed.width, depth: parsed.depth, height: parsed.height } : undefined;
  const withDimensions = asset ? { ...asset, ...(dimensions ? { dimensions } : {}) } : null;
  // Un modèle doit porter un encombrement plausible avant d'entrer dans une scène : sans lui, il y
  // arrive à une échelle arbitraire et personne ne comprend pourquoi le fauteuil fait trois mètres.
  const blocked = asset?.kind === "model" && !dimensionsComplete;
  const imageInScene = target === "scene" && asset?.kind === "image";

  return <div className="import-device" data-testid="import-device">
    <div className="import-device-actions">
      <button type="button" className="button button-secondary" data-testid="import-pick" disabled={status === "uploading" || busy} onClick={() => fileRef.current?.click()}>
        {ui(status === "uploading" ? "Envoi en cours…" : "Choisir un fichier")}
      </button>
      {/* « Prendre une photo » (point 5D) : `capture` demande l'appareil photo arrière quand
         l'appareil en a un. Sur un ordinateur, le navigateur l'ignore et ouvre le sélecteur —
         le bouton reste donc utile partout, et ne promet rien qu'il ne tienne. */}
      <button type="button" className="button button-secondary" data-testid="import-camera" disabled={status === "uploading" || busy} onClick={() => cameraRef.current?.click()}>
        {ui("Prendre une photo")}</button>
      <input ref={fileRef} type="file" accept={accept} hidden onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
      <input ref={cameraRef} type="file" accept={ASSET_ACCEPT_IMAGES} capture="environment" hidden onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
    </div>
    <p className="edit-hint">
      {ui(target === "scene"
        ? ui("Photo (JPG, PNG, WebP) ou modèle 3D ({0}). Un glTF qui dépend de fichiers .bin ou de textures séparés est refusé : exportez-le en GLB avec les textures intégrées.", ASSET_ACCEPT_MODELS.includes(".glb") ? "GLB, glTF autonome" : "GLB")
        : "Photo du produit : JPG, PNG ou WebP. Plusieurs vues (face, trois quarts, côté, dos) améliorent le résultat — importez-les l'une après l'autre.")}
    </p>

    {status === "failed" && error && <p className="edit-rejected" role="status" data-testid="import-error">{ui(error)}</p>}

    {asset && <div className="import-device-result">
      <p className="photo-block-title">{asset.name}</p>

      {asset.kind === "image" && <Image src={asset.url} alt={ui("Aperçu de {0}", asset.name)} width={280} height={210} unoptimized className="import-device-thumb" />}

      {asset.kind === "model" && <>
        <ImportedModelPreview url={asset.url} onMeasured={onMeasured} />
        <p className="edit-hint">{ui("Tournez le modèle pour le vérifier avant de l'utiliser.")}</p>
      </>}

      {/* 5E : une photo n'est pas un volume. On le dit, et on ne propose pas de la poser en 3D. */}
      {imageInScene && <p className="edit-rejected" role="status" data-testid="image-not-3d">
        {ui("Une photo peut être utilisée dans Photo Studio, mais un modèle GLB est nécessaire pour placer cet objet dans la scène 3D.")}</p>}

      {asset.kind === "model" && edited && <div className="import-device-dimensions">
        <p className="photo-block-title">{ui("Encombrement (mètres)")}</p>
        {measured && <p className="edit-hint" data-testid="measured-dimensions">{ui("Mesuré sur le fichier : ")}{ui(formatMetres(measured.width))} × {ui(formatMetres(measured.depth))} × {ui(formatMetres(measured.height))} {ui(" m. Corrigez si l'export n'était pas à l'échelle.")}</p>}
        <div className="import-device-dimension-fields">
          {DIMENSION_FIELDS.map((field) => (
            <label key={field.key}>{ui(field.label)}
              <input type="text" inputMode="decimal" data-dimension={field.key} value={edited[field.key]} onChange={(event) => setEdited({ ...edited, [field.key]: event.target.value })} />
            </label>
          ))}
        </div>
        {!dimensionsComplete && <p className="edit-hint" data-testid="dimensions-required">{ui(measured && [measured.width, measured.depth, measured.height].some((side) => side < MIN_ASSET_DIMENSION_M)
          ? ui("Ce modèle est plat sur au moins un axe : le fichier ne porte pas cette épaisseur. Indiquez-la, entre {0} et {1} m.", MIN_ASSET_DIMENSION_M, MAX_ASSET_DIMENSION_M)
          : ui("Indiquez les trois dimensions, entre {0} et {1} m.", MIN_ASSET_DIMENSION_M, MAX_ASSET_DIMENSION_M))}</p>}
      </div>}

      {asset.kind === "image" && target === "photo" && <p className="edit-hint" data-testid="image-fidelity-notice">
        {ui("Référence image uniquement : la fidélité géométrique exacte ne peut pas être garantie.")}</p>}

      <div className="import-device-choices">
        {/* Deux issues, et le ticket est explicite : « Utiliser une fois » ne doit obliger personne
           à créer une fiche permanente. */}
        {!imageInScene && <button type="button" className="button button-primary" data-testid="import-use-once" disabled={blocked || busy} onClick={() => withDimensions && onUse(withDimensions)}>{ui("Utiliser une fois")}</button>}
        {onAddToLibrary && !imageInScene && <button type="button" className="button button-secondary" data-testid="import-add-library" disabled={blocked || busy} onClick={() => { if (withDimensions && sourceFile) onAddToLibrary(withDimensions, sourceFile); }}>{ui("Ajouter à ma bibliothèque")}</button>}
      </div>
      {blocked && <p className="edit-hint">{ui("Renseignez l'encombrement pour continuer : sans lui, l'objet entrerait dans la scène à une échelle arbitraire.")}</p>}
    </div>}
  </div>;
}
