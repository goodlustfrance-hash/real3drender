// GÉNÉRÉ — ne pas éditer à la main. Source : scripts/generate-media-registry.mjs, relancé
// quand un média éditorial est ajouté au dépôt (npm run media:registry).
//
// Ce fichier est l'INVENTAIRE des médias ÉDITORIAUX de la plateforme (public/media/**) : ceux qui
// illustrent la vitrine, les cartes, les outils, les inspirations et les décors. Il ne contient
// volontairement AUCUN asset technique du moteur (public/assets/textures, public/models,
// public/brand) : ceux-là restent protégés, hors de portée de la médiathèque — voir le ticket
// « FINITION ADMIN & VITRINE », point 7 (« Ne transforme pas arbitrairement tous les assets
// techniques du code en CMS »).
//
// `usages` est LU dans le code (grep du chemin littéral au moment de la génération), jamais
// deviné : un média sans usage listé n'est réellement référencé nulle part, et la médiathèque le
// dit. `provenance` reprend telle quelle la ligne de MEDIA-SOURCES.md qui décrit le fichier —
// jamais une licence supposée.

export interface MediaProvenance { note: string; url: string | null; license: string | null; section: string }

export interface RegistryMedia {
  /** Chemin public SANS slash initial : « media/home/hero-poster.webp ». Sert d'identifiant stable. */
  key: string;
  path: string;
  group: string;
  groupLabel: string;
  kind: "image" | "video";
  /** Emplacements RÉELS où le média est référencé dans le code. Vide = référencé nulle part. */
  usages: string[];
  provenance?: MediaProvenance;
}

