# Villa Mimoun — réutilisation de Coupe B-B (p.7)

Validation locale du 8 septembre 2026, sans appel IA ni reconstruction.

Le rebuild demande une `SectionReading` : altitudes et hauteurs par niveau,
complétées éventuellement par dalle, terrain, toiture et observations d’ouvertures.
Le lecteur texte trouve sur p.7 les altitudes 0, 0,20, 5,65, 6,85 et 8,50 m.
Aucune n’est une dalle qualifiée : les dalles connues ailleurs sont +4,65 et +8,10 m.
`associateAltitudes` ne peut donc affecter aucun plancher ; `elevationLevelsOf`
retourne `[]`. Auparavant, ce seul échec menait au fournisseur, sous confirmation IA.

Le projet conserve déjà la lecture B-B (confiance 0,90) et son croisement :
- Coupe A-A, texte déterministe à 0,92 : altitudes RDC +0,20 / étage +4,65 m,
  hauteurs structurelles retenues 4,20 / 3,20 m, sommet 8,50 m, acrotère 0,40 m.
- B-B : dalle 0,25 m, terrain 0 ; ses hauteurs estimées 2,60 / 2,80 m divergent
  d’A-A et restent des observations rejetées pour les hauteurs structurelles.
- Le plan utilise les altitudes relatives 0 / 4,45 m. Les zones HSP provenant
  des plans de faux plafond sont distinctes des hauteurs structurelles.

La décision partagée par préflight et rebuild réutilise la lecture enregistrée
uniquement pour une coupe identifiée dans les documents actuels, antérieure à
l’analyse, de confiance suffisante (seuil existant 0,70), avec hauteurs et altitudes
résolues d’origine documentaire pour chaque niveau demandé. Un nouveau niveau,
une provenance absente, une confiance insuffisante ou une contradiction encore
à confirmer conservent le fallback. La toiture demandée exige aussi une hauteur
totale documentée. La lecture réutilisée garde son identité et sa confiance : elle
repasse dans le croisement existant, sans rendre prioritaires les estimations B-B.

Les quatre tests de `tests/validated-section-reading.test.ts` passent, dont les
lectures des PDF réels activées par `R3D_SECTION_PROJECT` (chemin du JSON local).
Avant : p.5 Terrasse et p.7 B-B demandent l’IA. Après : seule p.5 Terrasse,
avec exactement le même motif. Les contraintes et divergences du croisement
restent identiques ; le JSON de production n’est pas écrit. Aucun déploiement.
