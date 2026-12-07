/* Blocs StatsKit comme types de graphique du tableau croisé : barres, barres empilées, barres en % du total, anneau,
 * pyramide, treemap (en parallèle des types du pivot, sans leurs options d'axes / de tendance : rendu « Convertisseur »).
 * Le tracé vient de StatsKit (vendor/stats-kit, jamais modifié ici). Barres, anneau et pyramide sont du HTML : ils sont
 * placés dans un <foreignObject> avec leur feuille de style EMBARQUÉE (couleurs du thème résolues, hauteurs de ligne
 * fixes), pour que le SVG reste autonome (export) et que sa hauteur soit connue sans mesure. Fonctions pures (Node). */
(function (root) {
  'use strict';
  const node = typeof module !== 'undefined' && module.exports;
  const PC = node ? require('./chart.js') : root.PivotChart;
  const FX = node ? require('./chart-flux.js') : root.PivotChartFlux;
  const NONE = note => ({ svg: '', w: 0, h: 0, note });
  const clamp = (v, a, b) => Math.max(a, Math.min(b, v));
  const TOP = 32, PAD = 10, ROW = 20, MAX_ROWS = 40, MAX_PARTS = 12, AUTRES = 'Autres';
  const NEG = th => th.neg || '#c62828';   // couleur des barres négatives (StatsKit 0.3 : barres divergentes), en clair pour l'export
  const XHTML = 'http://www.w3.org/1999/xhtml', SVGNS = 'http://www.w3.org/2000/svg';

  // Feuille embarquée (préfixée .pvsk : dans la page, une balise <style> est globale)
  function css(th, lbl, donut, row) {
    const P = '.pvsk ', lh = (row || ROW) - 4, bh = lh - 2, fs = lh >= 22 ? 12 : 11;   // pas de ligne : 20 px, jusqu'à 32 dans une tuile haute
    return `.pvsk{box-sizing:border-box;font:${fs}px/16px system-ui,Segoe UI,Arial,sans-serif;color:${th.ink};padding:0 12px}.pvsk *{box-sizing:border-box}`
      + `${P}.sk-ligne{display:flex;align-items:center;gap:6px;height:${lh}px;margin:0 0 4px}`
      + `${P}.sk-lbl{width:${lbl}px;flex-shrink:0;color:${th.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`
      + `${P}.sk-piste{flex:1;min-width:0;display:flex;background:${th.line};border-radius:4px;height:${bh}px;overflow:hidden}`
      + `${P}.sk-barre{height:100%;border-radius:4px;min-width:2px}`
      + `${P}.sk-val{min-width:26px;text-align:right;color:${th.muted};font-weight:bold;flex-shrink:0;white-space:nowrap}`
      + `${P}.sk-legende{display:flex;overflow:hidden;gap:12px;height:16px;margin:0 0 8px;color:${th.muted};white-space:nowrap}`
      + `${P}.sk-legende span{display:inline-flex;align-items:center;gap:5px}`
      + `${P}.sk-legende i,${P}.sk-leg-ligne i{width:11px;height:11px;border-radius:2px;display:inline-block;flex:none}`
      + `${P}.sk-pyr-tete{display:flex;justify-content:space-between;font-weight:bold;height:16px;margin:0 0 4px;white-space:nowrap;overflow:hidden}`
      + `${P}.sk-pyr-ligne{display:flex;align-items:center;height:${lh}px;margin:0 0 4px}`
      + `${P}.sk-pyr-g{flex:1;min-width:0;display:flex;align-items:center;justify-content:flex-end;gap:6px}${P}.sk-pyr-d{flex:1;min-width:0;display:flex;align-items:center;gap:6px}`
      + `${P}.sk-pyr-lbl{width:${lbl}px;flex-shrink:0;text-align:center;color:${th.muted};white-space:nowrap;overflow:hidden;text-overflow:ellipsis}`
      + `${P}.sk-pyr-barre{height:${bh}px;border-radius:4px;min-width:1px}${P}.sk-pyr-n{min-width:16px;color:${th.muted};white-space:nowrap}`
      + `${P}.sk-donut{display:flex;align-items:center;gap:16px}${P}.sk-donut>svg{width:${donut}px;height:${donut}px;flex:none}`
      + `${P}.sk-leg{flex:1;min-width:0}${P}.sk-leg-ligne{display:flex;align-items:center;gap:6px;font-size:12px;height:18px;margin:0 0 4px;white-space:nowrap;overflow:hidden}`
      + `${P}.sk-svg-2{fill:${th.muted}}${P}.sk-vide{color:${th.muted}}`
      // Barres divergentes (valeurs négatives, StatsKit ≥ 0.3) : axe zéro et barres placées de part et d'autre
      + `${P}.sk-piste-div{position:relative;display:block;overflow:visible}${P}.sk-piste-div .sk-barre{position:absolute;top:0;border-radius:0;min-width:0}`
      + `${P}.sk-zero{position:absolute;top:-2px;bottom:-2px;width:0;border-left:1.5px solid ${th.muted};z-index:1}${P}.sk-neg .sk-val{color:${NEG(th)}}`;
  }
  // (un <svg> dans le HTML — l'anneau — reçoit sa taille EN LIGNE : les règles « svg » de la page hôte ne doivent pas l'étirer)
  const foreign = (c, y, h, html, style, d) => `<foreignObject x="0" y="${y}" width="${c.W}" height="${h}"><div xmlns="${XHTML}" class="pvsk"><style>${style}</style>${html.replace(/<svg viewBox/g, `<svg xmlns="${SVGNS}" style="width:${d}px;height:${d}px;max-width:none;flex:none" viewBox`)}</div></foreignObject>`;
  const lblW = (c, labels) => Math.round(clamp(Math.max(0, ...labels.map(l => String(l).length)) * 6.3 + 4, 56, c.W * 0.34));
  const base = c => ({ palette: c.palette, format: v => c.fm(v), langue: 'fr-BE', legende: true, couleurNegative: NEG(c.th) });
  const notes = (c, extra) => c.collected.notes.concat(extra || []).filter(Boolean).join(' · ');
  // Hauteur totale : celle de la tuile (c.fit) ou celle du contenu ; rows = nombre de lignes de 20 px qui tiennent
  const height = (c, content) => (c.fit ? c.PH + 150 : TOP + content + PAD);
  const fitRows = (c, n, head) => (c.fit ? Math.max(1, Math.min(n, Math.floor((c.PH + 150 - TOP - PAD - head) / ROW))) : Math.min(n, MAX_ROWS));
  // Dans une tuile, les lignes se répartissent sur la hauteur disponible (pas de 20 à 32 px)
  const pitch = (c, shown, head) => (c.fit ? clamp(Math.floor((c.PH + 150 - TOP - PAD - head) / shown), ROW, 32) : ROW);
  const cutNote = (shown, n) => (shown < n ? shown + ' premières lignes sur ' + n + ' (agrandissez la tuile, triez ou filtrez)' : '');
  // Une valeur par ligne du tableau : total de la ligne s'il y a plusieurs colonnes, sinon la seule série
  function simple(res, c) {
    const d = c.collected, multi = d.hasCols && res.cols.length > 1;
    return d.cats.map((x, i) => ({ cle: String(i), libelle: x.label, valeur: multi ? c.num(x.r.tot[d.k]) : d.series[0] ? d.series[0].values[i] : null })).filter(x => x.valeur != null);
  }
  function stacked(c, n) {
    const d = c.collected, valeurs = {};
    d.series.slice(0, n || d.series.length).forEach((s, j) => { valeurs['s' + j] = { libelle: s.name, couleur: c.color(j) }; });
    const items = d.cats.map((x, i) => { const series = {}; let valeur = 0; Object.keys(valeurs).forEach((key, j) => { const v = Math.max(0, d.series[j].values[i] || 0); series[key] = v; valeur += v; }); return { cle: String(i), libelle: x.label, valeur, series }; });
    return { items, series: { valeurs } };
  }

  function bars(mode) {
    return (res, opt, c) => {
      const st = mode === 'barres-empilees' && c.collected.hasCols ? stacked(c) : null;
      let items = st ? st.items : simple(res, c);
      if (!items.length) return NONE('Rien à représenter.');
      const head = st ? 24 : 0, n = items.length, shown = fitRows(c, n, head); items = items.slice(0, shown);
      const html = FX.draw(st ? 'barres-empilees' : mode === 'barres100' ? 'barres100' : 'barres', items, Object.assign(base(c), st ? { series: st.series } : { couleur: c.color(0) }), c.W);
      const row = pitch(c, shown, head), content = head + shown * row, H = height(c, content);
      const def = c.titleBase() + (mode === 'barres100' ? ' (part du total)' : '');
      return { svg: c.wrapSvg(c.title(def) + foreign(c, TOP, H - TOP, html, css(c.th, lblW(c, items.map(x => x.libelle)), 0, row)), H), w: c.W, h: H, note: notes(c, [cutNote(shown, n)]) };
    };
  }
  PC.register('skbar', bars('barres'));
  PC.register('skstack', bars('barres-empilees'));
  PC.register('skbar100', bars('barres100'));

  PC.register('skpyramid', (res, opt, c) => {
    if (c.collected.series.length < 2) return NONE('Pyramide : il faut un champ en colonnes à deux valeurs (ex. Sexe).');
    const st = stacked(c, 2), n = st.items.length, shown = fitRows(c, n, 20), items = st.items.slice(0, shown);
    const html = FX.draw('pyramide', items.slice().reverse(), Object.assign(base(c), { series: st.series }), c.W);   // StatsKit dessine de bas en haut : on garde l'ordre du tableau
    const row = pitch(c, shown, 20), H = height(c, 20 + shown * row);
    return { svg: c.wrapSvg(c.title(c.titleBase()) + foreign(c, TOP, H - TOP, html, css(c.th, lblW(c, items.map(x => x.libelle)), 0, row)), H), w: c.W, h: H, note: notes(c, [cutNote(shown, n), c.collected.series.length > 2 ? 'Deux premières colonnes seulement' : '']) };
  });

  PC.register('skdonut', (res, opt, c) => {
    let items = simple(res, c).filter(x => x.valeur > 0);
    if (!items.length) return NONE('Rien à représenter (aucune valeur positive).');
    const avail = c.fit ? c.PH + 150 - TOP - PAD : 0, max = c.fit ? clamp(Math.floor(avail / 22), 2, MAX_PARTS) : MAX_PARTS, grouped = items.length > max;
    if (grouped) {
      const keep = new Set(items.slice().sort((a, b) => b.valeur - a.valeur).slice(0, max - 1));
      const rest = items.filter(x => !keep.has(x)).reduce((a, x) => a + x.valeur, 0);
      items = items.filter(x => keep.has(x)).concat([{ cle: '__autres', libelle: AUTRES, valeur: rest }]);
    }
    items.forEach((x, i) => { x.couleur = c.color(i); });
    const legH = items.length * 22, D = Math.round(c.fit ? clamp(Math.min(avail, c.W * 0.4), 80, 240) : clamp(c.W * 0.28, 120, 200));
    const H = height(c, Math.max(D, legH)), boxH = H - TOP - PAD;
    const html = FX.draw('donut', items, Object.assign(base(c), { mesure: { unite: c.spec.label.length > 14 ? '' : c.spec.label } }), c.W);
    const centered = `<div style="height:${boxH}px;display:flex;flex-direction:column;justify-content:center">${html}</div>`;
    return { svg: c.wrapSvg(c.title(c.titleBase()) + foreign(c, TOP, H - TOP, centered, css(c.th, 0, D), D), H), w: c.W, h: H, note: notes(c, [grouped ? (max - 1) + ' plus grandes parts, le reste dans « ' + AUTRES + ' »' : '']) };
  });

  PC.register('sktreemap', (res, opt, c) => {
    const all = simple(res, c).filter(x => x.valeur > 0), items = all.slice().sort((a, b) => b.valeur - a.valeur).slice(0, 60);
    if (!items.length) return NONE('Rien à représenter (aucune valeur positive).');
    const { th, W } = c, H = c.fit ? c.PH + 150 : clamp(c.PH + 150, 320, 720), iw = W - 12, ih = Math.max(60, H - TOP - 8);
    const e = clamp(520 / iw, 0.45, 1.45), vh = ih / iw * 100;
    const m = /^<svg[^>]*>([\s\S]*)<\/svg>$/.exec(FX.draw('treemap', items, Object.assign(base(c), { ratio: vh / e }), iw));
    if (!m) return NONE('Rien à représenter (aucune valeur positive).');
    const body = m[1].replace(/class="sk-tuile"/g, `stroke="${th.bg}" stroke-width="0.4"`);
    const inner = c.title(c.titleBase()) + `<svg x="6" y="${TOP}" width="${c.r1(iw)}" height="${c.r1(ih)}" viewBox="0 0 100 ${c.r1(vh)}" preserveAspectRatio="none">${body}</svg>`;
    return { svg: c.wrapSvg(inner, H), w: W, h: H, note: notes(c, [all.length > 60 ? '60 plus grandes valeurs' : '', 'Surface proportionnelle à la valeur (lignes à valeur positive)']) };
  });

  const api = { css };
  root.PivotChartStats = api;
  if (node) module.exports = api;
})(typeof globalThis !== 'undefined' ? globalThis : window);
