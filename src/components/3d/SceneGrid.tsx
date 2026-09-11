"use client";
import { Grid } from "@react-three/drei";

// Sol de référence du Studio (étape "CONSOLIDATION PRODUIT", point 25 : "le Studio doit ressembler
// à un logiciel professionnel d'architecture, pas à un prototype Three.js").
// L'`axesHelper` d'origine — les trois axes rouge/vert/bleu saturés du repère Three.js — a été
// retiré : c'est un outil de DÉBOGAGE moteur, jamais un repère d'architecture, et sa ligne verte
// fluo traversait la scène dans chaque capture. Le repère utile reste la grille elle-même, dont le
// contraste est renforcé ici : lignes de cellule discrètes (1 m) et lignes de section marquées
// (5 m), pour lire les distances sans que le sol ne devienne un quadrillage technique.
export function SceneGrid() {
  return <Grid name="studio-grid"
    args={[20, 20]}
    cellSize={1}
    cellThickness={0.5}
    cellColor="#8fa39a"
    sectionSize={5}
    sectionThickness={1.4}
    sectionColor="#41564d"
    fadeDistance={34}
    fadeStrength={1.2}
    infiniteGrid
  />;
}