export const MEDIA_REGISTRY: RegistryMedia[] = [
  {
    "key": "media/home/demo-plan-2d.webp",
    "path": "/media/home/demo-plan-2d.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "House Floor Plan (https://www.pexels.com/photo/house-floor-plan-271667/) · Pixabay (@pixabay (https://www.pexels.com/@pixabay/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/house-floor-plan-271667/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/demo-scene-3d.webp",
    "path": "/media/home/demo-scene-3d.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "A 3D Rendering of a Modern House (https://www.pexels.com/photo/a-3d-rendering-of-a-modern-house-12713156/) · Bilal Mansuri (@perqued (https://www.pexels.com/@perqued/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/a-3d-rendering-of-a-modern-house-12713156/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/hero-interior.mp4",
    "path": "/media/home/hero-interior.mp4",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "video",
    "usages": [
      "Homepage",
      "Homepage — hero"
    ],
    "provenance": {
      "note": "Modern Luxury Interiors with Spacious Design (https://www.pexels.com/video/modern-luxury-interiors-with-spacious-design-31617692/) · Ethan Raven (@ravenpiks (https://www.pexels.com/@ravenpiks/)) · Licence Pexels",
      "url": "https://www.pexels.com/video/modern-luxury-interiors-with-spacious-design-31617692/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/hero-poster.webp",
    "path": "/media/home/hero-poster.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Homepage",
      "Homepage — hero"
    ],
    "provenance": {
      "note": "idem · idem · Licence Pexels",
      "url": null,
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/kitchen-interior.mp4",
    "path": "/media/home/kitchen-interior.mp4",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "video",
    "usages": [
      "Homepage",
      "Projets de démonstration"
    ],
    "provenance": {
      "note": "Modern Kitchen Interior Design (https://www.pexels.com/video/modern-kitchen-interior-design-15887128/) · Curtis Adams (@curtis-adams-1694007 (https://www.pexels.com/@curtis-adams-1694007/)) · Licence Pexels",
      "url": "https://www.pexels.com/video/modern-kitchen-interior-design-15887128/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/professional-interior.webp",
    "path": "/media/home/professional-interior.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Homepage",
      "Parcours Architecte",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Modern Glass Facade of Urban Architecture at Night (https://www.pexels.com/photo/modern-glass-facade-of-urban-architecture-at-night-30092263/) · Arpan Bhatia (@arpan-bhatia-3130906 (https://www.pexels.com/@arpan-bhatia-3130906/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/modern-glass-facade-of-urban-architecture-at-night-30092263/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/real-photo-studio-result.webp",
    "path": "/media/home/real-photo-studio-result.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Homepage",
      "Parcours Designer",
      "Parcours Vendeur",
      "Projets de démonstration"
    ],
    "provenance": {
      "note": "Image générée par Photo Studio · Photo de pièce (showcase-living.webp, déjà licenciée ci-dessus) + deux produits du catalogue commun (asset-sofa-leather-02, asset-modern-coffee-table-02, modèles CC0 Poly Haven) + une zone de destination — un appel réel au fournisseur configuré.",
      "url": null,
      "license": "CC0 1.0",
      "section": "Sorties RÉELLES du produit (étape « CONSOLIDATION PRODUIT », points 34/38/48)"
    }
  },
  {
    "key": "media/home/real-studio-exterieur.webp",
    "path": "/media/home/real-studio-exterieur.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "Capture d'écran du Studio · Scène issue d'un plan DXF importé, panneau d'aménagement extérieur ouvert.",
      "url": null,
      "license": null,
      "section": "Sorties RÉELLES du produit (étape « CONSOLIDATION PRODUIT », points 34/38/48)"
    }
  },
  {
    "key": "media/home/seller-interior.webp",
    "path": "/media/home/seller-interior.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Homepage",
      "Parcours Vendeur",
      "Projets de démonstration"
    ],
    "provenance": {
      "note": "Stylish Interior Design of Modern Living Room in Furniture Showroom (https://www.pexels.com/photo/stylish-interior-design-of-modern-living-room-in-furniture-showroom-6969830/) · Max Vakhtbovych (@artbovich (https://www.pexels.com/@artbovich/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/stylish-interior-design-of-modern-living-room-in-furniture-showroom-6969830/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/showcase-living.webp",
    "path": "/media/home/showcase-living.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Homepage",
      "Projets de démonstration",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Living Room with Television (https://www.pexels.com/photo/living-room-with-television-13722886/) · Bilal Mansuri (@perqued (https://www.pexels.com/@perqued/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/living-room-with-television-13722886/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/showcase-materials.webp",
    "path": "/media/home/showcase-materials.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "Marble Stone in Close Up (https://www.pexels.com/photo/marble-stone-in-close-up-4709482/) · Karola G (@karola-g (https://www.pexels.com/@karola-g/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/marble-stone-in-close-up-4709482/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/home/showcase-render.webp",
    "path": "/media/home/showcase-render.webp",
    "group": "home",
    "groupLabel": "Homepage & vitrine",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Homepage",
      "Parcours Architecte"
    ],
    "provenance": {
      "note": "Modern House Interior (https://www.pexels.com/video/modern-house-interior-5744424/) · Abdullah \\ · 4K (@abdullah-4k-3868354 (https://www.pexels.com/@abdullah-4k-3868354/)) · Licence Pexels",
      "url": "https://www.pexels.com/video/modern-house-interior-5744424/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/inspirations/contemporain.webp",
    "path": "/media/inspirations/contemporain.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations"
    ],
    "provenance": {
      "note": "Contemporain · pexels.com/photo/19899070",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/inspirations/japandi.webp",
    "path": "/media/inspirations/japandi.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations",
      "Parcours Designer"
    ],
    "provenance": {
      "note": "Japandi · pexels.com/photo/8251251",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/inspirations/luxe.webp",
    "path": "/media/inspirations/luxe.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations"
    ],
    "provenance": {
      "note": "Luxe · pexels.com/photo/20326400",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/inspirations/mediterraneen.webp",
    "path": "/media/inspirations/mediterraneen.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations"
    ],
    "provenance": {
      "note": "Méditerranéen · pexels.com/photo/19075379",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/inspirations/minimaliste.webp",
    "path": "/media/inspirations/minimaliste.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations"
    ],
    "provenance": {
      "note": "Minimaliste · pexels.com/photo/8580720",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/inspirations/scandinave.webp",
    "path": "/media/inspirations/scandinave.webp",
    "group": "inspirations",
    "groupLabel": "Inspirations",
    "kind": "image",
    "usages": [
      "Inspirations"
    ],
    "provenance": {
      "note": "Scandinave · pexels.com/photo/19866404",
      "url": null,
      "license": null,
      "section": "`public/media/inspirations/` — directions de style"
    }
  },
  {
    "key": "media/materials/beton.webp",
    "path": "/media/materials/beton.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/bois.webp",
    "path": "/media/materials/bois.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/carrelage.webp",
    "path": "/media/materials/carrelage.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/marbre.webp",
    "path": "/media/materials/marbre.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/metal.webp",
    "path": "/media/materials/metal.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/onyx.webp",
    "path": "/media/materials/onyx.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/parquet.webp",
    "path": "/media/materials/parquet.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/terrazzo.webp",
    "path": "/media/materials/terrazzo.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/tissu.webp",
    "path": "/media/materials/tissu.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/travertin.webp",
    "path": "/media/materials/travertin.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/materials/zellige.webp",
    "path": "/media/materials/zellige.webp",
    "group": "materials",
    "groupLabel": "Matériaux",
    "kind": "image",
    "usages": [
      "Parcours Designer"
    ]
  },
  {
    "key": "media/paysages/countryside.webp",
    "path": "/media/paysages/countryside.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/garden-contemporary.webp",
    "path": "/media/paysages/garden-contemporary.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/garden-lush.webp",
    "path": "/media/paysages/garden-lush.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/garden-mediterranean.webp",
    "path": "/media/paysages/garden-mediterranean.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/minimal-architectural.webp",
    "path": "/media/paysages/minimal-architectural.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/natural-terrain.webp",
    "path": "/media/paysages/natural-terrain.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/pool-resort.webp",
    "path": "/media/paysages/pool-resort.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/residential.webp",
    "path": "/media/paysages/residential.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/studio-neutral.webp",
    "path": "/media/paysages/studio-neutral.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/terrace-premium.webp",
    "path": "/media/paysages/terrace-premium.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/tropical-palms.webp",
    "path": "/media/paysages/tropical-palms.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/urban-contemporary.webp",
    "path": "/media/paysages/urban-contemporary.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/paysages/villa-premium.webp",
    "path": "/media/paysages/villa-premium.webp",
    "group": "paysages",
    "groupLabel": "Décors de rendu",
    "kind": "image",
    "usages": [
      "Décors de mise en scène (rendu)"
    ]
  },
  {
    "key": "media/tools/amenagement.webp",
    "path": "/media/tools/amenagement.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/facade.webp",
    "path": "/media/tools/facade.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Homepage",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/imagine-styles.webp",
    "path": "/media/tools/imagine-styles.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Parcours Particulier",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Carte « Imagine » · photo 28254550 (https://www.pexels.com/photo/studio-maarif-50m2-28254550/)",
      "url": "https://www.pexels.com/photo/studio-maarif-50m2-28254550/",
      "license": null,
      "section": "Médias ajoutés — Pexels (priorité 3)"
    }
  },
  {
    "key": "media/tools/interieur-loft.webp",
    "path": "/media/tools/interieur-loft.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Inspirations",
      "Parcours Architecte",
      "Projets exemple",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Famille d'outils « Intérieur » · photo 1918291 (https://www.pexels.com/photo/green-leather-sofa-1918291/)",
      "url": "https://www.pexels.com/photo/green-leather-sofa-1918291/",
      "license": null,
      "section": "Médias ajoutés — Pexels (priorité 3)"
    }
  },
  {
    "key": "media/tools/interieur.webp",
    "path": "/media/tools/interieur.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Parcours Promoteur",
      "Projets de démonstration"
    ],
    "provenance": {
      "note": "Rendu intérieur · pexels.com/photo/38874193",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/jardin.webp",
    "path": "/media/tools/jardin.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Jardin · pexels.com/photo/11871257",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/lumiere-golden.webp",
    "path": "/media/tools/lumiere-golden.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage"
    ]
  },
  {
    "key": "media/tools/lumiere-jour.webp",
    "path": "/media/tools/lumiere-jour.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/lumiere-nuit.webp",
    "path": "/media/tools/lumiere-nuit.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/lumiere.webp",
    "path": "/media/tools/lumiere.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Lumière & ambiance · pexels.com/photo/1381782",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/materiaux-premium.webp",
    "path": "/media/tools/materiaux-premium.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Homepage",
      "Parcours Designer",
      "Parcours Promoteur"
    ],
    "provenance": {
      "note": "Matériaux · pexels.com/photo/4249583",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/materiaux.webp",
    "path": "/media/tools/materiaux.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/mobilier.webp",
    "path": "/media/tools/mobilier.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Parcours Vendeur",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/paysagisme-premium.webp",
    "path": "/media/tools/paysagisme-premium.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Inspirations"
    ],
    "provenance": {
      "note": "Gazon & revêtements · pexels.com/photo/32416206",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/paysagisme.webp",
    "path": "/media/tools/paysagisme.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Homepage — démonstration Plan → Rendu",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/photo-decoration.webp",
    "path": "/media/tools/photo-decoration.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/tools/photo-meuble-hero.webp",
    "path": "/media/tools/photo-meuble-hero.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Parcours Vendeur"
    ]
  },
  {
    "key": "media/tools/photo-murs.webp",
    "path": "/media/tools/photo-murs.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/tools/photo-objet-a-retirer.webp",
    "path": "/media/tools/photo-objet-a-retirer.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/tools/photo-piece-vide.webp",
    "path": "/media/tools/photo-piece-vide.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/tools/photo-sol.webp",
    "path": "/media/tools/photo-sol.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/tools/piscine-terrasse.webp",
    "path": "/media/tools/piscine-terrasse.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/piscine.webp",
    "path": "/media/tools/piscine.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils",
      "Parcours Particulier",
      "Projets exemple",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Piscine · pexels.com/photo/1498792",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/plan-2d.webp",
    "path": "/media/tools/plan-2d.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Homepage — démonstration Plan → Rendu",
      "Nouveau projet",
      "Parcours Architecte",
      "Parcours Particulier",
      "Parcours Promoteur",
      "Projets de démonstration",
      "Projets exemple",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "House Floor Plan (https://www.pexels.com/photo/house-floor-plan-271667/) · Pixabay (@pixabay (https://www.pexels.com/@pixabay/)) · Licence Pexels",
      "url": "https://www.pexels.com/photo/house-floor-plan-271667/",
      "license": "Licence Pexels",
      "section": "Sources des médias — public/media/home/"
    }
  },
  {
    "key": "media/tools/plan-vers-3d.webp",
    "path": "/media/tools/plan-vers-3d.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Homepage — démonstration Plan → Rendu",
      "Parcours Promoteur",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/produit-piece-premium.webp",
    "path": "/media/tools/produit-piece-premium.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Nouveau projet",
      "Parcours Designer",
      "Parcours Vendeur",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "« Produit → Pièce » et « Visualiser mes produits » · photo 8082242 (https://www.pexels.com/photo/interior-design-of-room-8082242/)",
      "url": "https://www.pexels.com/photo/interior-design-of-room-8082242/",
      "license": null,
      "section": "Médias ajoutés — Pexels (priorité 3)"
    }
  },
  {
    "key": "media/tools/produit-piece.webp",
    "path": "/media/tools/produit-piece.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "Produit → Pièce · pexels.com/photo/7031841",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/rendu-apres.webp",
    "path": "/media/tools/rendu-apres.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Feuille de style",
      "Homepage — démonstration Plan → Rendu",
      "Parcours Architecte",
      "Parcours Designer",
      "Projets de démonstration",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "L'image photoréaliste réellement produite par le fournisseur à partir de cette capture",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — 20 visuels d'outils"
    }
  },
  {
    "key": "media/tools/rendu-avant.webp",
    "path": "/media/tools/rendu-avant.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [],
    "provenance": {
      "note": "La capture WebGL réellement envoyée au moteur de rendu lors du test du point 30",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — 20 visuels d'outils"
    }
  },
  {
    "key": "media/tools/rendu-exterieur-premium.webp",
    "path": "/media/tools/rendu-exterieur-premium.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Catalogue des outils",
      "Parcours Architecte",
      "Parcours Promoteur",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "Rendu extérieur · pexels.com/photo/17174766",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/rendu-exterieur.webp",
    "path": "/media/tools/rendu-exterieur.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/rendu-interieur.webp",
    "path": "/media/tools/rendu-interieur.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils",
      "Homepage"
    ],
    "provenance": {
      "note": "Rendu intérieur · pexels.com/photo/38874193",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/saison-automne.webp",
    "path": "/media/tools/saison-automne.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/saison-ete.webp",
    "path": "/media/tools/saison-ete.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/saison-hiver.webp",
    "path": "/media/tools/saison-hiver.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/saison-printemps.webp",
    "path": "/media/tools/saison-printemps.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": []
  },
  {
    "key": "media/tools/saisons.webp",
    "path": "/media/tools/saisons.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Saisons · pexels.com/photo/8092383",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/salon-contemporain.webp",
    "path": "/media/tools/salon-contemporain.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Cartes de démarrage",
      "Nouveau projet",
      "Parcours Particulier",
      "Tableau de bord"
    ],
    "provenance": {
      "note": "« Transformer une pièce » (/projets/nouveau) et « Transformer une photo » (workspace) · photo 1571460 (https://www.pexels.com/photo/gray-fabric-loveseat-near-brown-wooden-table-1571460/) — Viaceslav Kat (@fotoaibe (https://www.pexels.com/@fotoaibe/))",
      "url": "https://www.pexels.com/photo/gray-fabric-loveseat-near-brown-wooden-table-1571460/",
      "license": null,
      "section": "Médias ajoutés — Pexels (priorité 3)"
    }
  },
  {
    "key": "media/tools/structure.webp",
    "path": "/media/tools/structure.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils",
      "Homepage",
      "Projets de démonstration"
    ]
  },
  {
    "key": "media/tools/terrasse.webp",
    "path": "/media/tools/terrasse.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Terrasse · pexels.com/photo/11888487",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/tools/vegetation.webp",
    "path": "/media/tools/vegetation.webp",
    "group": "tools",
    "groupLabel": "Outils",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Végétation · pexels.com/photo/29821815",
      "url": null,
      "license": null,
      "section": "`public/media/tools/` — aperçus d'outils"
    }
  },
  {
    "key": "media/videos/image-vers-video-poster.webp",
    "path": "/media/videos/image-vers-video-poster.webp",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/videos/image-vers-video.mp4",
    "path": "/media/videos/image-vers-video.mp4",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "video",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Image → vidéo · Poussée très douce sur un intérieur : une image fixe qui s'anime, exactement le résultat attendu · 0,96 Mo / 14,7 s · vidéo 15857229 (https://www.pexels.com/video/15857229/)",
      "url": "https://www.pexels.com/video/15857229/",
      "license": null,
      "section": "Vidéos livrées"
    }
  },
  {
    "key": "media/videos/orbit-exterieur-poster.webp",
    "path": "/media/videos/orbit-exterieur-poster.webp",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/videos/orbit-exterieur.mp4",
    "path": "/media/videos/orbit-exterieur.mp4",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "video",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Orbit extérieur · La caméra décrit un arc autour d'une villa, l'angle de la façade change continûment · 1,55 Mo / 13,2 s · vidéo 38675652 (https://www.pexels.com/video/modern-luxury-villa-with-spacious-front-yard-38675652/)",
      "url": "https://www.pexels.com/video/modern-luxury-villa-with-spacious-front-yard-38675652/",
      "license": null,
      "section": "Vidéos livrées"
    }
  },
  {
    "key": "media/videos/travelling-poster.webp",
    "path": "/media/videos/travelling-poster.webp",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/videos/travelling.mp4",
    "path": "/media/videos/travelling.mp4",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "video",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Travelling · Mouvement cinématique qui découvre une villa et sa piscine · 1,10 Mo / 9,7 s · vidéo 39105103 (https://www.pexels.com/video/modern-tropical-luxury-home-with-pool-39105103/)",
      "url": "https://www.pexels.com/video/modern-tropical-luxury-home-with-pool-39105103/",
      "license": null,
      "section": "Vidéos livrées"
    }
  },
  {
    "key": "media/videos/visite-interieure-poster.webp",
    "path": "/media/videos/visite-interieure-poster.webp",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "image",
    "usages": [
      "Catalogue des outils"
    ]
  },
  {
    "key": "media/videos/visite-interieure.mp4",
    "path": "/media/videos/visite-interieure.mp4",
    "group": "videos",
    "groupLabel": "Aperçus vidéo",
    "kind": "video",
    "usages": [
      "Catalogue des outils"
    ],
    "provenance": {
      "note": "Visite intérieure · Avancée continue à travers une cuisine puis un séjour · 0,97 Mo / 15,3 s · vidéo 15887128 (https://www.pexels.com/video/modern-kitchen-interior-design-15887128/) — Curtis Adams",
      "url": "https://www.pexels.com/video/modern-kitchen-interior-design-15887128/",
      "license": null,
      "section": "Vidéos livrées"
    }
  }
];

export const MEDIA_GROUP_ORDER: string[] = ["home","tools","inspirations","materials","paysages","videos"];

export function registryMedia(key: string): RegistryMedia | null {
  return MEDIA_REGISTRY.find((entry) => entry.key === key) ?? null;
}
