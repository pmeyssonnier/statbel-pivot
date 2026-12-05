/*
 * js/stats-kit.js — StatsKit : blocs statistiques GÉNÉRIQUES pilotés par une configuration, sans dépendance.
 *
 * Extraction paramétrable des statistiques du Convertisseur (js/converter/stats-graphiques.js +
 * stats-infobulle.js), pour servir aussi à d'autres pages (tableaux croisés sur des fichiers quelconques). Aucun nom de
 * champ, aucun texte, aucune couleur en dur : tout vient de la configuration. Les ALGORITHMES (squarify du treemap,
 * rubans du Sankey, pyramide, anneau) sont repris de l'existant.
 *
 * Script CLASSIQUE (ouvrable en file://), compatible CSP (aucun handler inline : écouteurs posés par addEventListener),
 * tout texte injecté est échappé ici. Styles d'accompagnement : css/stats-kit.css (classes .sk-*, variables --sk-*).
 *
 * API (window.StatsKit) :
 *   bloc(el, lignes, config)                → dessine un bloc (agrégation + graphique + détail au clic + infobulle + PNG) ;
 *                                             renvoie { el, items, maj(lignes, config?), ouvrirDetail(cle), fermerDetail(), exporterPng() }
 *   indicateurs(el, lignes, defs, options?) → tuiles d'indicateurs (KPI) : [{ libelle, mesure, suffixe?, decimales?, couleur? }]
 *   dessiner(el, type, items, options?)     → primitive : dessine des items DÉJÀ préparés [{ cle, libelle, valeur, series?, info?, couleur? }]
 *   agreger(lignes, config)                 → items (fonction pure : groupement, mesure, tri, « top N + Autres », classes)
 *   calculer(lignes, mesure)                → nombre (compte | somme | moyenne | mediane | distinct | part | min | max)
 *   infoLignes(lignes, defs)                → texte (les lignes de mesures d'une infobulle, une par ligne)
 *   infobulle.attacher(conteneur)           → active l'infobulle (souris / toucher / focus) sur tout [data-sk-tip] du conteneur
 *   exporterPng(el, nomFichier?)            → image PNG de l'élément (repli SVG si le navigateur refuse le canvas)
 *   PALETTE, TEXTES, encreSur(hex), pctTxt(n, total), version
 *
 * Configuration d'un bloc :
 *   type       : 'barres' | 'barres-empilees' | 'barres100' | 'donut' | 'pyramide' | 'treemap' | 'sankey'
 *   titre, sousTitre, exportPng (true par défaut quand il y a un titre), nomFichier
 *   dimension  : { champ (nom ou fonction(ligne)), libelle(valeur, ligne), ordre ('valeur' | 'cle' | 'libelle' | [clés] | fonction(a, b)),
 *                  top: N, autres: 'Autres' | false, classes: [{ min, max, libelle }] ou [[min, max, libelle]],
 *                  ignorerVides, couleurs: { clé: couleur } }
 *   series     : { champ, valeurs: { M: { libelle, couleur, unite?(n), entete?(n) }, F: { … } }, autres?: { libelle, couleur } }   (barres empilées, pyramide)
 *   mesure     : { type: 'compte' | 'somme' | 'moyenne' | 'mediane' | 'distinct' | 'min' | 'max', champ, distinct?, unite? }
 *   detail     : configuration d'un bloc (souvent { type: 'treemap', dimension, titre }) dessiné sous le graphique au clic,
 *                sur la SOUS-POPULATION de l'élément cliqué (passée en paramètre : aucune globale)
 *   infobulle  : [{ type: 'part' | 'moyenne' | 'mediane' | 'distinct' | 'somme', champ, valeur?, distinct?, decimales?, libelle: 'Âge moyen : {n}' ou fonction(n, texte) }]
 *   niveaux    : [dimension, dimension, …]   (Sankey : une colonne par dimension)
 *   legende: false (barres empilées), indice (pyramide : infobulle de la ligne), libelles: 'classique' et infobulleRubans: false (Sankey),
 *   adaptatif: false (treemap / Sankey aux proportions fixes), ratio, hauteur,
 *   couleur (barres simples), palette, textes: { … } ou traduire(cle, defaut), format(n), langue, auClic(item, bloc), preparer(lignes)
 */
