# StatsKit — blocs statistiques génériques (copie versionnée)

Copie **telle quelle** du module `StatsKit` de `statbel-app` : blocs statistiques pilotés par une configuration
(barres, barres empilées / 100 %, anneau, pyramide, treemap, Sankey, tuiles d'indicateurs), avec détail au clic,
infobulle et export PNG. Script classique sans dépendance (`window.StatsKit`, ou `require()` sous Node), compatible
`file://` et CSP (aucun handler inline, textes échappés). L'API est décrite dans l'en-tête de `stats-kit.js`.

| Fichier | Source dans `statbel-app` | SHA-256 |
|---|---|---|
| `stats-kit.js` | `js/stats-kit.js` | `0862094a0bb9aef4343f714de094fb838ad51f281846d0d2a43aaf5139e9465b` |
| `stats-kit.css` | `css/stats-kit.css` | `4bb165fd93f4bf5f61f633006fc107687916e9362706c3f96a9eac4a21d4953d` |

- **Version copiée** : `StatsKit.version` = **0.2.0** (commit `0b3fde1` de `statbel-app`, PR #721).
- **Ne pas modifier ici** : toute évolution se fait d'abord dans `statbel-app`, puis la copie est remplacée
  (les deux fichiers, ce tableau, et la version attendue dans `tests/moteur.test.js`).
- **Usage dans le pivot** (3.9.0) : chargé par `index.html` (script + feuille), copié dans `dist/` (`FICHIERS` de `build.js`).
  `js/features/chart-flux.js` s'en sert pour le graphique « Flux (Sankey) » (`preparerSankey` + `dessiner`, SVG rendu
  autonome) et `js/features/chart-stats.js` pour les types « StatsKit — … » (barres, anneau, pyramide, treemap) ; `StatsKit.infobulle` affiche les `data-sk-tip`. Les styles `.sk-*` reprennent les jetons `--c-*` de la page
  hôte quand ils existent, sinon des valeurs de repli (`--sk-*` à régler).
