# StatsKit — blocs statistiques génériques (copie d'une version publiée)

Copie **telle quelle** de StatsKit, dont le dépôt de référence est **[pmeyssonnier/stats-kit](https://github.com/pmeyssonnier/stats-kit)**
(licence MIT) : blocs statistiques pilotés par une configuration (barres — divergentes si négatives —, barres empilées / 100 %,
anneau, pyramide, treemap, Sankey, lignes, aires, barres + ligne, nuage de points, tuiles d'indicateurs), avec détail au clic,
infobulle et export PNG. Script classique sans dépendance (`window.StatsKit`, ou `require()` sous Node), compatible `file://`
et CSP (aucun handler inline, textes échappés). L'API complète est décrite dans le `README.md` du dépôt StatsKit.

| Fichier | Source (release `v0.3.1`) | SHA-256 |
|---|---|---|
| `stats-kit.js` | `src/stats-kit.js` | `e46584b8c3d4e5ba286ca10019dcabb3c681ee39773bbd496720e9e7281110ef` |
| `stats-kit.css` | `src/stats-kit.css` | `d7c984673843d8e7201aa6faf71ab2420864698cb3db36e60650e63aa0fd5434` |

- **Version copiée** : `StatsKit.version` = **0.3.1** (tag `v0.3.1`, commit `393e567` de `pmeyssonnier/stats-kit`).
- **Ne pas modifier ici** : toute évolution se fait dans `pmeyssonnier/stats-kit` et y est publiée (release) ; la copie est
  alors remplacée (les deux fichiers, fins de ligne LF, ce tableau). `tests/moteur.test.js` vérifie que la version et les
  empreintes des fichiers sont celles de ce tableau : une retouche locale échoue.
- **Usage dans le pivot** : chargé par `index.html` (script + feuille), copié dans `dist/` (`FICHIERS` de `build.js`).
  `js/features/chart-flux.js` s'en sert pour le graphique « Flux (Sankey) » (`preparerSankey` + `dessiner`, SVG rendu
  autonome) et `js/features/chart-stats.js` pour les types « StatsKit — … » (barres, anneau, pyramide, treemap), par la
  primitive `dessiner` sur des valeurs déjà calculées par le pivot ; `StatsKit.infobulle` affiche les `data-sk-tip`. Les styles
  `.sk-*` reprennent les jetons `--c-*` de la page hôte quand ils existent, sinon des valeurs de repli (`--sk-*` à régler) ;
  pour l'export, `chart-stats.js` embarque sa propre feuille (couleurs résolues), barres divergentes comprises.

## Passage de 0.2.0 à 0.3.1 : ce qui touche le pivot

- **« StatsKit — barres » avec des valeurs négatives** : dessinées de part et d'autre d'un **axe zéro** (barres divergentes,
  valeur négative en rouge) au lieu d'une barre vide ; `chart-stats.js` fournit la couleur et les règles embarquées
  (`.sk-piste-div`, `.sk-zero`, `.sk-neg`).
- Le reste (contrôles d'additivité, détail qui reprend la mesure, valeurs absentes, nouveaux types à axes) passe par
  `StatsKit.bloc`, que le pivot n'utilise pas : sans effet ici tant qu'il garde `dessiner` sur des valeurs déjà calculées.
- Sankey : flux et total pondérés par la colonne d'une somme (le pivot envoie déjà des lignes pondérées positives).