(function (root) {
  'use strict';

  var VERSION = '0.2.0';
  var doc = typeof document !== 'undefined' ? document : null;

  // Palette catégorielle stable (celle du Convertisseur).
  var PALETTE = ['#1a237e', '#00897b', '#f9a825', '#6a1b9a', '#c62828', '#2e7d32', '#0277bd',
    '#ef6c00', '#5d4037', '#ad1457', '#558b2f', '#4527a0', '#00838f', '#9e9d24', '#d84315'];

  // Textes par défaut (français) ; chacun se remplace par config.textes ou config.traduire(cle, defaut).
  var TEXTES = {
    total: 'total', autres: 'Autres', vide: '—', aucun: '—',
    exporter: 'Exporter le bloc en image (PNG)', fermer: 'Fermer le détail',
    ariaDonut: 'Répartition, total {n}', ariaTreemap: 'Carte proportionnelle', ariaSankey: 'Diagramme de flux',
  };

  var CLE_AUTRES = '__autres__';
  var SEP = '\u0001';   // séparateur de clés de flux (Sankey) : ne peut pas figurer dans une valeur de cellule lisible

  // ── Utilitaires ──────────────────────────────────────────────────────────────
  function esc(s) {
    return String(s == null ? '' : s).replace(/[&<>"']/g, function (c) {
      return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
    });
  }
  // Nombre d'une cellule : nombre tel quel, sinon texte « 12,5 » / « 12.5 » ; null si vide ou illisible.
  function num(v) {
    if (typeof v === 'number') return isFinite(v) ? v : null;
    if (v == null || v === '') return null;
    var n = parseFloat(String(v).replace(/\s/g, '').replace(',', '.'));
    return isNaN(n) ? null : n;
  }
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
      fmt: typeof cfg.format === 'function' ? cfg.format : function (n) { return fmtDec(n, n != null && n % 1 ? 1 : 0); },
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
    if (type === 'min') return Math.min.apply(null, vals);
    if (type === 'max') return Math.max.apply(null, vals);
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
    return classes.map(function (c) {
      var o = Array.isArray(c) ? { min: c[0], max: c[1], libelle: c[2] } : c;
      var min = o.min == null ? -Infinity : o.min, max = o.max == null ? Infinity : o.max;
      return { min: min, max: max, cle: min + '_' + max,
        libelle: o.libelle != null ? o.libelle : (max === Infinity ? min + '+' : min === max ? String(min) : min + '–' + max) };
    });
  }
  function listeSeries(series) {
    if (!series || !series.valeurs) return null;
    var l = Object.keys(series.valeurs).map(function (k) {
      var d = series.valeurs[k] || {};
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
        var c = classes.find(function (x) { return n >= x.min && n <= x.max; }); if (!c) return;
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
    function finir(g) {
      if (S) {
        var par = {}; S.forEach(function (s) { par[s.cle] = []; });
        g.lignes.forEach(function (r) {
          var k = String(lireS(r));
          if (connues.indexOf(k) < 0 || k === CLE_AUTRES) k = cfg.series.autres ? CLE_AUTRES : null;
          if (k != null) par[k].push(r);
        });
        g.series = {}; g.valeur = 0;
        S.forEach(function (s) { var v = calculer(par[s.cle], mesure) || 0; g.series[s.cle] = v; g.valeur += v; });
      } else {
        g.valeur = calculer(g.lignes, mesure);
        if (g.valeur == null) g.valeur = 0;
      }
      if (cfg.infobulle) g.info = lignesInfo(g.lignes, cfg.infobulle, C);
      if (dim.couleurs && dim.couleurs[g.cle]) g.couleur = dim.couleurs[g.cle];
      return g;
    }
    var items = grouper(lignes, dim, C).map(finir);
    if (!dim.classes) items = items.filter(function (i) { return i.valeur !== 0 || i.lignes.length; });
    var ordre = dim.ordre || (dim.classes ? 'classes' : 'valeur');
    if (typeof ordre === 'function') items.sort(ordre);
    else if (Array.isArray(ordre)) {
      var rang = function (i) { var k = ordre.map(String).indexOf(i.cle); return k < 0 ? ordre.length : k; };
      items.sort(function (a, b) { return rang(a) - rang(b) || b.valeur - a.valeur; });
    } else if (ordre === 'valeur') items.sort(function (a, b) { return b.valeur - a.valeur; });
    else if (ordre === 'cle') items.sort(function (a, b) { return a.cle.localeCompare(b.cle, undefined, { numeric: true }); });
    else if (ordre === 'libelle') items.sort(function (a, b) { return a.libelle.localeCompare(b.libelle, undefined, { numeric: true }); });
    // « Top N » : les N plus fortes valeurs restent (dans l'ordre d'affichage), le reste est regroupé en dernier (ou écarté : autres = false).
    if (dim.top > 0 && items.length > dim.top) {
      var garde = new Set(items.slice().sort(function (a, b) { return b.valeur - a.valeur; }).slice(0, dim.top));
      var reste = items.filter(function (i) { return !garde.has(i); });
      items = items.filter(function (i) { return garde.has(i); });
      if (dim.autres !== false && reste.length) {
        items.push(finir({ cle: CLE_AUTRES, estAutres: true, libelle: typeof dim.autres === 'string' ? dim.autres : C.T('autres'),
          lignes: reste.reduce(function (a, i) { return a.concat(i.lignes); }, []) }));
      }
    }
    return items;
  }

  // Sankey : une colonne par dimension ; une ligne ne compte que si elle a une valeur retenue à CHAQUE niveau.
  function preparerSankey(lignes, cfg, C) {
    var m = cfg.mesure || { type: 'compte' }, lireM = lecteur(m.champ);
    var poids = m.type === 'somme' ? function (r) { return num(lireM(r)) || 0; } : function () { return 1; };
    var niv = (cfg.niveaux || []).map(function (dim) {
      var items = agreger(lignes, { dimension: dim }, C), idx = new Map();
      items.forEach(function (it) { it.lignes.forEach(function (r) { idx.set(r, it.cle); }); });
      return { dim: dim, items: items, idx: idx };
    });
    var gardees = (lignes || []).filter(function (r) { return niv.every(function (n) { return n.idx.has(r); }); });
    var colonnes = niv.map(function (n) {
      var comptes = {};
      gardees.forEach(function (r) { var k = n.idx.get(r); comptes[k] = (comptes[k] || 0) + poids(r); });
      var libelles = {}, couleurs = {};
      n.items.forEach(function (it) { libelles[it.cle] = it.libelle; if (it.couleur) couleurs[it.cle] = it.couleur; });
      var ordre = n.items.map(function (it) { return it.cle; }).filter(function (k) { return comptes[k] > 0; });
      // ordre par défaut (valeur décroissante) : celui des lignes RETENUES, « Autres » restant en dernier
      if (!n.dim.ordre && !n.dim.classes) ordre.sort(function (a, b) { return (a === CLE_AUTRES) - (b === CLE_AUTRES) || comptes[b] - comptes[a]; });
      return { ordre: ordre,
        comptes: comptes, libelles: libelles, couleurs: couleurs, couleur: n.dim.couleur };
    });
    var flux = [];
    for (var i = 0; i + 1 < niv.length; i++) {
      var f = {};
      for (var j = 0; j < gardees.length; j++) {
        var r = gardees[j], k = niv[i].idx.get(r) + SEP + niv[i + 1].idx.get(r);
        f[k] = (f[k] || 0) + poids(r);
      }
      flux.push(f);
    }
    return { colonnes: colonnes, flux: flux, total: gardees.length };
  }

  // ── Rendus (items préparés → HTML / SVG) ─────────────────────────────────────
  function htmlVide(o) { return '<div class="sk-vide">' + esc(o.T('aucun')) + '</div>'; }
  function attrClic(o, it) { return o.clic ? ' data-sk-cle="' + esc(it.cle) + '" role="button" tabindex="0"' : ''; }
  function attrTip(txt) { return ' data-sk-tip="' + esc(txt) + '"'; }
  function couleurDe(it, i, o) { return it.couleur || o.palette[i % o.palette.length]; }
  // Texte d'infobulle d'un élément : « libellé : valeur (part) — série A n / série B n » + lignes de mesures.
  function texteTip(it, total, o) {
    var s = it.libelle + ' : ' + o.fmt(it.valeur) + (o.additif && total ? ' (' + pctTxt(it.valeur, total) + ')' : '');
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
    var tot = sommeItems(items), max = Math.max.apply(null, items.map(function (i) { return i.valeur || 0; })) || 1;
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
        segs = '<div class="sk-barre" style="width:' + (Math.max(0, it.valeur) / max * 100).toFixed(1) + '%;background:'
          + esc(it.couleur || o.couleur || o.palette[0]) + '"></div>';
        val = o.fmt(it.valeur);
      }
      return '<div class="sk-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, it) + attrTip(tip) + '>'
        + '<div class="sk-lbl">' + esc(it.libelle) + '</div><div class="sk-piste">' + segs + '</div>'
        + '<div class="sk-val">' + esc(val) + '</div></div>';
    }).join('');
    return (mode === 'empilees' && o.legende !== false ? htmlLegende(o.series, o) : '') + rows;
  }

  // Pyramide : deux séries dos à dos (1re à gauche, 2e à droite), de la dernière classe (haut) à la première (bas).
  function htmlPyramide(items, o) {
    var S = o.series || [];
    if (S.length < 2 || !items.length) return htmlVide(o);
    var G = S[0], D = S[1], cg = G.couleur || o.palette[0], cd = D.couleur || o.palette[4 % o.palette.length];
    var v = function (it, s) { return (it.series && it.series[s.cle]) || 0; };
    var max = Math.max.apply(null, items.map(function (d) { return Math.max(v(d, G), v(d, D)); })) || 1;
    var totG = items.reduce(function (s, d) { return s + v(d, G); }, 0), totD = items.reduce(function (s, d) { return s + v(d, D); }, 0);
    var mot = function (s, n) { return typeof s.unite === 'function' ? s.unite(n) : s.libelle; };
    var tete = function (s, n) { return typeof s.entete === 'function' ? s.entete(n, o.fmt(n)) : s.libelle + ' : ' + o.fmt(n); };
    var rows = items.slice().reverse().map(function (d) {
      var g = v(d, G), dr = v(d, D);
      return '<div class="sk-pyr-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, d) + (o.indice ? attrTip(o.indice) : '') + '>'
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
        + attrClic(o, it) + attrTip(tip) + ' aria-label="' + esc(tip) + '"></circle>';
      leg += '<div class="sk-leg-ligne' + (o.clic ? ' sk-clic' : '') + '"' + attrClic(o, it) + attrTip(tip) + '>'
        + '<i style="background:' + esc(col) + '"></i>' + esc(it.libelle) + ' — <b>' + esc(o.fmt(it.valeur)) + '</b> (' + pct.toFixed(0) + '%)</div>';
      cum += pct;
    });
    return '<div class="sk-donut"><svg viewBox="0 0 42 42" role="img" aria-label="' + esc(o.T('ariaDonut', { n: o.fmt(total) })) + '">' + segs
      + '<text x="21" y="20" text-anchor="middle" font-size="' + (String(o.fmt(total)).length > 5 ? 4.2 : 6) + '" font-weight="bold" fill="currentColor">' + esc(o.fmt(total)) + '</text>'
      + '<text x="21" y="26" text-anchor="middle" font-size="2.6" class="sk-svg-2">' + esc(o.unite || o.T('total')) + '</text></svg>'
      + '<div class="sk-leg">' + leg + '</div></div>';
  }

  // Treemap « squarified » (algorithme repris du Convertisseur) : rectangles {x, y, w, h, d} dans un cadre W × H.
  function squarify(data, W, H) {
    var somme = data.reduce(function (s, d) { return s + d.valeur; }, 0);
    var rects = [], x = 0, y = 0, w = W, h = H, i = 0;
    var aire = function (v) { return v / somme * (W * H); };
    while (i < data.length) {
      var libre = Math.min(w, h), row = [], best = Infinity, rowSum = 0, j = i;
      while (j < data.length) {
        var test = row.concat(data[j]), ts = rowSum + data[j].valeur;
        var areas = test.map(function (d) { return aire(d.valeur); });
        var max = Math.max.apply(null, areas), min = Math.min.apply(null, areas);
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
    return '<svg class="sk-svg" viewBox="0 0 ' + W + ' ' + H + '" role="img" aria-label="' + esc(o.T('ariaTreemap')) + '">' + svg + '</svg>';
  }

  // Sankey à N colonnes (algorithme repris du Convertisseur : nœuds empilés proportionnels, rubans de Bézier qui
  // consomment la hauteur de chaque nœud au fur et à mesure ; un ruban prend la couleur de son nœud de départ).
  function htmlSankey(d, o) {
    var cols = (d && d.colonnes) || [];
    if (cols.length < 2 || !cols[0].ordre.length) return htmlVide(o);
    var e = o.echelle || 1, f = Math.min(1, e), W = 100, H = (o.hauteur || 55) * e, GAP = 1.4 * f, NW = 3.2 * f, n = cols.length, FS = 2.1 * e;
    var colX = cols.map(function (c, i) { return 2 + i * (W - 4 - NW) / (n - 1); });
    var pos = cols.map(function (c) {
      var tot = c.ordre.reduce(function (s, k) { return s + c.comptes[k]; }, 0) || 1;
      var usable = H - (c.ordre.length - 1) * GAP, y = 0, p = {};
      c.ordre.forEach(function (k) { var hh = c.comptes[k] / tot * usable; p[k] = { y: y, h: hh, count: c.comptes[k] }; y += hh + GAP; });
      return { p: p, tot: tot };
    });
    var coul = function (c, k, i) { return c.couleurs[k] || c.couleur || o.palette[i % o.palette.length]; };
    var flows = '';
    for (var i = 0; i + 1 < n; i++) {
      var A = cols[i], B = cols[i + 1], pa = pos[i].p, pb = pos[i + 1].p, usedA = {}, usedB = {};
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

  var MODES_BARRES = { 'barres': 'simple', 'barres-empilees': 'empilees', 'barres100': 'cent' };
  function rendre(type, items, o) {
    if (MODES_BARRES[type]) return htmlBarres(items, o, MODES_BARRES[type]);
    if (type === 'donut') return htmlDonut(items, o);
    if (type === 'pyramide') return htmlPyramide(items, o);
    if (type === 'treemap') return htmlTreemap(items, o);
    if (type === 'sankey') return htmlSankey(items, o);
    return htmlVide(o);
  }
  // Options de rendu à partir d'une configuration (bloc) ou d'options directes (dessiner).
  function optionsRendu(cfg, C, el) {
    var m = cfg.mesure || {}, l = el ? el.clientWidth : 0;
    // Treemap et Sankey sont dessinés dans un repère de 100 de large : à l'échelle 1, texte et hauteur sont réglés pour un bloc
    // d'environ 520 px. Bloc plus étroit (téléphone) → plus haut, texte plus grand ; bloc plus large → plus plat. adaptatif: false = échelle 1.
    var echelle = cfg.adaptatif !== false && l > 0 ? Math.max(0.45, Math.min(1.45, 520 / l)) : 1;
    return { T: C.T, fmt: C.fmt, palette: C.palette, couleur: cfg.couleur, legende: cfg.legende, ratio: cfg.ratio, hauteur: cfg.hauteur, indice: cfg.indice, libelles: cfg.libelles, infobulleRubans: cfg.infobulleRubans,
      series: listeSeries(cfg.series), additif: ['moyenne', 'mediane', 'min', 'max'].indexOf(m.type) < 0,
      unite: typeof m.unite === 'string' ? m.unite : '', clic: !!(cfg.detail || cfg.auClic || cfg.clic),
      echelle: echelle };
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
      corps.querySelectorAll('[data-sk-cle]').forEach(function (n) { n.classList.toggle('sk-actif', actif != null && n.getAttribute('data-sk-cle') === actif); });
    }
    function tracer() {
      var o = optionsRendu(cfg, C, corps);
      if (cfg.type === 'sankey') { api.items = []; corps.innerHTML = htmlSankey(preparerSankey(lignes, cfg, C), o); return; }
      api.items = typeof cfg.preparer === 'function' ? (cfg.preparer(lignes, api) || []) : agreger(lignes, cfg, C);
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
    agreger: function (lignes, cfg) { return agreger(lignes, cfg); }, calculer: calculer, preparerSankey: function (lignes, cfg) { return preparerSankey(lignes, cfg || {}, contexte(cfg)); },
    infoLignes: function (lignes, defs, cfg) { return lignesInfo(lignes, defs, contexte(cfg)); },
    infobulle: infobulle, exporterPng: exporterPng, encreSur: encreSur, pctTxt: pctTxt,
  };
})(typeof window !== 'undefined' ? window : this);
