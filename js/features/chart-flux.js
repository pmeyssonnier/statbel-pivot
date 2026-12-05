/* Graphique « Flux (Sankey) » du tableau croisé : rubans entre les dimensions du tableau (lignes, puis colonnes).
 * Le tracé vient de StatsKit (vendor/stats-kit, copie versionnée du module de statistiques de statbel-app) : ce fichier
 * ne fait que la COLLE — résultat du pivot → lignes pondérées → StatsKit → SVG autonome (couleurs du thème en ligne, donc
 * exportable en PNG / SVG comme les autres graphiques). Fonction pure : utilisable sous Node (tests).
 * Infobulles : attributs data-sk-tip, affichés par StatsKit.infobulle (attachée au démarrage de l'interface). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const PC = node ? require('./chart.js') : root.PivotChart;
  const SK = node ? require('../../vendor/stats-kit/stats-kit.js').StatsKit : root.StatsKit;
  const NONE = note => ({ svg: '', w: 0, h: 0, note });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const MAX_NODES = 12, AUTRES = 'Autres';

  // Résultat du pivot → { names, lignes: [{ d: [libellé par niveau], v }] } ; niveaux = champs en lignes + (champs en colonnes réunis)
  function flows(res, k) {
    const K = res.K, num = v => (typeof v === 'number' && isFinite(v) ? v : null);
    const hasCols = res.colDims.length > 0, names = res.rowDims.slice(), lignes = [];
    if (hasCols) names.push(res.colDims.join(' › '));
    res.rows.forEach(r => {
      if (hasCols) res.cols.forEach((c, j) => { const v = num(r.cells[j * K + k]); if (v > 0) lignes.push({ d: r.labels.concat([c.labels.join(' › ')]), v }); });
      else { const v = num(r.tot[k]); if (v > 0) lignes.push({ d: r.labels.slice(), v }); }
    });
    return { names, lignes };
  }
  // Un niveau : au plus MAX_NODES nœuds (les plus grands ; le reste → « Autres »), dans l'ordre demandé (valeur ou ordre du tableau)
  function level(lignes, i, ord) {
    const tot = new Map();
    lignes.forEach(l => { const key = String(l.d[i]); tot.set(key, (tot.get(key) || 0) + l.v); });
    let keys = [...tot.keys()];
    const byVal = keys.slice().sort((a, b) => tot.get(b) - tot.get(a));
    const keep = new Set(byVal.slice(0, MAX_NODES)), grouped = keys.length > MAX_NODES;
    keys = (ord === 'none' ? keys : ord === 'asc' ? byVal.slice().reverse() : byVal).filter(x => keep.has(x));
    const autres = grouped ? (keep.has(AUTRES) ? AUTRES + ' (reste)' : AUTRES) : null;
    if (grouped) keys.push(autres);
    return { champ: l => (keep.has(String(l.d[i])) ? String(l.d[i]) : autres), ordre: keys, autres: false, grouped };
  }

  // StatsKit dessine dans un élément : on lui en prête un factice (largeur donnée) et on récupère le HTML / SVG produit
  function draw(type, items, options, width) {
    const el = { classList: { add() {} }, clientWidth: width || 0, innerHTML: '', isConnected: false };
    SK.dessiner(el, type, items, options);
    return el.innerHTML;
  }

  function sankey(res, opt, c) {
    const { esc, cut, th, W } = c, f = flows(res, c.collected.k), n = f.names.length;
    if (n < 2) return NONE('Flux : il faut au moins deux dimensions (un second champ en lignes, ou un champ en colonnes).');
    if (!f.lignes.length) return NONE('Rien à représenter (aucune valeur positive).');
    const niveaux = f.names.map((_, i) => level(f.lignes, i, c.O.ord));
    const cfg = { niveaux, mesure: { type: 'somme', champ: 'v' }, palette: c.palette, format: v => c.fm(v), langue: 'fr-BE' };
    const H = c.fit ? c.PH + 150 : clamp(c.PH + 150, 320, 720), top = 46, iw = W - 12, ih = Math.max(60, H - top - 8);
    // StatsKit dessine dans un repère de 100 de large, à une échelle qui dépend de la largeur du bloc : on lui donne la nôtre
    const e = clamp(520 / iw, 0.45, 1.45), vh = ih / iw * 100;
    const m = /^<svg[^>]*>([\s\S]*)<\/svg>$/.exec(draw('sankey', SK.preparerSankey(f.lignes, cfg), Object.assign({ hauteur: vh / e }, cfg), iw));
    if (!m) return NONE('Rien à représenter (aucune valeur positive).');
    const halo = `style="paint-order:stroke;stroke:${th.bg};stroke-width:.5;stroke-linejoin:round;stroke-opacity:.85"`;
    const body = m[1].replace(/fill="currentColor"/g, `fill="${th.ink}"`).replace(/class="sk-sankey-txt"/g, halo);
    // En-têtes de colonnes (noms des dimensions), alignés comme les libellés des nœuds : à droite du nœud, dernier niveau à gauche
    const NW = 3.2 * Math.min(1, e), px = u => 6 + u * iw / 100, room = Math.floor(iw / n / 6.6);
    const heads = f.names.map((name, i) => {
      const x = 2 + i * (100 - 4 - NW) / (n - 1), last = i === n - 1;
      return `<text x="${c.r1(px(last ? x + NW : x))}" y="${top - 8}" text-anchor="${last ? 'end' : 'start'}" font-size="11" font-weight="600" fill="${th.muted}">${esc(cut(name, Math.max(4, room)))}</text>`;
    }).join('');
    const inner = c.title(c.spec.label + ' : ' + f.names.join(' → ')) + heads
      + `<svg x="6" y="${top}" width="${c.r1(iw)}" height="${c.r1(ih)}" viewBox="0 0 100 ${c.r1(vh)}" preserveAspectRatio="none">${body}</svg>`;
    const note = ['Largeur des rubans proportionnelle à la valeur (lignes à valeur positive)', niveaux.some(x => x.grouped) ? MAX_NODES + ' premiers éléments par dimension, le reste dans « ' + AUTRES + ' »' : ''].filter(Boolean).join(' · ');
    return { svg: c.wrapSvg(inner, H), w: W, h: H, note };
  }
  PC.register('sankey', sankey);

  const api = { flows, level, draw, SK };
  root.PivotChartFlux = api;
  if (node) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
