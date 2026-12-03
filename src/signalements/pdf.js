/**
 * Rapport PDF d'une entrée (signalement / demande), mise en page « maquette V3 » de Jph (01.12.2026) :
 * en-tête (logo, organisme, référence, version), titre, bloc d'informations, puis rubriques
 * 01 Localisation (extrait du fond UrbIS gris), 02 Description, 03 Relevé photographique ; pied de page.
 * Décision du 02.12.2026 : le rapport est le CONSTAT seul. Le statut de traitement et l'historique n'y figurent pas (ils
 * restent dans l'application) : le rapport ne dépend que de la version de la fiche.
 *
 * Photos : ENTIÈRES (jamais rognées), même largeur pour toutes (100 mm) à gauche, légende et commentaire à droite.
 * Une photo et son commentaire ne sont jamais coupés entre deux pages ; seule une photo plus haute qu'une page est réduite.
 *
 * NS.Pdf.rapport(référence) -> Blob : rapport d'une entrée envoyée, fabriqué sur l'appareil à partir de la fiche et des photos
 * lues sur le serveur (src/rapportPdf.js le dépose ensuite sur le serveur, qui le range sous son nom RAP_…).
 * Bibliothèque : vendor/jspdf (jsPDF, licence MIT), polices standard (codage WinAnsi).
 */
