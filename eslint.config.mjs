import { defineConfig, globalIgnores } from "eslint/config";
import nextVitals from "eslint-config-next/core-web-vitals";
import nextTs from "eslint-config-next/typescript";

const eslintConfig = defineConfig([
  ...nextVitals,
  ...nextTs,
  // Override default ignores of eslint-config-next.
  globalIgnores([
    // Default ignores of eslint-config-next:
    ".next/**",
    "out/**",
    "build/**",
    "next-env.d.ts",
    // Répertoires de build ISOLÉS (voir NEXT_DIST_DIR dans next.config.ts) : ce sont des artefacts
    // générés, jamais du code source. Sans cette ligne, `npm run lint` analysait les bundles
    // Turbopack d'un build en cours et remontait des centaines d'erreurs qui n'appartiennent pas au
    // dépôt, masquant les vraies.
    ".next-build/**",
    ".next-verify/**",
    ".next-previous/**",
    ".next-old/**",
  ]),
]);

export default eslintConfig;
