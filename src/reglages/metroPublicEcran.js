/**
 * Réglages > Services et relais : cadre « Couche Métro publique » (essai du 09/12/2026).
 *
 *  - Source de la couche vue par une personne NON connectée : MobiGIS (défaut) ou UrbIS direct (UrbIS Vector, types MS et MT).
 *    Réglage de CET appareil seulement (localStorage, src/ditpDiovPublicLayer.js) ; les autres utilisateurs ne changent pas.
 *  - « Comparer » : lit les deux sources et le contour de la Région dans les deux services (ancien : UrbIS Adm, nouveau : UrbIS Vector).
 *    Lecture seule : rien n'est écrit nulle part.
 *
 * Le cadre est inséré par src/reglages/serveur.js (droit « utilisateurs »).
 */
(function () {
const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

const COUCHE = () => AMGT4CEM_DitpDiovPublicLayer; // « const » global : pas une propriété de window
const CFG = () => AMGT4CEM_CONFIG.ditpDiovPublic || {};

// ---------------------------------------------------------------------------------------------- géométrie (Lambert 72, mètres)

/** Surface et centre de l'anneau extérieur (formule du lacet). */
function mesurer(anneau) {
  let a = 0; let cx = 0; let cy = 0;
  for (let i = 0; i < anneau.length - 1; i++) {
    const [x0, y0] = anneau[i]; const [x1, y1] = anneau[i + 1];
    const c = x0 * y1 - x1 * y0;
    a += c; cx += (x0 + x1) * c; cy += (y0 + y1) * c;
  }
  a /= 2;
  if (Math.abs(a) < 1e-9) { // contour sans surface : moyenne des sommets
    const n = anneau.length || 1;
    return { aire: 0, cx: anneau.reduce((s, p) => s + p[0], 0) / n, cy: anneau.reduce((s, p) => s + p[1], 0) / n };
  }
  return { aire: Math.abs(a), cx: cx / (6 * a), cy: cy / (6 * a) };
}

function objet(feature) {
  const p = feature.properties || {};
  const C = COUCHE();
  const anneau = feature.geometry.coordinates[0];
  return { type: p.type, nom: C._cleanName(p.name_fr), nomNl: C._cleanName(p.name_nl), nbPoints: anneau.length, ...mesurer(anneau) };
}

const norm = (t) => String(t || '').trim().toLowerCase();
const pct = (x) => `${(Math.round(x * 10) / 10).toString().replace('.', ',')} %`;
const metres = (x) => `${(Math.round(x * 10) / 10).toString().replace('.', ',')} m`;

/** Rapproche les objets des deux sources : même type, centres à moins de 30 m, au plus proche d'abord (un pour un). */
function rapprocher(urbis, mobigis) {
  const paires = []; const prisU = new Set(); const prisM = new Set();
  const candidats = [];
  urbis.forEach((u, i) => mobigis.forEach((m, j) => {
    if (u.type !== m.type) return;
    const d = Math.hypot(u.cx - m.cx, u.cy - m.cy);
    if (d <= 30) candidats.push({ i, j, d });
  }));
  candidats.sort((a, b) => a.d - b.d);
  for (const c of candidats) {
    if (prisU.has(c.i) || prisM.has(c.j)) continue;
    prisU.add(c.i); prisM.add(c.j);
    paires.push({ u: urbis[c.i], m: mobigis[c.j], d: c.d });
  }
  return {
    paires,
    seulUrbis: urbis.filter((_, i) => !prisU.has(i)),
    seulMobigis: mobigis.filter((_, j) => !prisM.has(j)),
  };
}

const compte = (liste) => ({ total: liste.length, MS: liste.filter((o) => o.type === 'MS').length, MT: liste.filter((o) => o.type === 'MT').length });

// ---------------------------------------------------------------------------------------------- lectures

async function lireMobigis() {
  const C = COUCHE(); const cfg = CFG();
  if (!cfg.wfsUrl || !cfg.couche) throw new Error('adresse non configurée (clé « metro »)');
  return C._fetchFeatures(C._regionUrl(cfg), cfg.delaiMs);
}

/** Lit un contour de la Région ; renvoie { polygones, points, bbox } ou lève une Error. */
async function lireContour(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 12000);
  try {
    const r = await fetch(url, { signal: controller.signal });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    const geojson = await r.json();
    let polygones = 0; let points = 0;
    let minx = Infinity; let miny = Infinity; let maxx = -Infinity; let maxy = -Infinity;
    for (const f of geojson.features || []) {
      const g = f.geometry; if (!g) continue;
      const liste = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
      for (const poly of liste) {
        polygones++;
        for (const anneau of poly) for (const [x, y] of anneau) {
          points++; if (x < minx) minx = x; if (x > maxx) maxx = x; if (y < miny) miny = y; if (y > maxy) maxy = y;
        }
      }
    }
    if (!polygones) throw new Error('aucun polygone dans la réponse');
    return { polygones, points, bbox: [minx, miny, maxx, maxy] };
  } catch (err) {
    if (err.name === 'AbortError') throw new Error('pas de réponse en 12 s');
    throw err;
  } finally { clearTimeout(timer); }
}

function urlContourAncien() {
  const f = AMGT4CEM_CONFIG.basemaps && AMGT4CEM_CONFIG.basemaps.flandre && AMGT4CEM_CONFIG.basemaps.flandre.regionBoundary;
  if (!f || !f.wfsUrl) return '';
  const params = new URLSearchParams({ service: 'WFS', version: f.version, request: 'GetFeature', typeName: f.typeName, outputFormat: 'application/json', srsName: AMGT4CEM_CONFIG.businessCRS.epsg });
  return `${f.wfsUrl}?${params.toString()}`;
}

function urlContourNouveau() {
  const cfg = CFG();
  if (!cfg.urbisUrl || !cfg.urbisCoucheRegion) return '';
  const params = new URLSearchParams({ service: 'WFS', version: '2.0.0', request: 'GetFeature', typeNames: cfg.urbisCoucheRegion, outputFormat: 'application/json', srsName: AMGT4CEM_CONFIG.businessCRS.epsg });
  return `${cfg.urbisUrl}?${params.toString()}`;
}

const messageErreur = (err) => (err instanceof TypeError ? 'refusée ou injoignable (CORS ou réseau)' : String(err.message || err));

// ---------------------------------------------------------------------------------------------- comparaison

/**
 * Compare MobiGIS et UrbIS direct, puis les deux services du contour de la Région. Lecture seule.
 * Renvoie { lignes: [{ libelle, urbis, mobigis }], details: [texte], contour: [texte], texte }.
 */
async function comparer() {
  const C = COUCHE();
  const [u, m, cAncien, cNouveau] = await Promise.allSettled([C.lireUrbis(CFG()), lireMobigis(), (async () => { const url = urlContourAncien(); if (!url) throw new Error('adresse non configurée'); return lireContour(url); })(), (async () => { const url = urlContourNouveau(); if (!url) throw new Error('adresse non configurée'); return lireContour(url); })()]);

  const sortie = { lignes: [], details: [], contour: [] };
  const entete = [];
  if (u.status === 'rejected') entete.push(`UrbIS direct : ${messageErreur(u.reason)}`);
  if (m.status === 'rejected') entete.push(`MobiGIS : ${messageErreur(m.reason)}`);
  sortie.details.push(...entete);

  const objU = u.status === 'fulfilled' ? u.value.map(objet) : null;
  const objM = m.status === 'fulfilled' ? m.value.map(objet) : null;
  const cu = objU ? compte(objU) : null; const cm = objM ? compte(objM) : null;
  const val = (c, k) => (c ? String(c[k]) : 'échec');
  sortie.lignes.push({ libelle: 'Objets', urbis: val(cu, 'total'), mobigis: val(cm, 'total') });
  sortie.lignes.push({ libelle: 'Stations (MS)', urbis: val(cu, 'MS'), mobigis: val(cm, 'MS') });
  sortie.lignes.push({ libelle: 'Tunnels (MT)', urbis: val(cu, 'MT'), mobigis: val(cm, 'MT') });

  if (objU && objM) {
    const { paires, seulUrbis, seulMobigis } = rapprocher(objU, objM);
    const identiques = []; const differents = []; const noms = [];
    for (const p of paires) {
      const ecartAire = p.m.aire ? Math.abs(p.u.aire - p.m.aire) / p.m.aire * 100 : (p.u.aire ? 100 : 0);
      if (p.d <= 0.1 && ecartAire <= 0.5) identiques.push(p); else differents.push({ ...p, ecartAire });
      if (norm(p.u.nom) !== norm(p.m.nom) || norm(p.u.nomNl) !== norm(p.m.nomNl)) noms.push(p);
    }
    sortie.lignes.push({ libelle: 'Rapprochés (même endroit)', urbis: String(paires.length), mobigis: String(paires.length) });
    sortie.lignes.push({ libelle: 'Présents d\'un seul côté', urbis: String(seulUrbis.length), mobigis: String(seulMobigis.length) });
    sortie.lignes.push({ libelle: 'Contours différents', urbis: String(differents.length), mobigis: '' });
    sortie.lignes.push({ libelle: 'Noms différents', urbis: String(noms.length), mobigis: '' });
    const nomDe = (o) => `${o.nom || o.nomNl || '(sans nom)'} (${o.type})`;
    if (seulUrbis.length) sortie.details.push(`Seulement dans UrbIS direct (${seulUrbis.length}) : ${seulUrbis.map(nomDe).join(' ; ')}`);
    if (seulMobigis.length) sortie.details.push(`Seulement dans MobiGIS (${seulMobigis.length}) : ${seulMobigis.map(nomDe).join(' ; ')}`);
    if (differents.length) sortie.details.push(`Contours différents (${differents.length}) : ${differents.map((p) => `${nomDe(p.u)} décalage ${metres(p.d)}, surface ${pct(p.ecartAire)}`).join(' ; ')}`);
    if (noms.length) sortie.details.push(`Noms différents (${noms.length}) : ${noms.map((p) => `UrbIS « ${p.u.nom} / ${p.u.nomNl} », MobiGIS « ${p.m.nom} / ${p.m.nomNl} »`).join(' ; ')}`);
    sortie.details.push(`Contours identiques à 10 cm et 0,5 % de surface près : ${identiques.length} sur ${paires.length} rapprochés.`);
  }

  // Contour de la Région : service actuel (UrbIS Adm, couche Mu) et nouveau service (UrbIS Vector, couche Region).
  const ligneContour = (nom, r) => (r.status === 'fulfilled'
    ? `${nom} : lu, ${r.value.polygones} polygone(s), ${r.value.points} points`
    : `${nom} : ÉCHEC, ${messageErreur(r.reason)}`);
  sortie.contour.push(ligneContour('Contour de la Région, service actuel (UrbIS Adm, couche Mu)', cAncien));
  sortie.contour.push(ligneContour('Contour de la Région, nouveau service (UrbIS Vector, couche Region)', cNouveau));
  if (cAncien.status === 'fulfilled' && cNouveau.status === 'fulfilled') {
    const a = cAncien.value.bbox; const b = cNouveau.value.bbox;
    const ecart = Math.max(...a.map((v, i) => Math.abs(v - b[i])));
    sortie.contour.push(`Emprises comparées : écart maximal ${metres(ecart)}.`);
  }

  sortie.texte = [
    `Comparaison des sources de la couche Métro publique (${new Date().toLocaleString('fr-BE')})`,
    ...sortie.lignes.map((l) => `${l.libelle} : UrbIS ${l.urbis}${l.mobigis !== '' ? `, MobiGIS ${l.mobigis}` : ''}`),
    ...sortie.details, ...sortie.contour,
  ].join('\n');
  return sortie;
}

// ---------------------------------------------------------------------------------------------- cadre

/** Texte d'état : dernière lecture de la couche publique et du contour de la Région pendant cette session. */
function etatSession() {
  const L = COUCHE().derniereLecture();
  const noms = { urbis: 'UrbIS direct', region: 'MobiGIS', secours: 'copie de secours du dépôt' };
  const couche = L
    ? `Dernière lecture de la couche publique : ${noms[L.source]}, ${L.nombre} objets${L.raisons.length ? ` (${L.raisons.join(' ; ')})` : ''}.`
    : 'La couche publique n\'a pas été lue pendant cette session (elle ne s\'affiche que sans compte connecté).';
  let e = null;
  try { e = JSON.parse(sessionStorage.getItem('amgt4cem.contourRegion.etat.v1') || 'null'); } catch (err) { /* stockage indisponible */ }
  const contour = e
    ? (e.ok ? `Contour de la Région (découpe des orthophotos de Flandre) : lu, ${e.anneaux} anneaux.` : `Contour de la Région (découpe des orthophotos de Flandre) : ÉCHEC, ${e.raison}.`)
    : 'Contour de la Région : pas encore lu pendant cette session (il l\'est à l\'affichage d\'une orthophoto de Flandre).';
  return `${couche}\n${contour}`;
}

function cadre() {
  const bloc = h('section', { class: 'rgl-bloc rgl-bloc--formulaire' });
  const C = COUCHE();

  const choix = (valeur, titre, aide) => {
    const radio = h('input', { type: 'radio', class: 'rgl-check', name: 'amgt-metro-source', value: valeur });
    radio.checked = C.source() === valeur;
    radio.addEventListener('change', () => { if (radio.checked) { C.definirSource(valeur); majEtat(); } });
    return h('label', { class: 'rgl-row' },
      h('span', { class: 'rgl-row__body' }, h('span', { class: 'rgl-row__text', text: titre }), h('span', { class: 'rgl-row__aide', text: aide })),
      radio);
  };

  const etat = h('p', { class: 'rgl-statut', role: 'status' });
  const majEtat = () => { etat.textContent = etatSession(); };
  majEtat();

  const resultat = h('div', {});
  const statut = h('p', { class: 'rgl-statut', role: 'status', hidden: '' });
  let dernier = null;

  const comparerBtn = h('button', { type: 'button', class: 'rgl-btn', text: 'Comparer' });
  const copierBtn = h('button', { type: 'button', class: 'rgl-btn', text: 'Copier le résultat' });
  copierBtn.hidden = true;

  comparerBtn.addEventListener('click', async () => {
    comparerBtn.disabled = true; copierBtn.hidden = true;
    resultat.textContent = '';
    statut.hidden = false; statut.className = 'rgl-statut'; statut.textContent = 'Lecture des services…';
    try {
      dernier = await comparer();
      statut.hidden = true;
      for (const l of dernier.lignes) {
        resultat.append(h('div', { class: 'rgl-row' }, h('span', { class: 'rgl-row__body' },
          h('span', { class: 'rgl-row__text', text: l.libelle }),
          h('span', { class: 'rgl-row__aide', text: l.mobigis !== '' ? `UrbIS ${l.urbis} · MobiGIS ${l.mobigis}` : `UrbIS ${l.urbis}` }))));
      }
      for (const t of [...dernier.details, ...dernier.contour]) resultat.append(h('p', { class: 'rgl-aide', text: t }));
      copierBtn.hidden = false;
      majEtat();
    } catch (err) {
      statut.className = 'rgl-statut rgl-statut--erreur'; statut.textContent = `Comparaison impossible : ${err.message}`;
    } finally { comparerBtn.disabled = false; }
  });

  copierBtn.addEventListener('click', async () => {
    if (!dernier) return;
    try {
      await navigator.clipboard.writeText(dernier.texte);
      statut.hidden = false; statut.className = 'rgl-statut rgl-statut--ok'; statut.textContent = 'Résultat copié.';
    } catch (err) {
      statut.hidden = false; statut.className = 'rgl-statut rgl-statut--erreur'; statut.textContent = 'Copie impossible : sélectionnez le texte à la main.';
    }
  });

  bloc.append(
    h('h2', { class: 'rgl-bloc__titre', text: 'Couche Métro publique (essai)' }),
    h('p', { class: 'rgl-aide', text: 'Source des stations et tunnels vus sans compte connecté. Réglage de cet appareil seulement : les autres utilisateurs ne changent pas. Pour voir l\'effet, déconnectez-vous puis rechargez la page.' }),
    choix('mobigis', 'MobiGIS', 'Actuelle. Extrait d\'UrbIS par Bruxelles Mobilité.'),
    choix('urbis', 'UrbIS direct (essai)', 'Service UrbIS Vector. Repli : MobiGIS, puis copie du dépôt.'),
    etat,
    h('h2', { class: 'rgl-bloc__titre', text: 'Comparer les deux sources' }),
    h('p', { class: 'rgl-aide', text: 'Lecture seule : rien n\'est écrit nulle part. Teste aussi le contour de la Région dans l\'ancien et le nouveau service.' }),
    resultat, statut,
    h('div', { class: 'rgl-actions' }, comparerBtn, copierBtn));
  return bloc;
}

window.AMGT4CEM_MetroPublicEcran = { cadre, comparer, rapprocher, mesurer, objet };
})();