(function () {
const NS = (window.AMGT4CEM_Signalements = window.AMGT4CEM_Signalements || {});

const BLEU = [11, 92, 117];
const ENCRE = [33, 43, 54];
const GRIS = [95, 104, 112];
const FOND = [239, 243, 244];
const FILET = [200, 208, 214];

const W = 210, H = 297, M = 15, TW = W - 2 * M;
const BAS = H - 22; // limite basse du contenu (le pied de page est en dessous)

/** Les polices standard du PDF ne connaissent que le codage WinAnsi : le reste est remplacé par un équivalent lisible. */
const WINANSI = '€‚ƒ„…†‡ˆ‰Š‹ŒŽ‘’“”•–—˜™š›œžŸ';
function txt(v) {
  return Array.from(String(v == null ? '' : v).replace(/[  ]/g, ' ').replace(/→/g, '->'))
    .map((c) => (c.charCodeAt(0) <= 0xff || WINANSI.includes(c) ? c : '?')).join('');
}

const pad = (n) => String(n).padStart(2, '0');
function jour(v) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}
function jourHeure(v) {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${jour(v)} – ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const versionTexte = (v) => `v0.${pad(Number(v) || 1)}`;

const lireDataUrl = (blob) => new Promise((ok, ko) => {
  const r = new FileReader();
  r.onload = () => ok(r.result);
  r.onerror = () => ko(r.error);
  r.readAsDataURL(blob);
});

/** Requête avec délai maximal (réseau de chantier). */
async function telecharger(url, ms) {
  const ctrl = typeof AbortController !== 'undefined' ? new AbortController() : null;
  const minuterie = ctrl ? setTimeout(() => ctrl.abort(), ms || 8000) : null;
  try {
    const r = await fetch(url, { mode: 'cors', cache: 'default', signal: ctrl ? ctrl.signal : undefined });
    if (!r.ok) throw new Error(`HTTP ${r.status}`);
    return await r.blob();
  } finally {
    if (minuterie) clearTimeout(minuterie);
  }
}

// ------------------------------------------------------------------ images

/** Photo vue à travers sa mise en page (rotation, cadre ; src/annotate/layout.js), puis calque d'annotations par-dessus.
 *  Le calque est déjà dans le cadre de la mise en page. Résultat : JPEG, grand côté 1400 px. */
async function photoComposee(blob, mep, calque) {
  const bmp = await createImageBitmap(blob);
  const L = window.AMGT4CEM_Annotate && window.AMGT4CEM_Annotate.Layout;
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const COTE = 1400;
  if (mep && L) {
    const { u, ow, oh } = L.tailleVue(mep, bmp.width, bmp.height, COTE);
    c.width = ow; c.height = oh;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ow, oh);
    ctx.save();
    L.appliquerMep(ctx, mep, u, bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0, u, u * bmp.height / bmp.width);
    ctx.restore();
  } else {
    const k = Math.min(1, COTE / Math.max(bmp.width, bmp.height));
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
  }
  if (bmp.close) bmp.close();
  if (calque) {
    const o = await createImageBitmap(calque);
    ctx.drawImage(o, 0, 0, c.width, c.height);
    if (o.close) o.close();
  }
  return { data: c.toDataURL('image/jpeg', 0.85), w: c.width, h: c.height };
}

let _logo = null;
async function logo() {
  if (!_logo) {
    _logo = (async () => {
      const blob = await telecharger(new URL('./assets/logo-amgt4cem-rapport.png', document.baseURI).href, 5000);
      return lireDataUrl(blob);
    })().catch(() => null);
  }
  return _logo;
}

/**
 * Extrait du fond UrbIS gris centré sur le point (Lambert 72) : 1800 × 700 px pour 180 × 70 mm, niveau 13 de la grille
 * des tuiles (≈ 0,136 m par pixel, soit ≈ 245 × 95 m). Tuiles gardées hors ligne d'abord, puis réseau ; à défaut, une image WMS.
 * Repère du point au centre. null si rien ne charge (pas de réseau…). @returns {{data, res, genres}|null} (genres : tracés dessinés, null si indisponibles)
 */
// Cadre et repère communs avec la fiche : src/carteSignalement.js (mêmes tracés, mêmes mentions).
const CARTE = { l: AMGT4CEM_CarteSignalement.L, h: AMGT4CEM_CarteSignalement.H, z: AMGT4CEM_CarteSignalement.Z, mmL: TW, mmH: 70 };
async function extraitCarte(x, y) {
  if (x == null || y == null) return null;
  const C = typeof AMGT4CEM_CONFIG !== 'undefined' ? AMGT4CEM_CONFIG : null;
  const G = typeof AMGT4CEM_LambertGrid !== 'undefined' ? AMGT4CEM_LambertGrid : null;
  if (!C || !G) return null;
  if (!(C.basemaps && C.basemaps.urbis) && typeof AMGT4CEM_Services !== 'undefined') {
    try { await AMGT4CEM_Services.load(); } catch (err) { return null; }
  }
  const u = C.basemaps && C.basemaps.urbis;
  if (!u) return null;
  const { l: L_, h: H_, z } = CARTE;
  const res = G.resolution(z);
  const c = document.createElement('canvas');
  c.width = L_; c.height = H_;
  const ctx = c.getContext('2d');
  ctx.fillStyle = '#fff';
  ctx.fillRect(0, 0, L_, H_);
  const poser = async (blob, gx, gy, gl, gh) => {
    const b = await createImageBitmap(blob);
    ctx.drawImage(b, gx, gy, gl, gh);
    if (b.close) b.close();
  };
  const parWms = async () => {
    if (!u.url || !u.layers) throw new Error('WMS UrbIS non configuré');
    const dx = (L_ / 2) * res, dy = (H_ / 2) * res;
    const q = new URLSearchParams({
      SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: u.layers, STYLES: '',
      CRS: 'EPSG:31370', BBOX: [x - dx, y - dy, x + dx, y + dy].map((v) => Math.round(v * 100) / 100).join(','),
      WIDTH: String(L_), HEIGHT: String(H_), FORMAT: u.format || 'image/png',
    });
    await poser(await telecharger(`${u.url}${u.url.includes('?') ? '&' : '?'}${q}`, 12000), 0, 0, L_, H_);
  };
  const t = u.tuiles;
  let ok = false;
  if (t && t.type === 'wmts-kvp' && t.url) {
    try {
      const px = (x - G.GRILLE.origine[0]) / res;
      const py = (G.GRILLE.origine[1] - y) / res;
      const T = G.GRILLE.taille;
      const x0 = px - L_ / 2, y0 = py - H_ / 2;
      const sep = t.url.includes('?') ? '&' : '?';
      const urlTuile = (col, row) => `${t.url}${sep}service=WMTS&request=GetTile&version=1.0.0&layer=${encodeURIComponent(t.layer)}&style=`
        + `&tilematrixset=${encodeURIComponent(t.tileMatrixSet)}&tilematrix=${encodeURIComponent(t.tileMatrixSet)}:${z}`
        + `&tilerow=${row}&tilecol=${col}&format=${encodeURIComponent(t.format || 'image/png')}`;
      const HL = typeof AMGT4CEM_HorsLigne !== 'undefined' ? AMGT4CEM_HorsLigne : null;
      const taches = [];
      for (let row = Math.floor(y0 / T); row <= Math.floor((y0 + H_) / T); row++) {
        for (let col = Math.floor(x0 / T); col <= Math.floor((x0 + L_) / T); col++) {
          taches.push((async () => {
            let blob = null;
            try { blob = HL && HL.possede(z, col, row) ? await HL.lire(z, col, row) : null; } catch (err) { blob = null; }
            if (!blob) blob = await telecharger(urlTuile(col, row), 8000);
            await poser(blob, col * T - x0, row * T - y0, T, T);
          })());
        }
      }
      await Promise.all(taches);
      ok = true;
    } catch (err) {
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, 0, L_, H_);
    }
  }
  if (!ok) {
    try { await parWms(); } catch (err) { console.warn('[SIG4CEM] Extrait cartographique indisponible :', err); return null; }
  }
  // Tracés DITP-DIOV (mêmes chemins que la fiche, quatre genres toujours) ; sans eux, le rapport sort quand même et le dit.
  let genres = null;
  try {
    const t = await AMGT4CEM_CarteSignalement.traces(x, y);
    for (const f of t.formes) {
      const chemin = new Path2D(f.d);
      if (f.surface) {
        ctx.globalAlpha = f.opacite;
        ctx.fillStyle = f.couleur;
        ctx.fill(chemin, 'evenodd');
        ctx.globalAlpha = 1;
      }
      ctx.strokeStyle = f.couleur;
      ctx.lineWidth = f.trait;
      ctx.lineJoin = 'round';
      ctx.stroke(chemin);
    }
    genres = t.genres.map((g) => ({ libelle: AMGT4CEM_CarteSignalement.libelle(g), couleur: AMGT4CEM_CarteSignalement.couleur(g) }));
  } catch (err) {
    console.warn('[SIG4CEM] Tracés DITP-DIOV indisponibles pour le rapport :', err);
  }
  // Repère : épingle sur le point (même dessin que la fiche), agrandie.
  const k = 3.2;
  ctx.save();
  ctx.translate(L_ / 2 - 8 * k, H_ / 2 - 22 * k);
  ctx.scale(k, k);
  const p = new Path2D(AMGT4CEM_CarteSignalement.EPINGLE);
  ctx.fillStyle = '#fff';
  ctx.fill(p, 'evenodd');
  ctx.strokeStyle = AMGT4CEM_CarteSignalement.PETROLE;
  ctx.lineWidth = 1.4;
  ctx.lineJoin = 'round';
  ctx.stroke(p);
  ctx.restore();
  return { data: c.toDataURL('image/jpeg', 0.88), res, genres };
}

