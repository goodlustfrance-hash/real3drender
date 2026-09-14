# Reconstruction CAD — candidat partiel à partir de 6e5ef23

Statut : PARTIEL. Aucune validation de conformité complète du bâtiment n'est revendiquée.

## Chemin et causes mesurées

Diff de base examiné : 42132bb..6e5ef23. Registre CAD → LibreDWG local → lecteur DXF et développement des INSERT → régions existantes → levelDocumentOf → canonicalToProjectPlan → assemblage des niveaux → reconstructBuilding → scène et découpes.

Le facteur millimétrique inféré depuis les textes n'était pas transmis à l'appariement des faces : zéro paire sur les trois niveaux habitables, puis extrusion des traits et arcs par le repli. Avant correction : 1026 représentations brutes, 960 après nettoyage topologique, dont 27 au niveau toiture. Ce total n'était pas un inventaire architectural.

NO_PERIMETER_WALL utilisait le rapport du mur le plus long à l'étendue du plan. Le candidat CAD examine les cycles et les faces de la composante principale, ainsi que la continuité matérielle des supports et poteaux. Les réserves non résolues restent présentes.

NO_OPENING provenait notamment de l'absence de supports appariés et de la dépendance aux noms de calques/blocs. Les arcs développés des portes sont ici sur le même calque que les fenêtres. Les portes sont reconnues par arc et battant radial, les fenêtres par profils géométriques et les passages par intervalles entre portions du même support. Les types incertains, hauteurs et allèges absentes restent à confirmer. Les positions et largeurs mesurées ne sont ni réduites ni recentrées automatiquement.

## Preuves source et limites

453 INSERT développés, 5179 entités issues des instances, blocs imbriqués inclus. Les définitions ne sont pas reconstruites en plus des instances. Tests de rotation, miroir, échelle non uniforme et point de base décalé. Les SOLID de poteaux sont conservés séparément du calcul des régions. La fixture reste à 15 régions, trois niveaux habitables et toiture.

Le registre DXF brut conserve les types que dxf-parser ignore : 107 HATCH, 27 ELLIPSE et une IMAGE, document entier et définitions incluses. Ces nombres ne sont pas des murs exclus. Les coordonnées Z non nulles sont signalées sans être converties en hauteurs de bâtiment. Les faces sans appariement et les éléments courbes structurels non interprétés restent des preuves needs_confirmation.

Les deux périmètres inférieurs restent à résoudre. En particulier, les prolongements extérieurs du RDC et la nature du contour courbe de l'étage 1 ne sont pas validés. La toiture utilise toujours le chemin existant ; ses 27 représentations ne sont pas certifiées comme 27 murs architecturaux. Les écarts quantitatifs sur les anciens DWG ne suffisent pas à conclure à leur non-régression visuelle.

## Reproduction locale

`DWG_LOCAL_CONVERTER=/chemin/dwg2dxf node --experimental-strip-types scripts/cad-source-audit.ts source.dwg dossier-preuves`

Produit les entités canoniques, régions, métriques par niveau, plan reconstruit et vues source/extraction/dessus/perspective/bâtiment avec toiture. Aucune écriture de projet ni aucun appel IA dans cet outil.

Tests ciblés CAD/régions/bâtiment/import/plausibilité/hauteurs/découpes : 81 réussis, un test Villa Mimoun ignoré faute de fixture isolée. TypeScript et ESLint vérifiés. Validation navigateur et conformité source restent distinctes du passage des tests.

## Validation du premier preview et correctif de précision

Réimportation neuve sur 127.0.0.1:3002 : 15 régions, 3 étages et toiture, 117 représentations de maçonnerie, 21 portes, 32 fenêtres et 10 ouvertures de nature à confirmer. Rechargement et réouverture avec canvas WebGL : aucune erreur navigateur, aucun HTTP en erreur. Le job a été envoyé avec allowAi:false ; aucun appel IA. La conformité globale reste NON validée.

Le navigateur a révélé des refus de découpes jointives dus à des écarts inférieurs à 0,1 micromètre. Le correctif de précision est limité aux preuves CAD, testé contre un vrai chevauchement et un dépassement réel ; aucune largeur mesurée n’est réduite. Les 63 intervalles sont découpables dans le modèle candidat local, avec hauteurs et allèges toujours à confirmer. Les diagnostics NO_PERIMETER_WALL / NO_OPENING sont recalculés par niveau après raccordement pour ne pas conserver une réserve périmée de l’assemblage brut.
