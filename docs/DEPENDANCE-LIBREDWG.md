# Dépendance externe — GNU LibreDWG (moteur DWG local)

Real3DRender lit les fichiers **DWG** sur son propre serveur. Le DWG est un format binaire
propriétaire : l'application ne le parse pas elle-même, elle exécute un convertisseur libre
installé sur la machine, puis lit le DXF produit avec son lecteur natif embarqué
(`src/lib/cad/adapters/dxf-native.ts`).

Cette page décrit **exactement** la dépendance installée, pour qu'elle soit vérifiable et
réinstallable à l'identique.

---

## 1. Ce qui est installé

| | |
|---|---|
| Logiciel | GNU LibreDWG |
| Version | **0.14** (publiée le 2026-06, dernière version stable au 2026-09-03) |
| Sortie exacte de `dwg2dxf --version` | `dwg2dxf 0.14` |
| Binaires conservés | `dwg2dxf` (utilisé), `dwgread` (candidat de repli) |
| Chemin d'installation | `/home/real3d/libredwg/bin/` |
| Empreinte du binaire | `sha256:25d46fa8626d47dc346e3cff4403fa2e9e3d1d7aed6e180cc0843e7cd4b34ef2  dwg2dxf` |
| Dépendances dynamiques | `libc.so.6`, `libm.so.6` uniquement (LibreDWG est lié statiquement) |
| Licence | **GPL-3.0-or-later** — voir `COPYING` dans l'archive source |
| Site officiel | <https://www.gnu.org/software/libredwg/> |
| Source utilisée | <https://ftp.gnu.org/gnu/libredwg/libredwg-0.14.tar.xz> |
| Empreinte de l'archive | `sha256:62ebb73b984f865960f20ed26619ea5f8789d5e3fd088fa40a2598384da81275` |
| Dépôt amont | <https://github.com/LibreDWG/libredwg> (tag `0.14`) |

**Version source, pas commit** : l'installation part de l'archive de publication officielle du
projet GNU (signée, empreinte ci-dessus), pas d'un clone git. Il n'y a donc pas de commit à citer :
l'archive `libredwg-0.14.tar.xz` EST la référence, et son empreinte suffit à la reproduire.

### Pourquoi une compilation depuis les sources

LibreDWG **n'est packagé ni par Debian ni par Ubuntu** (vérifié le 2026-09-03 : absent des dépôts
`noble`, absent du pool Debian `pool/main/libr/`), et le projet ne publie de binaires précompilés
que pour Windows. La compilation est donc la seule voie d'installation sur ce serveur.

### Licence et implications

LibreDWG est sous **GPL-3.0-or-later**. Real3DRender **n'inclut ni ne lie** aucun code LibreDWG :
le binaire `dwg2dxf` est exécuté comme un **programme séparé** (`execFile`, voir
`src/lib/cad/adapters/local-converter.ts`), avec des fichiers en entrée/sortie. C'est l'usage
normal d'un outil GPL et cela n'entraîne aucune obligation de licence sur le code de
l'application. Le binaire est conservé tel quel, avec sa licence, et n'est pas redistribué.

---

## 2. Procédure d'installation reproductible

Prérequis : un compilateur C (`build-essential`), `pkg-config`, `make`, `perl`, `curl`.
Aucune connexion à un service tiers n'est nécessaire hors le téléchargement de l'archive GNU.

```bash
# 1. Dépendances de compilation (à faire en root ; elles ne servent QU'À la compilation)
sudo apt-get install -y build-essential pkg-config perl curl

# 2. Source officielle + vérification de l'empreinte
cd /tmp
curl -LO https://ftp.gnu.org/gnu/libredwg/libredwg-0.14.tar.xz
echo "62ebb73b984f865960f20ed26619ea5f8789d5e3fd088fa40a2598384da81275  libredwg-0.14.tar.xz" | sha256sum -c -
tar xf libredwg-0.14.tar.xz && cd libredwg-0.14

# 3. Compilation (bindings Python/Perl inutiles ici : seul le binaire nous intéresse)
./configure --prefix=/home/real3d/libredwg --disable-bindings --disable-shared --enable-static --disable-dependency-tracking
make -j"$(nproc)"
make install

# 4. Allègement (facultatif) : seuls dwg2dxf et dwgread sont utilisés
strip --strip-unneeded /home/real3d/libredwg/bin/*
rm -rf /home/real3d/libredwg/lib /home/real3d/libredwg/include
cd /home/real3d/libredwg/bin && ls | grep -vE '^(dwg2dxf|dwgread)$' | xargs rm -f

# 5. Vérification
/home/real3d/libredwg/bin/dwg2dxf --version   # -> dwg2dxf 0.14
```

> Sur ce serveur, la compilation a été faite **sans droits root** : les paquets du compilateur ont
> été téléchargés avec `apt-get download` puis dépliés avec `dpkg-deb -x` dans un répertoire
> personnel, utilisé le temps de la compilation, puis supprimé. Le résultat est identique — seule
> l'étape 1 change. La procédure ci-dessus, avec `sudo`, reste la voie recommandée.

## 3. Branchement dans l'application

```dotenv
# .env
DWG_LOCAL_CONVERTER=/home/real3d/libredwg/bin/dwg2dxf
```

- Laisser vide si `dwg2dxf` est dans le `PATH` du service : l'adapter le cherche seul.
- Tout autre convertisseur est accepté s'il répond à la même forme d'appel :
  `<binaire> -o sortie.dxf entree.dwg`.
- `CAD_DWG_ENGINE` (`local` | `oda` | `autodesk`) force un moteur quand plusieurs sont installés.
  Vide = le moteur **local** passe toujours en premier : le fichier d'un client ne part chez un
  tiers que si aucun moteur local ne peut le lire.

L'état réel est visible dans `/admin/systeme` (« Import CAD ») et testé par
`tests/dwg-local-engine.test.ts`, qui échoue si le moteur n'est plus installé.

## 4. Ce que le moteur sait faire, et ce qu'il ne fait pas

- **Sait** : DWG r13 à AutoCAD 2018 (`AC1012`…`AC1032`) → DXF ; lignes, polylignes, arcs, cercles,
  calques, blocs, textes, cotes, unités.
- **Ne sait pas** : écrire du DWG de façon fiable (l'encodeur amont est expérimental — Real3DRender
  ne s'en sert pas), ni convertir un DWG chiffré ou protégé par mot de passe.
- **Ne fait jamais** : sortir de la machine. Aucune requête réseau n'est émise par la conversion.
