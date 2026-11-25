"use client";
import { useTranslations } from "@/components/i18n/LanguageProvider";
import Image from "next/image";

// Marque Real3DRender — logo v3 (tickets « REMPLACER LE LOGO PARTOUT » et « LOGO PREMIUM »).
//
// Le fichier servi dans TOUTE l'interface — public/brand/real3drender-logo-v3-transparent.png,
// 1254 × 1254 — est un EMBLÈME CARRÉ à fond RÉELLEMENT transparent : le monogramme « R »
// architectural en volume, le mot-symbole « Real 3D Render » et la baseline « Plateforme pour
// architecte et designer », détourés, sans halo noir (vérifié sur le fichier : coins à alpha 0,
// 35 % de l'image entièrement transparente, bords en dégradé propre).
//
// Deux propriétés dont tout le reste découle :
//   - il est CARRÉ (1:1), pas horizontal comme la version d'origine : chaque emplacement reçoit
//     donc une taille pensée pour un carré, jamais un lockup étiré dans une bande ;
//   - il est transparent : rien n'est posé derrière lui — ni plaque, ni arrondi, ni ombre de
//     boîte — et il se lit aussi bien sur le sombre de l'application que sur le blanc d'un PDF.
//
// La version à fond noir du fichier n'est plus servie NULLE PART (ticket « FINITION PRODUIT ») :
// elle était encore utilisée par l'écran d'intro plein cadre, où son noir plat dessinait un carré
// visible sur le dégradé graphite du fond. L'intro utilise donc, elle aussi, l'emblème détouré.
//
// Une seule constante de forme ici : le RATIO réel du fichier. Toutes les tailles en découlent —
// on ne fixe jamais qu'une largeur, la hauteur suit. Le logo ne peut structurellement pas être
// déformé, ni recadré sur son texte.
export const BRAND_LOGO_SRC = "/brand/real3drender-logo-v3-transparent.png";
export const BRAND_LOGO_WIDTH = 1254;
export const BRAND_LOGO_HEIGHT = 1254;
const RATIO = BRAND_LOGO_WIDTH / BRAND_LOGO_HEIGHT;

/** Emblème complet. `width` est la largeur RÉELLE affichée en pixels ; la hauteur en découle.
 *  `quality` élevée par défaut : le logo est le seul visuel où une compression se verrait. */
export function BrandLockup({ width = 160, className, priority }: { width?: number; className?: string; priority?: boolean }) {
  const ui = useTranslations();

  return (
    <Image
      src={BRAND_LOGO_SRC}
      alt={ui("Real3DRender — plateforme pour architecte et designer")}
      width={width}
      height={Math.round(width / RATIO)}
      priority={priority}
      quality={92}
      className={`brand-lockup${className ? ` ${className}` : ""}`}
      // Deux fois la taille d'affichage : net sur les écrans Retina/HiDPI.
      sizes={`(min-resolution: 2dppx) ${width * 2}px, ${width}px`}
    />
  );
}

/** Vignette carrée : pour les contextes trop étroits pour l'emblème entier (barre supérieure
 *  mobile, chrome du Studio). Elle cadre le MONOGRAMME — le « R » en volume — plutôt que de réduire
 *  l'emblème complet à un timbre où le mot-symbole serait illisible. La fenêtre garde le ratio de
 *  l'image : seule la zone visible change, jamais les proportions. */
const TILE_CROP = { left: 0.34, top: 0.06, size: 0.58 };

export function BrandTile({ size = 40, className }: { size?: number; className?: string }) {
  // La fenêtre couvre 58 % du fichier : l'image est donc affichée à `size / 0.58` de côté, puis
  // décalée pour amener le monogramme dans le cadre.
  const imageSize = size / TILE_CROP.size;
  return (
    <span className={`brand-tile${className ? ` ${className}` : ""}`} style={{ width: size, height: size }}>
      <Image
        src={BRAND_LOGO_SRC}
        alt=""
        width={Math.round(imageSize)}
        height={Math.round(imageSize / RATIO)}
        quality={92}
        style={{ width: imageSize, height: imageSize / RATIO, marginLeft: -imageSize * TILE_CROP.left, marginTop: -(imageSize / RATIO) * TILE_CROP.top }}
      />
    </span>
  );
}