// ------------------------------------------------------------------ mise en page

/**
 * d = { reference, version, modifieLe, creeLe, redacteur, redacteurTri, titre, typeFr, domaineFr, natureFr,
 *       dateObservation, demandeur, referenceDemandeur, lieu, x, y, description,
 *       photos: [{ commentaire, image: async () => ({data, w, h}) | null }], }
 */
async function dessiner(d) {
  const { jsPDF } = window.jspdf;
  const doc = new jsPDF({ unit: 'mm', format: 'a4' });
  let y = M;

  const police = (taille, gras, couleur) => {
    doc.setFont('helvetica', gras ? 'bold' : 'normal');
    doc.setFontSize(taille);
    doc.setTextColor(...(couleur || ENCRE));
  };
  const ecrire = (t, x, yy, opt) => doc.text(txt(t), x, yy, opt);
  const lignes = (t, largeur) => doc.splitTextToSize(txt(t), largeur);
  const pageSuivante = () => { doc.addPage(); y = M + 4; };
  const place = (h) => { if (y + h > BAS) pageSuivante(); };

  // --- En-tête
  const lg = await logo();
  if (lg) doc.addImage(lg, 'PNG', M, y - 1, 27, 17);
  police(11, true, BLEU);
  ecrire('Bruxelles Mobilité DITP', M + 31, y + 4);
  ecrire('Brussel Mobiliteit DIOV', M + 31, y + 9);
  police(7.5, false, GRIS);
  ecrire('AMGT4CEM', M + 31, y + 13);
  police(8, true, BLEU);
  ecrire((d.natureFr || 'Signalement / demande').toUpperCase(), W - M, y + 2, { align: 'right' });
  police(d.reference ? 18 : 10, true, BLEU);
  ecrire(d.reference || 'Référence attribuée à la réception', W - M, y + (d.reference ? 9 : 8), { align: 'right' });
  police(7.5, false, GRIS);
  const versionLigne = [versionTexte(d.version), d.modifieLe ? `du ${jour(d.modifieLe)}` : '', d.redacteurTri ? `[${d.redacteurTri}]` : ''].filter(Boolean).join(' ');
  ecrire(versionLigne, W - M, y + 13.5, { align: 'right' });
  y += 19;
  doc.setDrawColor(...GRIS);
  doc.setLineWidth(0.25);
  doc.line(M, y, W - M, y);
  y += 10;

  // --- Titre, type – domaine
  police(20, true, ENCRE);
  const titre = lignes(d.titre || d.typeFr || 'Entrée', TW);
  for (const l of titre) { ecrire(l, M, y); y += 8; }
  y -= 2;
  police(10, false, GRIS);
  ecrire([d.typeFr, d.domaineFr].filter(Boolean).join(' – '), M, y + 1.5);
  y += 6;

  // --- Bloc d'informations (deux colonnes)
  const bloc = [
    ["Date d'observation", jour(d.dateObservation) || 'Non renseignée', 'Rédigée par', [d.redacteur, d.redacteurTri ? `[${d.redacteurTri}]` : ''].filter(Boolean).join(' ') || 'Non renseigné'],
    ['Demandeur', d.demandeur || 'Non renseigné', 'Référence chez le demandeur', d.referenceDemandeur || 'Non renseignée'],
  ];
  doc.setFillColor(...FOND);
  doc.rect(M, y, TW, 22, 'F');
  let by = y + 4.5;
  for (const [k1, v1, k2, v2] of bloc) {
    police(7.5, false, GRIS);
    ecrire(k1, M + 4, by);
    ecrire(k2, M + TW / 2 + 2, by);
    police(9, true, ENCRE);
    ecrire(lignes(v1, TW / 2 - 8)[0], M + 4, by + 4);
    ecrire(lignes(v2, TW / 2 - 8)[0], M + TW / 2 + 2, by + 4);
    by += 9.5;
  }
  y += 22 + 6;

  // --- Rubriques
  const rubrique = (num, nom, suite) => {
    place(7 + (suite || 12));
    doc.setFillColor(...BLEU);
    doc.rect(M, y, TW, 7, 'F');
    police(10, true, [255, 255, 255]);
    ecrire(`${num}  ${nom}`, M + 3, y + 4.9);
    y += 7 + 5;
  };
  const paragraphe = (t, taille, couleur) => {
    police(taille || 9.5, false, couleur || ENCRE);
    for (const l of lignes(t, TW - 4)) { place(5); ecrire(l, M + 2, y); y += (taille || 9.5) * 0.45; }
  };

  // 01 Localisation
  rubrique('01', 'Localisation', CARTE.mmH + 10);
  const pos = d.x != null && d.y != null;
  paragraphe([pos ? 'Position cartographique enregistrée' : 'Pas de position cartographique', `Précision du lieu : ${d.lieu || 'non renseignée'}.`].join(' · '));
  y += 2;
  if (pos) {
    const carte = d.carte !== undefined ? d.carte : await extraitCarte(d.x, d.y);
    place(CARTE.mmH + 6);
    if (carte) {
      doc.addImage(carte.data, 'JPEG', M, y, CARTE.mmL, CARTE.mmH);
      doc.setDrawColor(...FILET);
      doc.setLineWidth(0.3);
      doc.rect(M, y, CARTE.mmL, CARTE.mmH);
      // Échelle graphique (50 m) en bas à gauche, sur fond blanc.
      const long = (50 / carte.res) * (CARTE.mmL / CARTE.l); // 50 m au sol, en mm de papier
      doc.setFillColor(255, 255, 255);
      doc.rect(M + 3, y + CARTE.mmH - 8, long + 12, 5.5, 'F');
      doc.setDrawColor(...ENCRE);
      doc.setLineWidth(0.4);
      doc.line(M + 5, y + CARTE.mmH - 4, M + 5 + long, y + CARTE.mmH - 4);
      doc.line(M + 5, y + CARTE.mmH - 5.2, M + 5, y + CARTE.mmH - 2.8);
      doc.line(M + 5 + long, y + CARTE.mmH - 5.2, M + 5 + long, y + CARTE.mmH - 2.8);
      police(6.5, false, ENCRE);
      ecrire('50 m', M + 7 + long, y + CARTE.mmH - 3.2);
      y += CARTE.mmH + 3.5;
      // Légende des genres tracés (pastille + libellé), puis ligne de source : mêmes mentions que la fiche.
      if (carte.genres && carte.genres.length) {
        police(7, false, ENCRE);
        let lx = M;
        for (const g of carte.genres) {
          const c = g.couleur.replace('#', '');
          doc.setFillColor(parseInt(c.slice(0, 2), 16), parseInt(c.slice(2, 4), 16), parseInt(c.slice(4, 6), 16));
          doc.rect(lx, y - 2.3, 2.6, 2.6, 'F');
          ecrire(g.libelle, lx + 4, y);
          lx += 4 + doc.getTextWidth(txt(g.libelle)) + 6;
        }
        y += 4;
      }
      police(6.5, false, GRIS);
      ecrire(carte.genres ? AMGT4CEM_CarteSignalement.SOURCE : AMGT4CEM_CarteSignalement.SOURCE_SANS_TRACES, M, y);
      y += 6;
    } else {
      doc.setFillColor(...FOND);
      doc.setDrawColor(...FILET);
      doc.setLineWidth(0.3);
      doc.rect(M, y, TW, 22, 'FD');
      police(10, true, BLEU);
      ecrire('Extrait cartographique UrbIS', M + 5, y + 7);
      police(8.5, false, GRIS);
      ecrire('Indisponible : le fond de plan n\'a pas pu être chargé à la création du rapport (pas de réseau ?).', M + 5, y + 13);
      y += 22 + 6;
    }
  } else {
    y += 3;
  }

  // 02 Description
  rubrique('02', 'Description');
  if (d.description) paragraphe(d.description);
  else paragraphe('Non renseignée.', 9.5, GRIS);
  y += 5;

  // 03 Relevé photographique
  const PW = 100, ECART = 5, CX = M + PW + ECART, CW = TW - PW - ECART, PAGE_H = BAS - (M + 4);
  const photos = d.photos || [];
  const lirePhoto = async (p) => { try { return await p.image(); } catch (err) { console.warn('[SIG4CEM] Photo non lue pour le PDF :', err); return null; } };
  const hauteurPhoto = (img) => Math.min(PAGE_H, img ? PW * img.h / img.w : 20);
  // Le titre de la rubrique reste sur la page de la première photo (jamais seul en bas de page).
  const premiere = photos.length ? await lirePhoto(photos[0]) : null;
  rubrique('03', 'Relevé photographique', photos.length ? hauteurPhoto(premiere) : 12);
  if (!photos.length) { paragraphe('Aucune photo.', 9.5, GRIS); y += 5; }
  for (const [i, p] of photos.entries()) {
    const img = i === 0 ? premiere : await lirePhoto(p);
    police(9, true, BLEU);
    const legende = lignes(`Photo ${pad(i + 1)}${p.annotee || (img && img.annotee) ? ' (annotée)' : ''}`, CW);
    police(9, false, ENCRE);
    const comm = p.commentaire ? lignes(p.commentaire, CW) : [];
    const hTexte = (legende.length + comm.length) * 4.3 + 2;
    let w = PW, h = img ? PW * img.h / img.w : 20;
    if (h > PAGE_H) { w *= PAGE_H / h; h = PAGE_H; }
    if (y + Math.max(h, hTexte) > BAS) pageSuivante();
    if (img) doc.addImage(img.data, 'JPEG', M, y, w, h);
    else {
      doc.setFillColor(...FOND);
      doc.rect(M, y, PW, h, 'F');
      police(8.5, false, GRIS);
      ecrire('Photo indisponible', M + 4, y + 11);
    }
    let ty = y;
    police(9, true, BLEU);
    for (const l of legende) { ty += 3.2; doc.text(l, CX, ty); ty += 1.1; }
    ty += 1;
    police(9, false, ENCRE);
    for (const l of comm) { ty += 3.2; doc.text(l, CX, ty); ty += 1.1; }
    y += Math.max(h, ty - y) + 6;
  }

  // --- Pied de page (toutes les pages)
  const n = doc.getNumberOfPages();
  const pied = [d.reference || 'Référence attribuée à la réception', `${versionTexte(d.version)}${d.modifieLe ? ` du ${jour(d.modifieLe)}` : ''}`, d.creeLe || d.dateObservation ? `Création : ${jour(d.creeLe || d.dateObservation)}` : ''].filter(Boolean).join(' | ');
  for (let i = 1; i <= n; i++) {
    doc.setPage(i);
    doc.setDrawColor(...GRIS);
    doc.setLineWidth(0.25);
    doc.line(M, H - 15, W - M, H - 15);
    police(7.5, false, GRIS);
    ecrire(pied, M, H - 10.5);
    police(8, true, BLEU);
    ecrire(`${i} / ${n}`, W - M, H - 10.5, { align: 'right' });
    police(7, false, GRIS);
    ecrire(`Rapport édité le ${jourHeure(new Date().toISOString())}`, M, H - 6.5);
  }
  return doc.output('blob');
}

