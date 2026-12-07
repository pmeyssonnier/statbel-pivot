/*
 * src/stats-kit.js — StatsKit : blocs statistiques GÉNÉRIQUES pilotés par une configuration, sans dépendance.
 * Dépôt de référence : github.com/pmeyssonnier/stats-kit (licence MIT). Les projets qui l'embarquent en copient une version
 * publiée, sans la modifier.
 *
 * Aucun nom de champ, aucun texte, aucune couleur en dur : tout vient de la configuration (tableaux de données quelconques).
 *
 * Script CLASSIQUE (ouvrable en file://), compatible CSP (aucun handler inline : écouteurs posés par addEventListener),
 * tout texte injecté est échappé ici. Styles d'accompagnement : src/stats-kit.css (classes .sk-*, variables --sk-*).
 *
 * API (window.StatsKit) :
 *   bloc(el, lignes, config)                → dessine un bloc (agrégation + graphique + détail au clic + infobulle + PNG) ;
 *                                             renvoie { el, items, maj(lignes, config?), ouvrirDetail(cle), fermerDetail(), exporterPng() }
 *   indicateurs(el, lignes, defs, options?) → tuiles d'indicateurs (KPI) : [{ libelle, mesure, suffixe?, decimales?, couleur? }]
 *   dessiner(el, type, items, options?)     → primitive : dessine des items DÉJÀ préparés [{ cle, libelle, valeur, series?, info?, couleur? }]
 *   agreger(lignes, config)                 → items (fonction pure : groupement, mesure, tri, « top N + Autres », classes) ;
 *                                             items.doublons = clés comptées dans plusieurs catégories (mesure dédoublonnée)
 *   calculer(lignes, mesure)                → nombre (compte | somme | moyenne | mediane | distinct | part | min | max), null si aucune donnée
 *   preparerSankey(lignes, config)          → { colonnes, flux, total, negatif }
 *   nombre(v), additive(mesure), compatible(type, mesure) → lecture stricte d'un nombre ; mesure toujours additive ; couple possible
 *   infoLignes(lignes, defs)                → texte (les lignes de mesures d'une infobulle, une par ligne)
 *   infobulle.attacher(conteneur)           → active l'infobulle (souris / toucher / focus) sur tout [data-sk-tip] du conteneur
 *   exporterPng(el, nomFichier?)            → image PNG de l'élément (repli SVG si le navigateur refuse le canvas)
 *   PALETTE, TEXTES, encreSur(hex), pctTxt(n, total), version
 *
 * Configuration d'un bloc :
 *   type       : 'barres' | 'barres-empilees' | 'barres100' | 'donut' | 'pyramide' | 'treemap' | 'sankey'
 *                | 'lignes' | 'aires' | 'combine' (barres + ligne) | 'nuage'   (graphiques à axes, valeurs négatives sous l'axe zéro)
 *   titre, sousTitre, exportPng (true par défaut quand il y a un titre), nomFichier
 *   dimension  : { champ (nom ou fonction(ligne)), libelle(valeur, ligne), ordre ('valeur' | 'cle' | 'libelle' | [clés] | fonction(a, b)),
 *                  top: N, autres: 'Autres' | false, classes: [{ min, max, libelle }] ou [[min, max, libelle]],
 *                  ignorerVides, couleurs: { clé: couleur } }
 *   series     : { champ, valeurs: { M: { libelle, couleur, unite?(n), entete?(n) }, F: { … } }, autres?: { libelle, couleur } }   (barres empilées, pyramide)
 *   mesure     : { type: 'compte' | 'somme' | 'moyenne' | 'mediane' | 'distinct' | 'min' | 'max', champ, distinct?, unite? }
 *   detail     : configuration d'un bloc (souvent { type: 'treemap', dimension, titre }) dessiné sous le graphique au clic (sans mesure : celle du bloc),
 *                sur la SOUS-POPULATION de l'élément cliqué (passée en paramètre : aucune globale)
 *   infobulle  : [{ type: 'part' | 'moyenne' | 'mediane' | 'distinct' | 'somme', champ, valeur?, distinct?, decimales?, libelle: 'Âge moyen : {n}' ou fonction(n, texte) }]
 *   niveaux    : [dimension, dimension, …]   (Sankey : une colonne par dimension)
 *   lignes / aires : dimension = axe horizontal (triée par clé), series = une courbe / une couche EMPILÉE (mesure additive) par valeur
 *   combine    : barres de `mesure` (axe de gauche) + ligne de `mesureLigne` (axe de droite) ; libelleBarres, libelleLigne, couleurLigne, formatLigne(n)
 *   nuage      : x: { champ, libelle }, y: { champ, libelle }, dimension facultative (couleur des points), maxPoints (4000 : échantillon au-delà)
 *   legende: false (barres empilées), indice (pyramide : texte ajouté sous les chiffres de la tranche dans l'infobulle de la ligne), libelles: 'classique' et infobulleRubans: false (Sankey),
 *   adaptatif: false (treemap / Sankey aux proportions fixes), ratio, hauteur,
 *   (documentation complète, additivité et accessibilité : README.md du dépôt)
 *   couleur (barres simples), couleurNegative (barres négatives, axe zéro), palette, textes: { … } ou traduire(cle, defaut), format(n), langue, auClic(item, bloc), preparer(lignes)
 */
