# Livraison atelier — pièces, placement, objets muraux — 18 septembre 2026, preview uniquement

Base `7ac5483`, branche `fix/atelier-projets-existants`. Aucun déploiement, aucun appel IA, aucune
écriture dans les données de production.

## Causes racines trouvées

1. **Identifiants de pièce = rangs.** `level-1:room-2` désignait « la 2e cellule » : quand la
   reconstruction a renuméroté les pièces, sept modules posés dans la Chambre 3 sont apparus dans la
   liste du Salon, et le contenu de la Suite parentale ne correspondait plus à son espace. Les pièces
   déduites portent désormais un identifiant tiré de leur géométrie (barycentre au pas de 5 cm) ; un
   meuble appartient à la pièce où il est POSÉ ; à l'ouverture, toute référence incohérente (meuble,
   sol, pièce d'atelier) est recalée une fois sur la géométrie.
2. **La vue de travail retirait les baies de façade.** La Suite parentale — comme le Salon et le Coin
   feu, fermés par des baies — s'affichait comme une boîte à trois murs ouverte sur le vide. Les baies
   qui bordent la pièce restent visibles (et se retirent côté caméra comme un mur).
3. **Le parement de façade habillait aussi la face intérieure** : une chambre vue de l'intérieur était
   rouge. En vue de travail, la face tournée vers la pièce reçoit l'enduit intérieur neutre.
4. **Aucune règle géométrique sur les objets.** `validateFurnitureEdit` ne vérifiait que la finitude
   des nombres (« X = 999 » accepté) et le magnétisme de mur collait le CENTRE de l'objet à 3 cm de la
   face — un canapé de 90 cm était enfoncé de 42 cm à chaque relâchement près d'un mur.
5. **Aucun objet mural** : un miroir était un meuble au sol.
6. **La casse décidait du nom** : « buanderie », écrit en minuscules, était écarté.
7. **Des « placeholders » (boîtes sans vignette ni modèle) étaient proposés comme des produits.**

## Ce qui a été fait

- `src/lib/3d/furniture-placement.ts` (nouveau, pur) — LE contrat de placement : emprise réelle
  (dimensions × échelle, tournée), murs comme solides jusqu'à leurs faces finies, niveau, limites du
  bâtiment, hauteur (sol / plafond), et dans l'atelier la pièce ouverte. Geste libre (souris,
  tactile, rotation, taille) : l'objet est ramené contre la face par le plus court chemin. Valeur
  saisie : refusée avec sa raison (« Modification refusée : … »), jamais appliquée. Il remplace le
  magnétisme au relâchement du gizmo, et s'applique aux ajouts, imports et duplications.
- Objets muraux : `mount: "wall"` + `mountHeight` au catalogue (miroirs, meuble haut de cuisine) ;
  pose sur la face du mur le plus proche, hors des ouvertures, tournée vers la pièce, à 1,10 m
  (miroir) ; flèche verticale du gizmo pour la hauteur ; « Hauteur de pose » dans l'inspecteur.
- Identifiants stables + `remapRoomReferences` (migration à l'ouverture, idempotente).
- Libellés en minuscules repêchés sur trois preuves : taille des noms de la planche, vocabulaire des
  espaces, et pas une seconde ligne. « Vide sur RDC » est rangé « sans plancher », hors des pièces.
- Catalogue : seuls les produits à vrai modèle et vraie vignette sont proposés (62), les catégories
  vides ne s'affichent plus.
- Panneau « Mesures de fluidité » (preview uniquement) : FPS médian, image P95, draw calls,
  triangles, définition, carte graphique — copiable, sans outil de développeur.
- Le rendu adaptatif est réellement déclenché (`regress` sur la caméra et le gizmo).
- Le gizmo se détache proprement d'un objet sorti de la scène (plus d'erreur par image).

## Recette navigateur (copie neuve de Villa Mimoun, build `.next-atelier14`)

Salon → Intérieur (œil 1,60 m) → catalogue (62 cartes, toutes avec vignette) → canapé → glisser
1,69 m → rotation −85° → poussé au-delà du mur : ramené contre la face, dans le Salon → X = 999
refusé avec message → miroir posé au mur à 1,10 m, remonté à 1,30 m → rechargement identique →
Cuisine (œil 1,60 m) → cuisine droite 5 modules dans la Cuisine, meuble haut à 1,45 m → fenêtre
déplacée le long du mur, une seule annulation → rechargement identique → Suite parentale (22,95 m²,
fermée par B-2, œil 1,60 m) → lit posé dans la Suite → retour Salon : canapé et miroir (1,30 m)
conservés → aucun objet dans un mur sur tout le projet → export PNG → retour à l'édition. Zéro erreur.

Non-régression : rectangle (glisser 1,85 m, cuisine, rechargement) ; L (glisser 1,95 m) ; DWG
proposé (`.dwg` accepté) ; GLB personnel importé, posé, rechargé ; mobile 390 px (atelier,
catalogue, ajout au doigt, X = 999 refusé) ; ancienne copie réparée à la réouverture (8 meubles
cohérents, 0 incohérent).

## Limites

- Glisser AU DOIGT une poignée du gizmo : non reproductible par l'automate tactile de ce serveur ;
  le relâchement tactile passe par le même code que la souris (même contrat).
- Fluidité sur GPU réel : à mesurer avec le panneau « Mesures de fluidité ».