// ------------------------------------------------------------------ données

async function vocabulaire() {
  if (window.AMGT4CEM_BarreActions && AMGT4CEM_BarreActions.vocabulaire) return AMGT4CEM_BarreActions.vocabulaire();
  try { return await (await fetch('./data/signalements/vocabulaire.json')).json(); } catch (err) { return {}; }
}

function libelles(v) {
  const trouve = (liste, code) => ((v && v[liste]) || []).find((x) => x.code === code) || {};
  return {
    fr: (liste, code) => (code ? trouve(liste, code).fr || code : ''),
    type: (code) => trouve('types', code),
  };
}

function commun(f, v) {
  const lib = libelles(v);
  const type = lib.type(f.type);
  return {
    titre: f.titre || '',
    typeFr: type.fr || f.type || '',
    domaineFr: lib.fr('domaines', f.domaine),
    natureFr: lib.fr('natures', f.nature || type.nature),
    _lib: lib,
  };
}

NS.Pdf = {
  /** Rapport d'une entrée envoyée, depuis le serveur (fiche et photos). Connexion requise. */
  async rapport(reference) {
    const appel = (suite, blob) => AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/${suite}`, blob ? { blob: true } : undefined);
    const [f, v] = await Promise.all([appel('fiche'), vocabulaire()]);
    const c = commun(f, v);
    const p = f.provenance || {};
    return dessiner({
      ...c,
      reference,
      version: f.version || 1,
      modifieLe: f.modifieLe || f.recuLe || '',
      creeLe: f.creeLe || '',
      redacteur: f.redacteurNom || f.redacteur || '',
      redacteurTri: f.redacteurTri || '',
      dateObservation: f.dateObservation || '',
      demandeur: p.demandeur || '',
      referenceDemandeur: p.referenceDemandeur || '',
      lieu: f.lieu || '',
      x: f.localisation ? f.localisation.x : null,
      y: f.localisation ? f.localisation.y : null,
      description: f.description || '',
      photos: (Array.isArray(f.pieces) ? f.pieces : []).map((piece) => ({
        commentaire: piece.commentaire || '',
        annotee: !!(piece.annotations && piece.annotations.nom),
        image: async () => {
          if (!piece.nom) return null;
          const [photo, calque] = await Promise.all([
            appel(`photo?nom=${encodeURIComponent(piece.nom)}`, true),
            piece.annotations && piece.annotations.nom ? appel(`photo?nom=${encodeURIComponent(piece.annotations.nom)}`, true).catch(() => null) : null,
          ]);
          return photoComposee(photo, piece.mep || null, calque);
        },
      })),
    });
  },
};

// Pour les essais (page de test locale) : mise en page seule, avec des données déjà prêtes.
NS.Pdf._dessiner = dessiner;
})();