(function (root) {
  'use strict';

  var VERSION = '0.3.1';
  var doc = typeof document !== 'undefined' ? document : null;

  // Palette catégorielle stable (15 couleurs contrastées).
  var PALETTE = ['#1a237e', '#00897b', '#f9a825', '#6a1b9a', '#c62828', '#2e7d32', '#0277bd',
    '#ef6c00', '#5d4037', '#ad1457', '#558b2f', '#4527a0', '#00838f', '#9e9d24', '#d84315'];

  // Textes par défaut (français) ; chacun se remplace par config.textes ou config.traduire(cle, defaut).
  var TEXTES = {
    total: 'total', autres: 'Autres', vide: '—', aucun: '—',
    exporter: 'Exporter le bloc en image (PNG)', fermer: 'Fermer le détail',
    ariaDonut: 'Répartition, total {n}', ariaTreemap: 'Carte proportionnelle', ariaSankey: 'Diagramme de flux',
    nonAdditif: 'Mesure « {m} » incompatible avec ce graphique : ses parts ou ses segments s’additionnent, il demande un nombre de lignes ou une somme.',
    cleUnique: 'la clé', doublons: '{n} valeur(s) de « {cle} » figurent dans plusieurs catégories : chacune y est comptée une fois, le total les compterait plusieurs fois. Des barres simples les affichent sans parts.',
    sankeyMesure: 'Mesure « {m} » impossible dans un Sankey : ses flux s’additionnent, il demande un nombre de lignes ou une somme (sans « une fois par »).',
    ariaLignes: 'Courbes', ariaAires: 'Aires', ariaCombine: 'Barres et ligne', ariaNuage: 'Nuage de points',
    echantillon: 'Échantillon régulier de {n} points sur {total}.',
    negatif: 'Valeurs négatives : ce graphique montre des parts d’un total ; des barres simples les affichent de part et d’autre de zéro.',
  };

  var CLE_AUTRES = '__autres__';
  // Dictionnaire indexé par des VALEURS DE CELLULE : sans prototype, une valeur « constructor » ou « __proto__ » reste une clé comme une autre.
  function dico() { return Object.create(null); }
  function propre(o, k) { return o != null && Object.prototype.hasOwnProperty.call(o, k); }
  var SEP = '\u0001';   // séparateur de clés de flux (Sankey) : ne peut pas figurer dans une valeur de cellule lisible

  // ── Utilitaires ──────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Nombre d'une cellule : nombre tel quel, sinon texte STRICTEMENT numérique ; null si vide ou illisible (« 12abc » → null).
  // Acceptés : « 12 », « -12,5 », « 12.5 », « 1 234,56 » (espaces, y compris insécables), « 1.234,56 » (point des milliers, virgule décimale),
  // « 1,234.56 » (virgule des milliers, point décimal). Ambigu « 1.234 » / « 1,234 » : lu comme décimal (1,234).
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v == null) return null;
    var s = String(v).replace(/[\s\u00a0\u202f]/g, '');
    if (s === '') return null;
    if (/^[-+]?\d+([.,]\d+)?$/.test(s)) return parseFloat(s.replace(',', '.'));
    if (/^[-+]?\d{1,3}(\.\d{3})+(,\d+)?$/.test(s)) return parseFloat(s.replace(/\./g, '').replace(',', '.'));
    if (/^[-+]?\d{1,3}(,\d{3})+(\.\d+)?$/.test(s)) return parseFloat(s.replace(/,/g, ''));
    return null;
  }
  // Minimum / maximum d'une liste SANS étaler la liste en arguments (Math.max.apply plante au-delà de ~100 000 valeurs).
  function minListe(l) { var m = Infinity; for (var i = 0; i < l.length; i++) if (l[i] < m) m = l[i]; return m; }
  function maxListe(l) { var m = -Infinity; for (var i = 0; i < l.length; i++) if (l[i] > m) m = l[i]; return m; }
  // Mesures dont les valeurs de sous-groupes s'additionnent TOUJOURS (barres empilées, pyramide, parts du total) : nombre de lignes
  // ou somme, SANS dédoublonnage. Avec `distinct` (une fois par ménage…) ou une mesure « distinct », c'est vrai seulement si chaque
  // clé tombe dans une seule catégorie : vérifié sur les données (agreger → items.doublons), cf. cleUnique().
  function additive(m) { return (!m || !m.type || m.type === 'compte' || m.type === 'somme') && (!m || m.distinct == null); }
  // Clé comptée une seule fois par la mesure : `distinct` d'un compte / d'une somme, la colonne d'une mesure « distinct » ; sinon null.
  function cleUnique(m) {
    if (!m) return null;
    if (m.type === 'distinct') return m.champ;
    return (!m.type || m.type === 'compte' || m.type === 'somme') && m.distinct != null ? m.distinct : null;
  }
  // Couple graphique / mesure (contrôle de la CONFIGURATION). Anneau, barres en %, barres empilées, pyramide, treemap : des PARTS d'un
  // total, des segments mis bout à bout ou des surfaces → mesure additive (une moyenne de 10 et une de 20 ne font pas 30), ou mesure
  // dédoublonnée dont l'additivité est vérifiée au dessin. Barres simples, Sankey : toute mesure.
  var PARTS = { donut: 1, barres100: 1, 'barres-empilees': 1, pyramide: 1, treemap: 1 };
  // Sankey : flux pondérés par 1 ou par la valeur d'une colonne → nombre de lignes ou somme SANS dédoublonnage (un « une fois par
  // ménage » n'aurait pas de sens dans des flux ligne à ligne : la mesure serait ignorée).
  function compatible(type, m) { return type === 'sankey' ? additive(m) : !PARTS[type] || additive(m) || cleUnique(m) != null; }
  function lecteur(champ) { return typeof champ === 'function' ? champ : function (r) { return r == null ? undefined : r[champ]; }; }
  function estVide(v) { return v == null || v === ''; }
  // Part d'un total en texte (« 12 % » arrondi, « <1 % » pour une part non nulle minuscule).
  function pctTxt(n, total) { var p = total ? n / total * 100 : 0; return (p > 0 && p < 1 ? '<1' : Math.round(p)) + ' %'; }
  // Encre lisible sur une couleur de fond : blanc sur fond foncé, encre foncée sur fond clair.
  function encreSur(hex) {
    var c = String(hex).replace('#', '');
    if (c.length < 6) return '#fff';
    var r = parseInt(c.slice(0, 2), 16), g = parseInt(c.slice(2, 4), 16), b = parseInt(c.slice(4, 6), 16);
    var L = 0.2126 * r + 0.7152 * g + 0.0722 * b;   // luminance approx (0–255)
    return L > 150 ? '#1a1a1a' : '#fff';
  }

  // Contexte d'un rendu : textes (traduisibles), format des nombres, palette.
  function contexte(cfg) {
    cfg = cfg || {};
    var textes = Object.assign({}, TEXTES, cfg.textes);
    var langue = cfg.langue || (doc && doc.documentElement.lang) || 'fr';
    function fmtDec(n, dec) {
      if (n == null || isNaN(n)) return '—';
      try { return n.toLocaleString(langue, { minimumFractionDigits: dec, maximumFractionDigits: dec }); }
      catch (e) { return n.toFixed(dec); }
    }
    return {
      palette: cfg.palette && cfg.palette.length ? cfg.palette : PALETTE,
      T: function (cle, vars) {
        var s = typeof cfg.traduire === 'function' ? cfg.traduire(cle, textes[cle]) : textes[cle];
        if (s == null) s = textes[cle] != null ? textes[cle] : cle;
        return String(s).replace(/\{(\w+)\}/g, function (m, k) { return vars && vars[k] != null ? vars[k] : m; });
      },
      fmtDec: fmtDec,
      // Valeur absente (moyenne d'un groupe sans nombre…) → « — », jamais « 0 », même avec un format de l'appelant (euros…).
      fmt: typeof cfg.format === 'function' ? function (n) { return n == null ? fmtDec(null) : cfg.format(n); } : function (n) { return fmtDec(n, n != null && n % 1 ? 1 : 0); },
    };
  }

  // ── Calcul ───────────────────────────────────────────────────────────────────
  // Mesure d'un ensemble de lignes. `distinct` (hors type 'distinct') : chaque valeur de ce champ ne compte qu'UNE fois
  // (ex. taille moyenne des ménages sur des lignes « personnes » : distinct = n° de ménage).
  function calculer(lignes, m) {
    m = m || { type: 'compte' };
    var type = m.type || 'compte', lire = lecteur(m.champ), src = lignes || [];
    if (m.distinct != null && type !== 'distinct') {
      var cle = lecteur(m.distinct), vus = new Set();
      src = src.filter(function (r) { var k = cle(r); if (estVide(k)) return true; if (vus.has(k)) return false; vus.add(k); return true; });
    }
    if (type === 'compte') return src.length;
    if (type === 'distinct') { var s = new Set(); src.forEach(function (r) { var v = lire(r); if (!estVide(v)) s.add(String(v)); }); return s.size; }
    if (type === 'part') {
      var base = src.filter(function (r) { return !estVide(lire(r)); });
      if (!base.length) return null;
      var test = typeof m.valeur === 'function' ? m.valeur
        : Array.isArray(m.valeur) ? function (v) { return m.valeur.map(String).indexOf(String(v)) >= 0; }
          : function (v) { return String(v) === String(m.valeur); };
      return base.filter(function (r) { return test(lire(r), r); }).length / base.length * 100;
    }
    var vals = [];
    src.forEach(function (r) { var n = num(lire(r)); if (n != null) vals.push(n); });
    if (type === 'somme') return vals.reduce(function (a, b) { return a + b; }, 0);
    if (!vals.length) return null;
    if (type === 'moyenne') return vals.reduce(function (a, b) { return a + b; }, 0) / vals.length;
    if (type === 'min') return minListe(vals);
    if (type === 'max') return maxListe(vals);
    if (type === 'mediane') { vals.sort(function (a, b) { return a - b; }); var k = vals.length >> 1; return vals.length % 2 ? vals[k] : (vals[k - 1] + vals[k]) / 2; }
    return null;
  }

  // Lignes d'infobulle d'une sous-population (une mesure par ligne ; une mesure sans donnée est omise).
  function lignesInfo(lignes, defs, C) {
    return (defs || []).map(function (d) {
      var n = calculer(lignes, d);
      if (n == null) return '';
      var dec = d.decimales != null ? d.decimales : (d.type === 'moyenne' || d.type === 'mediane' ? 1 : 0);
      var txt = C.fmtDec(n, dec);
      return typeof d.libelle === 'function' ? d.libelle(n, txt) : String(d.libelle || '{n}').replace('{n}', txt);
    }).filter(Boolean).join('\n');
  }

  function normClasses(classes) {
    var l = classes.map(function (c) {
      var o = Array.isArray(c) ? { min: c[0], max: c[1], libelle: c[2] } : c;
      var min = o.min == null ? -Infinity : o.min, max = o.max == null ? Infinity : o.max;
      return { min: min, max: max, cle: min + '_' + max,
        libelle: o.libelle != null ? o.libelle : (max === Infinity ? min + '+' : min === max ? String(min) : min + '–' + max) };
    });
    // Tranches contiguës, sans trou ni double compte : quand la suivante commence à la fin de celle-ci ou plus loin, la tranche va
    // jusqu'au début de la suivante, EXCLU — [0, 49] puis [50, 99] : 49,5 → 1re ; [0, 2.5] puis [2.5, 5] : 2,5 → 2e. La dernière
    // garde sa fin incluse ; des tranches qui se chevauchent : la première qui contient la valeur l'emporte.
    l.forEach(function (c, i) { var s = l[i + 1]; c.avant = s && s.min >= c.max ? s.min : null; });
    return l;
  }
  function dansClasse(n, c) { return n >= c.min && (c.avant != null ? n < c.avant : n <= c.max); }
  function listeSeries(series) {
    if (!series || !series.valeurs) return null;
    var l = Object.keys(series.valeurs).map(function (k) {
      var d = propre(series.valeurs, k) ? series.valeurs[k] || {} : {};
      return { cle: k, libelle: d.libelle != null ? d.libelle : k, couleur: d.couleur, unite: d.unite, entete: d.entete };
    });
    if (series.autres) l.push({ cle: CLE_AUTRES, libelle: series.autres.libelle || TEXTES.autres, couleur: series.autres.couleur });
    return l;
  }

  // Groupement des lignes selon une dimension → [{ cle, libelle, lignes }] (classes : toutes présentes, même vides).
  function grouper(lignes, dim, C) {
    var lire = lecteur(dim.champ), classes = dim.classes ? normClasses(dim.classes) : null, map = new Map();
    if (classes) classes.forEach(function (c) { map.set(c.cle, { cle: c.cle, libelle: c.libelle, lignes: [], classe: c }); });
    (lignes || []).forEach(function (r) {
      var v = lire(r), cle, vide = false;
      if (classes) {
        var n = num(v); if (n == null) return;
        var c = classes.find(function (x) { return dansClasse(n, x); }); if (!c) return;
        cle = c.cle;
      } else {
        vide = estVide(v);
        if (vide && dim.ignorerVides) return;
        cle = vide ? '' : String(v);
      }
      var g = map.get(cle);
      if (!g) {
        var lib = vide ? C.T('vide') : (typeof dim.libelle === 'function' ? dim.libelle(v, r) : null);
        g = { cle: cle, libelle: estVide(lib) ? String(v) : String(lib), lignes: [] };
        map.set(cle, g);
      }
      g.lignes.push(r);
    });
    return Array.from(map.values());
  }

  // Agrégation complète d'un bloc : groupement, mesure (par série le cas échéant), tri, « top N + Autres », infobulle.
  function agreger(lignes, cfg, C) {
    cfg = cfg || {}; C = C || contexte(cfg);
    var dim = cfg.dimension || {}, mesure = cfg.mesure || { type: 'compte' };
    var S = listeSeries(cfg.series), lireS = S ? lecteur(cfg.series.champ) : null;
    var connues = S ? S.map(function (s) { return s.cle; }) : [];
    function serieDe(r) {
      var k = String(lireS(r));
      if (connues.indexOf(k) < 0 || k === CLE_AUTRES) k = cfg.series.autres ? CLE_AUTRES : null;
      return k;
    }
    function finir(g) {
      if (S) {
        var par = dico(); S.forEach(function (s) { par[s.cle] = []; });
        g.lignes.forEach(function (r) { var k = serieDe(r); if (k != null) par[k].push(r); });
        g.series = dico(); g.valeur = 0;
        S.forEach(function (s) { var v = calculer(par[s.cle], mesure) || 0; g.series[s.cle] = v; g.valeur += v; });
      } else {
        // null = valeur ABSENTE (moyenne, médiane, min, max ou part d'un groupe sans donnée) : gardée null, affichée « — » et
        // classée en dernier ; jamais transformée en 0, qui serait une vraie valeur.
        g.valeur = calculer(g.lignes, mesure);
      }
      if (cfg.infobulle) g.info = lignesInfo(g.lignes, cfg.infobulle, C);
      if (propre(dim.couleurs, g.cle) && dim.couleurs[g.cle]) g.couleur = dim.couleurs[g.cle];
      return g;
    }
    var items = grouper(lignes, dim, C).map(finir);
    if (!dim.classes) items = items.filter(function (i) { return i.valeur !== 0 || i.lignes.length; });
    var parValeur = function (a, b) { return (a.valeur == null) - (b.valeur == null) || (b.valeur || 0) - (a.valeur || 0); };   // absentes en dernier
    var ordre = dim.ordre || (dim.classes ? 'classes' : 'valeur');
    if (typeof ordre === 'function') items.sort(ordre);
    else if (Array.isArray(ordre)) {
      var rang = function (i) { var k = ordre.map(String).indexOf(i.cle); return k < 0 ? ordre.length : k; };
      items.sort(function (a, b) { return rang(a) - rang(b) || parValeur(a, b); });
    } else if (ordre === 'valeur') items.sort(parValeur);
    else if (ordre === 'cle') items.sort(function (a, b) { return a.cle.localeCompare(b.cle, undefined, { numeric: true }); });
    else if (ordre === 'libelle') items.sort(function (a, b) { return a.libelle.localeCompare(b.libelle, undefined, { numeric: true }); });
    // « Top N » : les N plus fortes valeurs restent (dans l'ordre d'affichage), le reste est regroupé en dernier (ou écarté : autres = false).
    if (dim.top > 0 && items.length > dim.top) {
      var garde = new Set(items.slice().sort(parValeur).slice(0, dim.top));
      var reste = items.filter(function (i) { return !garde.has(i); });
      items = items.filter(function (i) { return garde.has(i); });
      if (dim.autres !== false && reste.length) {
        items.push(finir({ cle: CLE_AUTRES, estAutres: true, libelle: typeof dim.autres === 'string' ? dim.autres : C.T('autres'),
          lignes: reste.reduce(function (a, i) { return a.concat(i.lignes); }, []) }));
      }
    }
    // Mesure dédoublonnée : nombre de clés (ménages…) présentes dans PLUSIEURS cases (catégorie × série). 0 → les valeurs
    // s'additionnent (ex. ménages par taille de ménage) ; > 0 → un même ménage compte dans plusieurs barres ou segments (ex. ménages
    // par nationalité de leurs membres), le total et les parts seraient faux.
    var cu = cleUnique(mesure);
    if (cu != null) {
      var lireK = lecteur(cu), ou = new Map(), n = 0;
      items.forEach(function (it) {
        it.lignes.forEach(function (r) {
          var k = lireK(r); if (estVide(k)) return;
          var sk = S ? serieDe(r) : ''; if (sk == null) return;
          var cel = it.cle + SEP + sk, deja = ou.get(k = String(k));
          if (deja === undefined) ou.set(k, cel); else if (deja !== true && deja !== cel) { ou.set(k, true); n++; }
        });
      });
      items.doublons = n;
    }
    return items;
  }

  // Sankey : une colonne par dimension ; une ligne ne compte que si elle a une valeur retenue à CHAQUE niveau.
  function preparerSankey(lignes, cfg, C) {
    // Poids d'une ligne dans les flux : 1 (nombre de lignes) ou la valeur de la colonne (somme, cellule vide ou illisible = 0).
    // Toute autre mesure est REFUSÉE en amont (bloc : message « sankeyMesure ») : elle ne serait pas appliquée aux flux.
    var m = cfg.mesure || { type: 'compte' }, lireM = lecteur(m.champ);
    var poids = m.type === 'somme' ? function (r) { return num(lireM(r)) || 0; } : function () { return 1; };
    var niv = (cfg.niveaux || []).map(function (dim) {
      var items = agreger(lignes, { dimension: dim }, C), idx = new Map();
      items.forEach(function (it) { it.lignes.forEach(function (r) { idx.set(r, it.cle); }); });
      return { dim: dim, items: items, idx: idx };
    });
    var gardees = (lignes || []).filter(function (r) { return niv.every(function (n) { return n.idx.has(r); }); });
    var colonnes = niv.map(function (n) {
      var comptes = dico();
      gardees.forEach(function (r) { var k = n.idx.get(r); comptes[k] = (comptes[k] || 0) + poids(r); });
      var libelles = dico(), couleurs = dico();
      n.items.forEach(function (it) { libelles[it.cle] = it.libelle; if (it.couleur) couleurs[it.cle] = it.couleur; });
      var ordre = n.items.map(function (it) { return it.cle; }).filter(function (k) { return comptes[k] > 0; });
      // ordre par défaut (valeur décroissante) : celui des lignes RETENUES, « Autres » restant en dernier
      if (!n.dim.ordre && !n.dim.classes) ordre.sort(function (a, b) { return (a === CLE_AUTRES) - (b === CLE_AUTRES) || comptes[b] - comptes[a]; });
      return { ordre: ordre,
        comptes: comptes, libelles: libelles, couleurs: couleurs, couleur: n.dim.couleur };
    });
    var flux = [];
    for (var i = 0; i + 1 < niv.length; i++) {
      var f = dico();
      for (var j = 0; j < gardees.length; j++) {
        var r = gardees[j], k = niv[i].idx.get(r) + SEP + niv[i + 1].idx.get(r);
        f[k] = (f[k] || 0) + poids(r);
      }
      flux.push(f);
    }
    return { colonnes: colonnes, flux: flux, total: gardees.reduce(function (t, r) { return t + poids(r); }, 0), negatif: gardees.some(function (r) { return poids(r) < 0; }) };
  }

  // ── Rendus (items préparés → HTML / SVG) ─────────────────────────────────────
  function htmlVide(o) { return '<div class="sk-vide">' + esc(o.T('aucun')) + '</div>'; }
  // Élément cliquable : bouton au clavier (Tab, Entrée / Espace) ; avec un détail, aria-expanded dit s'il est ouvert (cf. marquer()).
  function attrClic(o, it) { return o.clic ? ' data-sk-cle="' + esc(it.cle) + '" role="button" tabindex="0"' + (o.detail ? ' aria-expanded="false"' : '') : ''; }
  // Même clé, cliquable à la souris seulement (le clavier passe par la légende : un seul arrêt de tabulation par élément).
  function attrClicSouris(o, it) { return o.clic ? ' data-sk-cle="' + esc(it.cle) + '"' : ''; }
  function attrTip(txt) { return ' data-sk-tip="' + esc(txt) + '"'; }
  function couleurDe(it, i, o) { return it.couleur || o.palette[i % o.palette.length]; }
  // Texte d'infobulle d'un élément : « libellé : valeur (part) — série A n / série B n » + lignes de mesures.
  function texteTip(it, total, o) {
    var s = it.libelle + ' : ' + o.fmt(it.valeur) + (o.additif && total && !o.negatifs ? ' (' + pctTxt(it.valeur, total) + ')' : '');
    if (o.series && it.series) s += ' — ' + o.series.map(function (S) { return S.libelle + ' ' + o.fmt(it.series[S.cle] || 0); }).join(' / ');
    return it.info ? s + '\n' + it.info : s;
  }
  function sommeItems(items) { return items.reduce(function (s, i) { return s + (i.valeur || 0); }, 0); }
  function htmlLegende(series, o) {
    return '<div class="sk-legende">' + series.map(function (S, k) {
      return '<span><i style="background:' + esc(S.couleur || o.palette[k % o.palette.length]) + '"></i>' + esc(S.libelle) + '</span>';
    }).join('') + '</div>';
  }

  // Barres horizontales — mode : 'simple' (une couleur), 'empilees' (une portion par série), 'cent' (part du total, en %).
  function htmlBarres(items, o, mode) {
    if (!items.length) return htmlVide(o);
    if (mode === 'simple' && items.some(function (i) { return i.valeur < 0; })) return htmlDivergentes(items, o);
    var tot = sommeItems(items), max = maxListe(items.map(function (i) { return i.valeur || 0; })) || 1;
    var rows = items.map(function (it, k) {
      var segs, val, tip = texteTip(it, tot, o);
      if (mode === 'empilees') {
        segs = o.series.map(function (S, j) {
          return '<div class="sk-barre" style="width:' + ((it.series[S.cle] || 0) / max * 100).toFixed(1) + '%;background:'
            + esc(S.couleur || o.palette[j % o.palette.length]) + ';border-radius:0"></div>';
        }).join('');
        val = o.fmt(it.valeur);
      } else if (mode === 'cent') {
        var pct = tot ? it.valeur / tot * 100 : 0;
        segs = '<div class="sk-barre" style="width:' + pct.toFixed(1) + '%;background:' + esc(couleurDe(it, k, o)) + '"></div>';
        val = pct.toFixed(0) + '%';
        tip = it.libelle + ' : ' + o.fmt(it.valeur) + ' (' + pct.toFixed(1) + '%)' + (it.info ? '\n' + it.info : '');
      } else {
        segs = it.valeur == null ? '' : '<div class="sk-barre" style="width:' + (Math.max(0, it.valeur) / max * 100).toFixed(1) + '%;background:'
          + esc(it.couleur || o.couleur || o.palette[0]) + '"></div>';
        val = o.fmt(it.valeur);   // null → « — »
      }
      return '<div class="sk-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, it) + attrTip(tip) + '>'
        + '<div class="sk-lbl">' + esc(it.libelle) + '</div><div class="sk-piste">' + segs + '</div>'
        + '<div class="sk-val">' + esc(val) + '</div></div>';
    }).join('');
    return (mode === 'empilees' && o.legende !== false ? htmlLegende(o.series, o) : '') + rows;
  }

  // Barres divergentes (barres simples avec au moins une valeur négative) : axe zéro placé selon l'étendue (plus grand négatif à
  // gauche, plus grand positif à droite), barre négative à gauche de l'axe dans la couleur « negatif », pas de pourcentage du total.
  function htmlDivergentes(items, o) {
    var neg = 0, pos = 0;
    items.forEach(function (i) { var v = i.valeur; if (v != null && v < neg) neg = v; if (v != null && v > pos) pos = v; });
    var etendue = (pos - neg) || 1, zero = -neg / etendue * 100;
    var oN = Object.assign({}, o, { negatifs: true });
    return '<div class="sk-divergentes">' + items.map(function (it) {
      var v = it.valeur, l = v == null ? 0 : Math.abs(v) / etendue * 100, gauche = v < 0 ? zero - l : zero;   // null : pas de barre, « — »
      var coul = v < 0 ? (o.couleurNegative || 'var(--sk-negatif)') : (it.couleur || o.couleur || o.palette[0]);
      return '<div class="sk-ligne' + (v < 0 ? ' sk-neg' : '') + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, it) + attrTip(texteTip(it, 0, oN)) + '>'
        + '<div class="sk-lbl">' + esc(it.libelle) + '</div><div class="sk-piste sk-piste-div">'
        + '<div class="sk-zero" style="left:' + zero.toFixed(1) + '%"></div>'
        + (v == null ? '' : '<div class="sk-barre" style="left:' + gauche.toFixed(1) + '%;width:' + l.toFixed(1) + '%;background:' + esc(coul) + '"></div>') + '</div>'
        + '<div class="sk-val">' + esc(o.fmt(v)) + '</div></div>';
    }).join('') + '</div>';
  }

  // Pyramide : deux séries dos à dos (1re à gauche, 2e à droite), de la dernière classe (haut) à la première (bas).
  function htmlPyramide(items, o) {
    var S = o.series || [];
    if (S.length < 2 || !items.length) return htmlVide(o);
    var G = S[0], D = S[1], cg = G.couleur || o.palette[0], cd = D.couleur || o.palette[4 % o.palette.length];
    var v = function (it, s) { return (it.series && it.series[s.cle]) || 0; };
    var max = maxListe(items.map(function (d) { return Math.max(v(d, G), v(d, D)); })) || 1;
    var totG = items.reduce(function (s, d) { return s + v(d, G); }, 0), totD = items.reduce(function (s, d) { return s + v(d, D); }, 0);
    var mot = function (s, n) { return typeof s.unite === 'function' ? s.unite(n) : s.libelle; };
    var tete = function (s, n) { return typeof s.entete === 'function' ? s.entete(n, o.fmt(n)) : s.libelle + ' : ' + o.fmt(n); };
    var rows = items.slice().reverse().map(function (d) {
      var g = v(d, G), dr = v(d, D);
      // Infobulle de la LIGNE (toucher hors des barres, focus clavier) : les chiffres de la tranche, puis l'indice (« Cliquer : … »).
      var tipLigne = d.libelle + ' : ' + o.fmt(g) + ' ' + mot(G, g) + ' · ' + o.fmt(dr) + ' ' + mot(D, dr) + ' (' + pctTxt(g + dr, totG + totD) + ')'
        + (d.info ? '\n' + d.info : '') + '\n' + o.indice;
      return '<div class="sk-pyr-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, d) + (o.indice ? attrTip(tipLigne) : '') + '>'
        + '<div class="sk-pyr-g"><span class="sk-pyr-n" style="text-align:right">' + (g ? esc(o.fmt(g)) : '') + '</span>'
        + '<div class="sk-pyr-barre" style="width:' + (g / max * 100).toFixed(1) + '%;background:' + esc(cg) + '"'
        + attrTip(d.libelle + ' : ' + o.fmt(g) + ' ' + mot(G, g) + ' (' + pctTxt(g, totG + totD) + ')') + '></div></div>'
        + '<div class="sk-pyr-lbl"' + (o.indice ? '' : attrTip(texteTip(d, totG + totD, o))) + '>' + esc(d.libelle) + '</div>'
        + '<div class="sk-pyr-d"><div class="sk-pyr-barre" style="width:' + (dr / max * 100).toFixed(1) + '%;background:' + esc(cd) + '"'
        + attrTip(d.libelle + ' : ' + o.fmt(dr) + ' ' + mot(D, dr) + ' (' + pctTxt(dr, totG + totD) + ')') + '></div>'
        + '<span class="sk-pyr-n">' + (dr ? esc(o.fmt(dr)) : '') + '</span></div></div>';
    }).join('');
    return '<div class="sk-pyramide"><div class="sk-pyr-tete"><span style="color:' + esc(cg) + '">' + esc(tete(G, totG)) + '</span>'
      + '<span style="color:' + esc(cd) + '">' + esc(tete(D, totD)) + '</span></div>' + rows + '</div>';
  }

  // Anneau SVG : total au centre + légende (un clic sur un segment ou sa ligne de légende ouvre le détail).
  function htmlDonut(items, o) {
    var data = items.filter(function (i) { return i.valeur > 0; }), total = sommeItems(data);
    if (!total) return htmlVide(o);
    var cum = 0, segs = '', leg = '';
    data.forEach(function (it, k) {
      var pct = it.valeur / total * 100, col = couleurDe(it, k, o);
      var tip = it.libelle + ' : ' + o.fmt(it.valeur) + ' (' + pct.toFixed(0) + '%)' + (it.info ? '\n' + it.info : '');
      segs += '<circle cx="21" cy="21" r="15.915" fill="none" stroke="' + esc(col) + '" stroke-width="6"' + (o.clic ? ' class="sk-clic"' : '')
        + ' stroke-dasharray="' + pct.toFixed(2) + ' ' + (100 - pct).toFixed(2) + '" stroke-dashoffset="' + (25 - cum).toFixed(2) + '"'
        + attrClicSouris(o, it) + attrTip(tip) + '></circle>';
      leg += '<div class="sk-leg-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, it) + attrTip(tip) + '>'
        + '<i style="background:' + esc(col) + '"></i>' + esc(it.libelle) + ' — <b>' + esc(o.fmt(it.valeur)) + '</b> (' + pct.toFixed(0) + '%)</div>';
      cum += pct;
    });
    return '<div class="sk-donut"><svg viewBox="0 0 42 42" role="img" aria-label="' + esc(o.T('ariaDonut', { n: o.fmt(total) })) + '">' + segs
      + '<text x="21" y="20" text-anchor="middle" font-size="' + (String(o.fmt(total)).length > 5 ? 4.2 : 6) + '" font-weight="bold" fill="currentColor">' + esc(o.fmt(total)) + '</text>'
      + '<text x="21" y="26" text-anchor="middle" font-size="2.6" class="sk-svg-2">' + esc(o.unite || o.T('total')) + '</text></svg>'
      + '<div class="sk-leg">' + leg + '</div></div>';
  }

  // Treemap « squarified » (algorithme d'origine) : rectangles {x, y, w, h, d} dans un cadre W × H.
  function squarify(data, W, H) {
    var somme = data.reduce(function (s, d) { return s + d.valeur; }, 0);
    var rects = [], x = 0, y = 0, w = W, h = H, i = 0;
    var aire = function (v) { return v / somme * (W * H); };
    while (i < data.length) {
      var libre = Math.min(w, h), row = [], best = Infinity, rowSum = 0, j = i;
      while (j < data.length) {
        var test = row.concat(data[j]), ts = rowSum + data[j].valeur;
        var areas = test.map(function (d) { return aire(d.valeur); });
        var max = maxListe(areas), min = minListe(areas);
        var s2 = ts ? aire(ts) : 0;
        var ratio = Math.max((libre * libre * max) / (s2 * s2 || 1), (s2 * s2) / (libre * libre * min || 1));
        if (ratio <= best) { best = ratio; row = test; rowSum = ts; j++; } else break;
      }
      var cote = aire(rowSum) / libre, off = 0, horizontal = (w >= h);
      for (var k = 0; k < row.length; k++) {
        var len = aire(row[k].valeur) / cote;
        if (horizontal) rects.push({ x: x, y: y + off, w: cote, h: len, d: row[k] });
        else rects.push({ x: x + off, y: y, w: len, h: cote, d: row[k] });
        off += len;
      }
      if (horizontal) { x += cote; w -= cote; } else { y += cote; h -= cote; }
      i = j;
    }
    return rects;
  }
  function htmlTreemap(items, o) {
    var data = items.filter(function (i) { return i.valeur > 0; }).sort(function (a, b) { return b.valeur - a.valeur; });
    if (!data.length) return htmlVide(o);
    var e = o.echelle || 1, W = 100, H = (o.ratio || 56) * e, total = sommeItems(data);
    var svg = squarify(data, W, H).map(function (r) {
      var col = couleurDe(r.d, data.indexOf(r.d), o), ink = encreSur(col);
      var inkStroke = ink === '#fff' ? 'rgba(0,0,0,0.25)' : 'rgba(255,255,255,0.5)';
      var cx = (r.x + r.w / 2).toFixed(2), cy = r.y + r.h / 2;
      var name = String(r.d.libelle), num2 = String(o.fmt(r.d.valeur)), txt;
      // police adaptée à la tuile ; largeur de texte estimée ≈ 0,5·fs·nbCar
      var fs = Math.max(1.1 * e, Math.min(2.1 * e, Math.min(r.h * 0.3, r.w * 1.4 / Math.max(name.length, 4))));
      if ((name.length * fs * 0.5) <= r.w * 0.92 && r.h >= fs * 2.3) {   // nom + valeur (2 lignes)
        txt = '<text x="' + cx + '" y="' + (cy - fs * 0.45).toFixed(2) + '" text-anchor="middle" dominant-baseline="middle" fill="' + ink + '" font-size="' + fs.toFixed(2) + '">' + esc(name) + '</text>'
          + '<text x="' + cx + '" y="' + (cy + fs * 0.75).toFixed(2) + '" text-anchor="middle" dominant-baseline="middle" fill="' + ink + '" font-size="' + (fs * 0.85).toFixed(2) + '" opacity="0.9">(' + esc(num2) + ')</text>';
      } else {   // tuile trop petite : au moins la valeur (léger débordement accepté)
        var fsv = Math.max(1, Math.min(fs, r.w * 1.7 / num2.length));
        txt = '<text x="' + cx + '" y="' + cy.toFixed(2) + '" text-anchor="middle" dominant-baseline="middle" fill="' + ink + '" font-size="' + fsv.toFixed(2) + '" style="paint-order:stroke" stroke="' + inkStroke + '" stroke-width="0.15">' + esc(num2) + '</text>';
      }
      var tip = texteTip(r.d, total, o);
      return '<g' + (o.clic ? ' class="sk-clic"' : '') + attrClic(o, r.d) + attrTip(tip) + ' aria-label="' + esc(tip) + '">'
        + '<rect x="' + r.x.toFixed(2) + '" y="' + r.y.toFixed(2) + '" width="' + r.w.toFixed(2) + '" height="' + r.h.toFixed(2) + '" fill="' + esc(col) + '" class="sk-tuile"/>' + txt + '</g>';
    }).join('');
    // Tuiles cliquables : role="group" (sous role="img", les boutons seraient invisibles des lecteurs d'écran).
    return '<svg class="sk-svg" viewBox="0 0 ' + W + ' ' + H + '" role="' + (o.clic ? 'group' : 'img') + '" aria-label="' + esc(o.T('ariaTreemap')) + '">' + svg + '</svg>';
  }

  // Sankey à N colonnes : nœuds empilés proportionnels, rubans de Bézier qui
  // consomment la hauteur de chaque nœud au fur et à mesure ; un ruban prend la couleur de son nœud de départ.
  function htmlSankey(d, o) {
    var cols = (d && d.colonnes) || [];
    if (cols.length < 2 || !cols[0].ordre.length) return htmlVide(o);
    var e = o.echelle || 1, f = Math.min(1, e), W = 100, H = (o.hauteur || 55) * e, GAP = 1.4 * f, NW = 3.2 * f, n = cols.length, FS = 2.1 * e;
    var colX = cols.map(function (c, i) { return 2 + i * (W - 4 - NW) / (n - 1); });
    var pos = cols.map(function (c) {
      var tot = c.ordre.reduce(function (s, k) { return s + c.comptes[k]; }, 0) || 1;
      var usable = H - (c.ordre.length - 1) * GAP, y = 0, p = dico();
      c.ordre.forEach(function (k) { var hh = c.comptes[k] / tot * usable; p[k] = { y: y, h: hh, count: c.comptes[k] }; y += hh + GAP; });
      return { p: p, tot: tot };
    });
    var coul = function (c, k, i) { return c.couleurs[k] || c.couleur || o.palette[i % o.palette.length]; };
    var flows = '';
    for (var i = 0; i + 1 < n; i++) {
      var A = cols[i], B = cols[i + 1], pa = pos[i].p, pb = pos[i + 1].p, usedA = dico(), usedB = dico();
      for (var a = 0; a < A.ordre.length; a++) {
        for (var b = 0; b < B.ordre.length; b++) {
          var ka = A.ordre[a], kb = B.ordre[b], v = d.flux[i][ka + SEP + kb];
          if (!v) continue;
          var ht = v / (pa[ka].count || 1) * pa[ka].h, y1 = pa[ka].y + (usedA[ka] || 0); usedA[ka] = (usedA[ka] || 0) + ht;
          var ht2 = v / (pb[kb].count || 1) * pb[kb].h, y2 = pb[kb].y + (usedB[kb] || 0); usedB[kb] = (usedB[kb] || 0) + ht2;
          var x1 = colX[i] + NW, x2 = colX[i + 1], xm = (x1 + x2) / 2;
          flows += '<path d="M' + x1 + ',' + y1 + ' C' + xm + ',' + y1 + ' ' + xm + ',' + y2 + ' ' + x2 + ',' + y2 + ' L' + x2 + ',' + (y2 + ht)
            + ' C' + xm + ',' + (y2 + ht) + ' ' + xm + ',' + (y1 + ht) + ' ' + x1 + ',' + (y1 + ht) + ' Z" fill="' + esc(coul(A, ka, a)) + '" fill-opacity="0.35"'
            + (o.infobulleRubans === false ? '' : attrTip(A.libelles[ka] + ' → ' + B.libelles[kb] + ' : ' + o.fmt(v) + ' (' + pctTxt(v, pos[i].tot) + ')')) + '/>';
        }
      }
    }
    var noeuds = cols.map(function (c, i) {
      // libellé à droite du nœud (dernière colonne : à gauche), avec un halo ; libelles: 'classique' = colonnes centrales centrées sur le nœud, sans halo
      var classique = o.libelles === 'classique';
      var ancre = i === n - 1 ? 'end' : (i === 0 || !classique ? 'start' : 'middle'), x = colX[i];
      var tx = ancre === 'end' ? x - 0.6 : (ancre === 'start' ? x + NW + 0.6 : x + NW / 2);
      return c.ordre.map(function (k, j) {
        var p = pos[i].p[k], tip = c.libelles[k] + ' : ' + o.fmt(p.count) + ' (' + pctTxt(p.count, pos[i].tot) + ')';
        return '<rect x="' + x.toFixed(2) + '" y="' + p.y.toFixed(2) + '" width="' + NW + '" height="' + Math.max(0.4, p.h).toFixed(2) + '" fill="' + esc(coul(c, k, j)) + '"'
          + attrTip(tip) + ' aria-label="' + esc(tip) + '"></rect>'
          + '<text x="' + tx.toFixed(2) + '" y="' + (p.y + p.h / 2).toFixed(2) + '" text-anchor="' + ancre + '" dominant-baseline="middle" font-size="' + FS.toFixed(2) + '" fill="currentColor"' + (classique ? '' : ' class="sk-sankey-txt"')
          + attrTip(tip) + '>' + esc(c.libelles[k]) + '</text>';
      }).join('');
    }).join('');
    return '<svg class="sk-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.T('ariaSankey')) + '">' + flows + noeuds + '</svg>';
  }

  // ── Graphiques à AXES : lignes, aires, barres + ligne (« combine »), nuage de points ───────────────────────────────────
  // Repère en pixels (viewBox = largeur réelle du bloc) : texte net et lisible quelle que soit la taille. Axe des y « arrondi »
  // (pas de 1, 2 ou 5 × 10ⁿ) qui contient toujours 0 pour des barres ou des aires ; valeurs négatives sous l'axe zéro.
  var AXES = { lignes: 1, aires: 1, combine: 1, nuage: 1 };
  function pasRond(brut) {
    var p = Math.pow(10, Math.floor(Math.log10(brut || 1)));
    return [1, 2, 2.5, 5, 10].map(function (m) { return m * p; }).find(function (x) { return x >= brut; }) || 10 * p;
  }
  function echelleY(min, max, avecZero, n) {
    if (avecZero) { min = Math.min(0, min); max = Math.max(0, max); }
    if (min === max) { min -= 1; max += 1; }
    var pas = pasRond((max - min) / (n || 5)), lo = Math.floor(min / pas) * pas, hi = Math.ceil(max / pas) * pas, ticks = [];
    for (var v = lo, k = 0; v <= hi + pas / 2 && k < 50; k++, v = lo + k * pas) ticks.push(Number(v.toFixed(10)));
    return { min: lo, max: hi, ticks: ticks };
  }
  // Données des graphiques à axes : catégories de l'axe x (dimension, triées par clé : mois, années, tranches…) et, par catégorie,
  // la mesure — par série (une courbe ou une couche par valeur de série ; valeur absente = trou, jamais 0) et la mesure de la ligne
  // d'un « combine ». Le nuage, lui, garde les lignes : un point par ligne (x, y numériques).
  function preparerAxes(lignes, cfg, C) {
    var dim = Object.assign({ ordre: cfg.dimension && cfg.dimension.classes ? 'classes' : 'cle' }, cfg.dimension || {});
    var items = agreger(lignes, { dimension: dim, mesure: cfg.mesure, infobulle: cfg.infobulle }, C);
    var S = listeSeries(cfg.series), lireS = S ? lecteur(cfg.series.champ) : null;
    items.forEach(function (it) {
      if (S) {
        it.series = dico();
        S.forEach(function (s) { it.series[s.cle] = calculer(it.lignes.filter(function (r) { return String(lireS(r)) === s.cle; }), cfg.mesure); });
      }
      if (cfg.type === 'combine') it.valeur2 = calculer(it.lignes, cfg.mesureLigne || { type: 'compte' });
    });
    return items;
  }
  function preparerNuage(lignes, cfg, C) {
    var lx = lecteur((cfg.x || {}).champ), ly = lecteur((cfg.y || {}).champ), dim = cfg.dimension, lg = dim ? lecteur(dim.champ) : null;
    var pts = [];
    (lignes || []).forEach(function (r) {
      var x = num(lx(r)), y = num(ly(r)); if (x == null || y == null) return;
      var g = lg ? lg(r) : ''; pts.push({ x: x, y: y, g: estVide(g) ? '' : String(g), r: r });
    });
    var total = pts.length, max = cfg.maxPoints || 4000;
    if (pts.length > max) { var pas = pts.length / max, ech = []; for (var i = 0; i < max; i++) ech.push(pts[Math.floor(i * pas)]); pts = ech; }   // échantillon régulier
    var groupes = [];
    pts.forEach(function (p) { if (groupes.indexOf(p.g) < 0) groupes.push(p.g); });
    groupes.sort(function (a, b) { return a.localeCompare(b, undefined, { numeric: true }); });
    var lib = function (g) { var l = dim && typeof dim.libelle === 'function' ? dim.libelle(g) : null; return estVide(l) ? (g === '' ? C.T('vide') : g) : String(l); };
    return { points: pts, total: total, groupes: groupes.map(function (g, k) {
      return { cle: g, libelle: lib(g), couleur: dim && propre(dim.couleurs, g) ? dim.couleurs[g] : C.palette[k % C.palette.length] };
    }) };
  }
  function txtX(x, y, t, ancre, cls) { return '<text x="' + x.toFixed(1) + '" y="' + y.toFixed(1) + '" text-anchor="' + ancre + '" class="' + (cls || 'sk-axe-txt') + '">' + esc(t) + '</text>'; }
  // Cadre commun : marges, grille horizontale et graduations de l'axe des y (gauche ; droite pour la ligne d'un combine).
  function cadre(o, eG, eD, marges) {
    var W = Math.max(240, Math.round(o.largeur || 520)), H = o.hauteur || Math.round(Math.max(190, Math.min(320, W * 0.55)));
    var fmtA = function (v) { var s = o.fmt(v); return s.length > 9 ? String(Math.round(v)) : s; };
    var lg = Math.max.apply(null, eG.ticks.map(function (t) { return fmtA(t).length; })), ld = eD ? Math.max.apply(null, eD.ticks.map(function (t) { return fmtA(t).length; })) : 0;
    var m = { g: 10 + lg * 6.5, d: eD ? 10 + ld * 6.5 : 12, h: (marges || {}).h || 10, b: (marges || {}).b || 26 };
    var r = { W: W, H: H, x0: m.g, x1: W - m.d, y0: H - m.b, y1: m.h, fmtA: fmtA };
    r.y = function (v) { return r.y0 - (v - eG.min) / (eG.max - eG.min) * (r.y0 - r.y1); };
    r.yD = eD ? function (v) { return r.y0 - (v - eD.min) / (eD.max - eD.min) * (r.y0 - r.y1); } : null;
    var s = '';
    eG.ticks.forEach(function (t) { var y = r.y(t); s += '<line x1="' + r.x0 + '" x2="' + r.x1 + '" y1="' + y.toFixed(1) + '" y2="' + y.toFixed(1) + '" class="' + (t === 0 ? 'sk-axe-zero' : 'sk-grille') + '"/>'
      + txtX(r.x0 - 5, y + 3.5, fmtA(t), 'end'); });
    if (eD) eD.ticks.forEach(function (t) { s += txtX(r.x1 + 5, r.yD(t) + 3.5, fmtA(t), 'start', 'sk-axe-txt sk-axe-droit'); });
    r.svg = s;
    return r;
  }
  // Libellés de l'axe x : un sur k pour qu'ils ne se chevauchent pas (≈ 7 px par caractère).
  function axeX(items, r, xc) {
    var larg = (r.x1 - r.x0) / Math.max(1, items.length), lmax = Math.max.apply(null, items.map(function (i) { return String(i.libelle).length; })) * 6.2 + 8;
    var k = Math.max(1, Math.ceil(lmax / larg)), s = '';
    items.forEach(function (it, i) { if (i % k === 0) s += txtX(xc(i), r.y0 + 16, it.libelle, 'middle'); });
    return s;
  }
  // Colonnes cliquables (détail au clic) et infobulle d'une catégorie : une bande invisible par catégorie, sur toute la hauteur.
  function bandes(items, r, xc, larg, o, tip) {
    return items.map(function (it, i) {
      return '<rect x="' + (xc(i) - larg / 2).toFixed(1) + '" y="' + r.y1 + '" width="' + larg.toFixed(1) + '" height="' + (r.y0 - r.y1).toFixed(1) + '" class="sk-bande' + (o.clic ? ' sk-clic' : '') + '"'
        + attrClic(o, it) + attrTip(tip(it)) + (o.clic ? ' aria-label="' + esc(tip(it).split('\n')[0]) + '"' : '') + '/>';
    }).join('');
  }
  function chemin(pts) { var d = '', ouvert = false; pts.forEach(function (p) { if (!p) { ouvert = false; return; } d += (ouvert ? 'L' : 'M') + p[0].toFixed(1) + ' ' + p[1].toFixed(1); ouvert = true; }); return d; }
  function svgAxes(r, corps, aria) { return '<svg class="sk-svg sk-axes" viewBox="0 0 ' + r.W + ' ' + r.H + '" role="' + (aria.clic ? 'group' : 'img') + '" aria-label="' + esc(aria.label) + '">' + r.svg + corps + '</svg>'; }

  // Lignes (une courbe par série) et aires (une couche ; empilées avec des séries).
  function htmlCourbes(items, o, aires) {
    if (!items.length) return htmlVide(o);
    var S = o.series, empile = aires && S;
    var val = function (it, s) { return s ? it.series[s.cle] : it.valeur; };
    var cumul = items.map(function () { return 0; }), couches = (S || [null]).map(function (s) {
      return items.map(function (it, i) { var v = val(it, s); if (v == null) return empile ? [cumul[i], cumul[i]] : null; var b = empile ? cumul[i] : 0; if (empile) cumul[i] += v; return [b, empile ? cumul[i] : v]; });
    });
    // Bornes de l'axe : les valeurs tracées ; la base (0 ou couche du dessous) ne compte que pour des aires — des lignes de 11 à 15 %
    // gardent un axe resserré au lieu d'être écrasées en haut d'un axe 0 – 15.
    var tout = []; couches.forEach(function (c) { c.forEach(function (p) { if (p) { tout.push(p[1]); if (aires) tout.push(p[0]); } }); });
    if (!tout.length) return htmlVide(o);
    var eG = echelleY(minListe(tout), maxListe(tout), aires, 5), r = cadre(o, eG, null);
    var n = items.length, larg = (r.x1 - r.x0) / n, xc = function (i) { return r.x0 + larg * (i + 0.5); };
    var coul = function (k) { return S ? (S[k].couleur || o.palette[k % o.palette.length]) : (o.couleur || o.palette[0]); };
    var corps = '';
    couches.forEach(function (c, k) {
      var haut = c.map(function (p, i) { return p ? [xc(i), r.y(p[1])] : null; });
      if (aires) {   // aire : bord haut puis bord bas (axe zéro ou couche du dessous) en sens inverse, par tronçon sans trou
        var tron = [], cour = [];
        c.forEach(function (p, i) { if (p) cour.push(i); else if (cour.length) { tron.push(cour); cour = []; } }); if (cour.length) tron.push(cour);
        tron.forEach(function (t) {
          var d = chemin(t.map(function (i) { return [xc(i), r.y(c[i][1])]; })) + t.slice().reverse().map(function (i) { return 'L' + xc(i).toFixed(1) + ' ' + r.y(empile ? c[i][0] : 0).toFixed(1); }).join('') + 'Z';
          corps += '<path d="' + d + '" fill="' + esc(coul(k)) + '" fill-opacity="' + (empile ? 0.85 : 0.3) + '" stroke="none"/>';
        });
      }
      corps += '<path d="' + chemin(haut) + '" fill="none" stroke="' + esc(coul(k)) + '" stroke-width="2" stroke-linejoin="round"/>';
      if (!aires || n <= 40) haut.forEach(function (p) { if (p) corps += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="' + (n > 40 ? 1.5 : 2.8) + '" fill="' + esc(coul(k)) + '"/>'; });
    });
    var tip = function (it) {
      var s = it.libelle + (S ? '' : ' : ' + o.fmt(it.valeur));
      if (S) s += S.map(function (se) { return '\n' + se.libelle + ' : ' + o.fmt(it.series[se.cle]); }).join('') + (empile ? '\n' + o.T('total') + ' : ' + o.fmt(S.reduce(function (t, se) { return t + (it.series[se.cle] || 0); }, 0)) : '');
      return it.info ? s + '\n' + it.info : s;
    };
    return (S && o.legende !== false ? htmlLegende(S, o) : '')
      + svgAxes(r, corps + axeX(items, r, xc) + bandes(items, r, xc, larg, o, tip), { clic: o.clic, label: o.T(aires ? 'ariaAires' : 'ariaLignes') });
  }

  // Barres + ligne : barres de la mesure (axe de gauche, depuis zéro, négatives comprises) et ligne d'une 2ᵉ mesure (axe de droite).
  function htmlCombine(items, o) {
    if (!items.length) return htmlVide(o);
    var vb = items.map(function (i) { return i.valeur; }).filter(function (v) { return v != null; }).concat([0]);
    var vl = items.map(function (i) { return i.valeur2; }).filter(function (v) { return v != null; });
    var eG = echelleY(minListe(vb), maxListe(vb), true, 5), eD = vl.length ? echelleY(minListe(vl), maxListe(vl), false, eG.ticks.length - 1) : null;
    var r = cadre(o, eG, eD), n = items.length, larg = (r.x1 - r.x0) / n, xc = function (i) { return r.x0 + larg * (i + 0.5); };
    var cb = o.couleur || o.palette[0], cl = o.couleurLigne || o.palette[2 % o.palette.length], z = r.y(0), corps = '';
    items.forEach(function (it, i) {
      if (it.valeur == null) return;
      var y = r.y(it.valeur), bw = Math.max(2, larg * 0.62);
      corps += '<rect x="' + (xc(i) - bw / 2).toFixed(1) + '" y="' + Math.min(y, z).toFixed(1) + '" width="' + bw.toFixed(1) + '" height="' + Math.max(0.5, Math.abs(z - y)).toFixed(1) + '" rx="2" fill="'
        + esc(it.valeur < 0 ? (o.couleurNegative || 'var(--sk-negatif)') : cb) + '"/>';
    });
    if (eD) {
      var pts = items.map(function (it, i) { return it.valeur2 == null ? null : [xc(i), r.yD(it.valeur2)]; });
      corps += '<path d="' + chemin(pts) + '" fill="none" stroke="' + esc(cl) + '" stroke-width="2.2" stroke-linejoin="round"/>';
      pts.forEach(function (p) { if (p) corps += '<circle cx="' + p[0].toFixed(1) + '" cy="' + p[1].toFixed(1) + '" r="2.8" fill="' + esc(cl) + '"/>'; });
    }
    var fL = o.fmtLigne || o.fmt;
    var tip = function (it) { return it.libelle + '\n' + o.libBarres + ' : ' + o.fmt(it.valeur) + '\n' + o.libLigne + ' : ' + fL(it.valeur2) + (it.info ? '\n' + it.info : ''); };
    return htmlLegende([{ libelle: o.libBarres, couleur: cb }, { libelle: o.libLigne, couleur: cl }], o)
      + svgAxes(r, corps + axeX(items, r, xc) + bandes(items, r, xc, larg, o, tip), { clic: o.clic, label: o.T('ariaCombine') });
  }

  // Nuage de points : x et y numériques ligne par ligne, couleur par catégorie (dimension, facultative) ; au-delà de maxPoints,
  // échantillon régulier, signalé sous le graphique.
  function htmlNuage(d, o) {
    var pts = d.points; if (!pts.length) return htmlVide(o);
    var ex = echelleY(minListe(pts.map(function (p) { return p.x; })), maxListe(pts.map(function (p) { return p.x; })), false, 6);
    var eY = echelleY(minListe(pts.map(function (p) { return p.y; })), maxListe(pts.map(function (p) { return p.y; })), false, 5);
    var r = cadre(o, eY, null, { h: 22, b: 40 }), X = function (v) { return r.x0 + (v - ex.min) / (ex.max - ex.min) * (r.x1 - r.x0); };
    var coul = {}; d.groupes.forEach(function (g) { coul[g.cle] = g.couleur; });
    var lib = {}; d.groupes.forEach(function (g) { lib[g.cle] = g.libelle; });
    var s = ex.ticks.map(function (t) { return '<line x1="' + X(t).toFixed(1) + '" x2="' + X(t).toFixed(1) + '" y1="' + r.y1 + '" y2="' + r.y0 + '" class="' + (t === 0 ? 'sk-axe-zero' : 'sk-grille') + '"/>'
      + txtX(X(t), r.y0 + 16, r.fmtA(t), 'middle'); }).join('');
    var rp = pts.length > 1500 ? 1.8 : 3;
    pts.forEach(function (p) {
      s += '<circle cx="' + X(p.x).toFixed(1) + '" cy="' + r.y(p.y).toFixed(1) + '" r="' + rp + '" fill="' + esc(coul[p.g]) + '" fill-opacity="0.75"'
        + (pts.length <= 1500 ? attrTip((p.g !== '' ? lib[p.g] + '\n' : '') + o.libX + ' : ' + o.fmt(p.x) + '\n' + o.libY + ' : ' + o.fmt(p.y)) : '') + '/>';
    });
    s += txtX(r.x1, r.y0 + 33, o.libX + ' →', 'end', 'sk-axe-titre') + txtX(r.x0, r.y1 - 9, '↑ ' + o.libY, 'start', 'sk-axe-titre');   // titres hors de la zone des points
    return (d.groupes.length > 1 && o.legende !== false ? htmlLegende(d.groupes, o) : '')
      + svgAxes(r, s, { clic: false, label: o.T('ariaNuage') })
      + (d.total > pts.length ? '<p class="sk-note">' + esc(o.T('echantillon').replace('{n}', o.fmt(pts.length)).replace('{total}', o.fmt(d.total))) + '</p>' : '');
  }

  var MODES_BARRES = { 'barres': 'simple', 'barres-empilees': 'empilees', 'barres100': 'cent' };
  function rendre(type, items, o) {
    if (MODES_BARRES[type]) return htmlBarres(items, o, MODES_BARRES[type]);
    if (type === 'donut') return htmlDonut(items, o);
    if (type === 'pyramide') return htmlPyramide(items, o);
    if (type === 'treemap') return htmlTreemap(items, o);
    if (type === 'sankey') return htmlSankey(items, o);
    if (type === 'lignes') return htmlCourbes(items, o, false);
    if (type === 'aires') return htmlCourbes(items, o, true);
    if (type === 'combine') return htmlCombine(items, o);
    return htmlVide(o);
  }
  // Options de rendu à partir d'une configuration (bloc) ou d'options directes (dessiner).
  function libMesure(m) { return (m.type || 'compte') + (typeof m.champ === 'string' ? ' ' + m.champ : ''); }
  function optionsRendu(cfg, C, el) {
    var m = cfg.mesure || {}, l = el ? el.clientWidth : 0;
    // Treemap et Sankey sont dessinés dans un repère de 100 de large : à l'échelle 1, texte et hauteur sont réglés pour un bloc
    // d'environ 520 px. Bloc plus étroit (téléphone) → plus haut, texte plus grand ; bloc plus large → plus plat. adaptatif: false = échelle 1.
    var echelle = cfg.adaptatif !== false && l > 0 ? Math.max(0.45, Math.min(1.45, 520 / l)) : 1;
    return { T: C.T, fmt: C.fmt, palette: C.palette, couleur: cfg.couleur, couleurNegative: cfg.couleurNegative, legende: cfg.legende, ratio: cfg.ratio, hauteur: cfg.hauteur, indice: cfg.indice, libelles: cfg.libelles, infobulleRubans: cfg.infobulleRubans,
      series: listeSeries(cfg.series), additif: additive(m),
      unite: typeof m.unite === 'string' ? m.unite : '', clic: !!(cfg.detail || cfg.auClic || cfg.clic), detail: !!cfg.detail,
      echelle: echelle, largeur: l,
      // graphiques à axes : couleur et libellé de la ligne d'un « combine », libellés des axes d'un nuage
      couleurLigne: cfg.couleurLigne, fmtLigne: typeof cfg.formatLigne === 'function' ? cfg.formatLigne : null,
      libBarres: cfg.libelleBarres || libMesure(m), libLigne: cfg.libelleLigne || libMesure(cfg.mesureLigne || {}),
      libX: (cfg.x || {}).libelle || (cfg.x || {}).champ || 'x', libY: (cfg.y || {}).libelle || (cfg.y || {}).champ || 'y' };
  }
  function elem(el) { return typeof el === 'string' ? (doc && doc.getElementById(el)) : el; }

  // Primitive : items déjà préparés (le calcul reste chez l'appelant) → graphique dans `el`.
  function dessiner(el, type, items, options) {
    el = elem(el); if (!el) return;
    options = options || {};
    el.classList.add('sk-bloc');
    el.innerHTML = rendre(type, items, optionsRendu(options, contexte(options), el));
    infobulle.attacher(el);
  }

  // ── Infobulle (souris : près du pointeur ; toucher : lue 4 s ; focus clavier) ─
  var bulle = null, minuteur = 0, zones = [], ecoute = false;
  function laBulle() {
    if (!bulle) {
      bulle = doc.createElement('div');
      bulle.id = 'skTip'; bulle.setAttribute('role', 'status'); bulle.setAttribute('aria-live', 'polite');
      doc.documentElement.appendChild(bulle);   // hors d'un <body> éventuellement zoomé : positions = celles du pointeur
    }
    return bulle;
  }
  function porteur(cible) {
    if (!cible || !cible.closest || cible.closest('button')) return null;
    var p = cible.closest('[data-sk-tip]');
    return p && zones.some(function (z) { return z.isConnected && z.contains(p); }) ? p : null;
  }
  function montrer(texte, x, y, annoncer) {
    var b = laBulle();
    b.setAttribute('aria-hidden', annoncer ? 'false' : 'true');   // survol de souris : pas d'annonce à chaque mouvement
    b.textContent = texte; b.classList.add('sk-montre');
    var r = b.getBoundingClientRect(), m = 8, gx = x + 14, gy = y + 18;
    if (gx + r.width > root.innerWidth - m) gx = Math.max(m, x - r.width - 14);
    if (gy + r.height > root.innerHeight - m) gy = Math.max(m, y - r.height - 14);
    b.style.left = Math.round(gx) + 'px'; b.style.top = Math.round(gy) + 'px';
  }
  function cacher() { clearTimeout(minuteur); if (bulle) bulle.classList.remove('sk-montre'); }
  function ecouter() {
    if (ecoute || !doc) return;
    ecoute = true;
    doc.addEventListener('pointermove', function (e) {
      if (e.pointerType !== 'mouse') return;
      var p = porteur(e.target);
      if (p) montrer(p.getAttribute('data-sk-tip'), e.clientX, e.clientY, false); else cacher();
    }, { passive: true });
    doc.addEventListener('pointerup', function (e) {
      if (e.pointerType === 'mouse') return;   // doigt / stylet : pas de survol → lecture au toucher
      var p = porteur(e.target);
      if (!p) { cacher(); return; }
      montrer(p.getAttribute('data-sk-tip'), e.clientX, e.clientY, true);
      clearTimeout(minuteur); minuteur = setTimeout(cacher, 4000);
    });
    doc.addEventListener('focusin', function (e) {
      var p = porteur(e.target);
      if (!p) return;   // un focus ailleurs (ex. celui qui suit un toucher) ne referme pas la bulle qu'on vient d'ouvrir
      var r = p.getBoundingClientRect(); montrer(p.getAttribute('data-sk-tip'), r.left + Math.min(r.width, 40), r.top, true);
    });
    ['scroll', 'resize'].forEach(function (ev) { root.addEventListener(ev, cacher, { passive: true }); });
    doc.addEventListener('keydown', function (e) { if (e.key === 'Escape') cacher(); });
  }
  var infobulle = {
    attacher: function (conteneur) {
      conteneur = elem(conteneur); if (!conteneur) return;
      zones = zones.filter(function (z) { return z.isConnected; });
      if (zones.indexOf(conteneur) < 0) zones.push(conteneur);
      ecouter();
    },
    detacher: function (conteneur) { conteneur = elem(conteneur); zones = zones.filter(function (z) { return z !== conteneur; }); },
    cacher: cacher,
  };

  // ── Export PNG d'un élément ──────────────────────────────────────────────────
  // Copie des styles CALCULÉS (variables CSS résolues, thème) dans le clone : l'image ne dépend d'aucune feuille.
  function copierStyles(src, dst) {
    var cs = root.getComputedStyle(src), txt = '';
    for (var i = 0; i < cs.length; i++) { var k = cs[i]; txt += k + ':' + cs.getPropertyValue(k) + ';'; }
    dst.setAttribute('style', txt);
    var a = src.children, b = dst.children;
    for (var j = 0; j < a.length && j < b.length; j++) copierStyles(a[j], b[j]);
  }
  function telechargerBlob(blob, nom) {
    var a = doc.createElement('a'); a.href = URL.createObjectURL(blob); a.download = nom;
    doc.body.appendChild(a); a.click(); a.remove(); setTimeout(function () { URL.revokeObjectURL(a.href); }, 4000);
  }
  function nomSur(s) { return String(s || 'bloc').normalize('NFD').replace(/[̀-ͯ]/g, '').replace(/[^\w-]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 60) || 'bloc'; }
  // options.auRepli(nomSvg) : appelé quand le navigateur refuse le canvas et que le bloc part en SVG.
  function exporterPng(el, nomFichier, options) {
    el = elem(el); if (!el) return;
    options = options || {};
    cacher();
    var w = Math.ceil(el.offsetWidth), h = Math.ceil(el.offsetHeight), nom = nomSur(nomFichier);
    var clone = el.cloneNode(true);
    copierStyles(el, clone);
    clone.querySelectorAll('.sk-png, .sk-x, [data-sk-hors-image]').forEach(function (x) { x.remove(); });   // boutons : pas dans l'image
    clone.style.margin = '0';
    var fond = root.getComputedStyle(el).backgroundColor;
    if (!fond || fond === 'rgba(0, 0, 0, 0)' || fond === 'transparent') {   // bloc sans fond propre : celui du premier ancêtre qui en a un
      for (var p = el.parentElement; p; p = p.parentElement) {
        var f = root.getComputedStyle(p).backgroundColor;
        if (f && f !== 'rgba(0, 0, 0, 0)' && f !== 'transparent') { fond = f; break; }
      }
    }
    var xml = new XMLSerializer().serializeToString(clone);
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="' + w + '" height="' + h + '"><foreignObject x="0" y="0" width="100%" height="100%">' + xml + '</foreignObject></svg>';
    var replierSvg = function () {
      telechargerBlob(new Blob([svg], { type: 'image/svg+xml' }), nom + '.svg');
      if (typeof options.auRepli === 'function') options.auRepli(nom + '.svg');
    };
    var img = new Image();
    img.onload = function () {
      try {
        var k = 2, c = doc.createElement('canvas'); c.width = w * k; c.height = h * k;
        var g = c.getContext('2d'); g.scale(k, k); g.fillStyle = fond || '#fff'; g.fillRect(0, 0, w, h); g.drawImage(img, 0, 0);
        c.toBlob(function (b) { if (b) telechargerBlob(b, nom + '.png'); else replierSvg(); }, 'image/png');
      } catch (err) { replierSvg(); }   // canvas « teinté » (certains navigateurs refusent foreignObject)
    };
    img.onerror = replierSvg;
    img.src = 'data:image/svg+xml;charset=utf-8,' + encodeURIComponent(svg);
  }

  // ── Bloc complet ─────────────────────────────────────────────────────────────
  var HERITE = ['palette', 'textes', 'traduire', 'format', 'langue', 'adaptatif'];
  function bloc(el, lignes, config) {
    el = elem(el); if (!el) return null;
    var cfg = config || {}, C, corps, zoneDetail, actif = null, sous = null;
    var api = { el: el, items: [], config: cfg };

    function monter() {
      C = contexte(cfg);
      var png = cfg.exportPng != null ? cfg.exportPng : !!cfg.titre;
      el.classList.add('sk-bloc');
      el.innerHTML = (cfg.titre || png ? '<div class="sk-entete"><div class="sk-titre">' + esc(cfg.titre || '') + '</div>'
          + (png ? '<button type="button" class="sk-png" title="' + esc(C.T('exporter')) + '" aria-label="' + esc(C.T('exporter')) + '">⬇</button>' : '') + '</div>' : '')
        + (cfg.sousTitre ? '<div class="sk-sous-titre">' + esc(cfg.sousTitre) + '</div>' : '')
        + '<div class="sk-corps"></div><div class="sk-detail"></div>';
      corps = el.querySelector('.sk-corps'); zoneDetail = el.querySelector('.sk-detail');
      var b = el.querySelector('.sk-png');
      if (b) b.addEventListener('click', function () { api.exporterPng(); });
      var activer = function (e) {
        var p = e.target.closest && e.target.closest('[data-sk-cle]');
        if (!p || !corps.contains(p)) return;
        if (e.type === 'keydown') { if (e.key !== 'Enter' && e.key !== ' ') return; e.preventDefault(); }
        var it = trouver(p.getAttribute('data-sk-cle'));
        if (!it) return;
        if (typeof cfg.auClic === 'function') cfg.auClic(it, api);
        if (cfg.detail) api.ouvrirDetail(it.cle);
      };
      corps.addEventListener('click', activer);
      corps.addEventListener('keydown', activer);
      infobulle.attacher(el);
    }
    function trouver(cle) { for (var i = 0; i < api.items.length; i++) if (api.items[i].cle === String(cle)) return api.items[i]; return null; }
    function marquer() {
      corps.querySelectorAll('[data-sk-cle]').forEach(function (n) {
        var oui = actif != null && n.getAttribute('data-sk-cle') === actif;
        n.classList.toggle('sk-actif', oui);
        if (n.hasAttribute('aria-expanded')) n.setAttribute('aria-expanded', oui ? 'true' : 'false');
      });
    }
    function tracer() {
      var o = optionsRendu(cfg, C, corps);
      // Couple graphique / mesure impossible, ou valeurs négatives dans un graphique de parts : message à la place du graphique,
      // rien de faux n'est dessiné (cf. compatible()).
      var refus = function (txt) { api.items = []; corps.innerHTML = '<p class="sk-erreur">' + esc(txt) + '</p>'; };
      if (!compatible(cfg.type, cfg.mesure || {})) { refus(C.T(cfg.type === 'sankey' ? 'sankeyMesure' : 'nonAdditif').replace('{m}', (cfg.mesure || {}).type)); return; }
      if (cfg.type === 'nuage') { api.items = []; corps.innerHTML = htmlNuage(preparerNuage(lignes, cfg, C), o); return; }
      if (cfg.type === 'aires' && cfg.series && !additive(cfg.mesure)) { refus(C.T('nonAdditif').replace('{m}', (cfg.mesure || {}).type)); return; }   // couches empilées
      if (cfg.type === 'sankey') {
        var sk = preparerSankey(lignes, cfg, C); api.items = [];
        if (sk.negatif) { refus(C.T('negatif')); return; }
        corps.innerHTML = htmlSankey(sk, o); return;
      }
      api.items = typeof cfg.preparer === 'function' ? (cfg.preparer(lignes, api) || []) : AXES[cfg.type] ? preparerAxes(lignes, cfg, C) : agreger(lignes, cfg, C);
      // Mesure dédoublonnée : additive seulement sans clé partagée entre catégories ; sinon parts refusées, barres sans pourcentage.
      if (api.items.doublons === 0) o.additif = true;
      if (api.items.doublons > 0 && PARTS[cfg.type]) {
        var cu = cleUnique(cfg.mesure);
        refus(C.T('doublons').replace('{n}', api.items.doublons).replace('{cle}', typeof cu === 'string' ? cu : C.T('cleUnique'))); return;
      }
      // Négatifs : barres simples (divergentes), lignes, combine et aire seule les placent sous l'axe zéro ; ailleurs → message.
      var negOk = cfg.type === 'barres' || cfg.type === 'lignes' || cfg.type === 'combine' || (cfg.type === 'aires' && !cfg.series);
      if (!negOk && api.items.some(function (i) { return i.valeur < 0 || (i.series && Object.keys(i.series).some(function (k) { return i.series[k] < 0; })); })) {
        refus(C.T('negatif')); return;
      }
      corps.innerHTML = rendre(cfg.type, api.items, o);
    }

    // Détail : bloc dessiné sous le graphique, sur les lignes de l'élément cliqué (un second clic sur le même élément le referme).
    api.ouvrirDetail = function (cle) {
      var it = trouver(cle);
      if (!it || !cfg.detail) return null;
      if (actif === it.cle) { api.fermerDetail(); return null; }
      actif = it.cle; marquer();
      var d = cfg.detail, m = cfg.mesure || {};
      var unite = typeof m.unite === 'function' ? m.unite(it.valeur) : (m.unite || '');
      var titre = typeof d.titre === 'function' ? d.titre(it) : (d.titre || '');
      zoneDetail.innerHTML = '<div class="sk-detail-tete"><span><b>' + esc(it.libelle) + '</b> — ' + esc(C.fmt(it.valeur)) + (unite ? ' ' + esc(unite) : '')
        + (titre ? ' · ' + esc(titre) : '') + '</span><button type="button" class="sk-x" title="' + esc(C.T('fermer')) + '" aria-label="' + esc(C.T('fermer')) + '">✕</button></div>'
        + '<div class="sk-detail-corps"></div>';
      zoneDetail.querySelector('.sk-x').addEventListener('click', api.fermerDetail);
      var herite = {}; HERITE.forEach(function (k) { if (cfg[k] != null) herite[k] = cfg[k]; });
      // Sans mesure propre, le détail reprend celle du bloc : la valeur de l'élément cliqué (ex. un solde du mois) se répartit
      // (par commune…) au lieu d'un simple nombre de lignes.
      if (d.mesure === undefined && cfg.mesure) herite.mesure = cfg.mesure;
      sous = bloc(zoneDetail.querySelector('.sk-detail-corps'), it.lignes || [], Object.assign(herite, d, { titre: '', exportPng: false }));
      return sous;
    };
    api.fermerDetail = function () { actif = null; sous = null; zoneDetail.innerHTML = ''; marquer(); };
    // Nouvelles lignes (filtre, autre fichier) et / ou retouche de configuration : le bloc se redessine, détail refermé.
    api.maj = function (nouvellesLignes, retouche) {
      if (nouvellesLignes) lignes = nouvellesLignes;
      if (retouche) { cfg = api.config = Object.assign({}, cfg, retouche); monter(); }
      actif = null; sous = null; zoneDetail.innerHTML = '';
      tracer();
      return api;
    };
    api.exporterPng = function (nom) { exporterPng(el, nom || cfg.nomFichier || cfg.titre, cfg); };

    monter(); tracer();
    return api;
  }

  // ── Tuiles d'indicateurs ─────────────────────────────────────────────────────
  // defs : [{ libelle, mesure: { type, champ, … }, decimales?, suffixe?, couleur?, info? }]
  function indicateurs(el, lignes, defs, options) {
    el = elem(el); if (!el) return;
    var C = contexte(options);
    el.classList.add('sk-kpis');
    el.innerHTML = (defs || []).map(function (d) {
      var n = calculer(lignes, d.mesure), m = d.mesure || {};
      var dec = d.decimales != null ? d.decimales : (m.type === 'moyenne' || m.type === 'mediane' ? 1 : 0);
      var txt = n == null ? '—' : (typeof d.format === 'function' ? d.format(n) : C.fmtDec(n, dec) + (d.suffixe || ''));
      return '<div class="sk-kpi"' + (d.couleur ? ' style="--sk-kpi:' + esc(d.couleur) + '"' : '') + (d.info ? attrTip(d.info) : '') + '>'
        + '<div class="sk-kpi-val">' + esc(txt) + '</div><div class="sk-kpi-lbl">' + esc(d.libelle) + '</div></div>';
    }).join('');
    infobulle.attacher(el);
  }

  root.StatsKit = {
    version: VERSION, PALETTE: PALETTE, TEXTES: TEXTES,
    bloc: bloc, indicateurs: indicateurs, dessiner: dessiner,
    agreger: function (lignes, cfg) { return agreger(lignes, cfg); }, calculer: calculer, nombre: num, additive: additive, compatible: compatible, preparerSankey: function (lignes, cfg) { return preparerSankey(lignes, cfg || {}, contexte(cfg)); },
    infoLignes: function (lignes, defs, cfg) { return lignesInfo(lignes, defs, contexte(cfg)); },
    infobulle: infobulle, exporterPng: exporterPng, encreSur: encreSur, pctTxt: pctTxt,
  };
})(typeof window !== 'undefined' ? window : this);
