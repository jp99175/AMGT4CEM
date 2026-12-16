/**
 * Réglages > Avancé > « Sources et stockage » (onglet Carte) : où l'application lit ses données, couche par couche.
 *
 * Reprend la maquette validée le 16/12/2026 (page v19 et ses dix panneaux). Chaque carte de la page est une couche
 * ou un outil de la carte ; le crayon (modification) ou les lunettes (lecture seule) ouvrent son panneau.
 *   - Panneau modifiable : adresses des services externes. « Enregistrer » écrit config/fonds-de-plan/services.json par
 *     le relais (AMGT4CEM_Services.save), après une fenêtre qui demande le code administrateur (gardé le temps de l'onglet).
 *   - Panneau en lecture seule : emplacements des données, fixés par l'application ; « Vérifier » contrôle leur présence.
 *   - « Tester » : interroge le service (GetCapabilities). « Vérifier » : lit l'état du serveur de dépôt (R2).
 * Droit requis : « utilisateurs » (voir serveur.js). Les onglets Saisie et Réglages de la maquette ne sont pas encore construits.
 */
(function () {
const Auth = AMGT4CEM_Auth;

const esc = (t) => String(t == null ? '' : t).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else if (k === 'html') n.innerHTML = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};
const ic = (id, cl) => `<svg class="ico${cl ? ' ' + cl : ''}"><use href="#ss-${id}"/></svg>`;

/** Symboles de la maquette (trait 0,8 à 1,1 px, bleu #0b5c75) : ceux que le registre src/icones.js n'a pas. */
const SYMBOLES = `<svg width="0" height="0" style="position:absolute" aria-hidden="true"><defs>
<symbol id="ss-g" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round"><circle cx="11.5" cy="11.5" r="8.5"/><ellipse cx="11.5" cy="11.5" rx="3.8" ry="8.5"/><path d="M3 11.5h17M4.6 7h13.8M4.6 16h13.8"/></g></symbol>
<symbol id="ss-db" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round"><ellipse cx="11.5" cy="5.5" rx="7" ry="2.8"/><path d="M4.5 5.5v11.5c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8V5.5"/><path d="M4.5 11.2c0 1.6 3.1 2.8 7 2.8s7-1.2 7-2.8"/></g></symbol>
<symbol id="ss-fl" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linejoin="round" stroke-linecap="round"><path d="M5.5 2.5h8.5l4.5 4.5v13.5h-13z"/><path d="M14 2.5V7h4.5"/></g></symbol>
<symbol id="ss-rf" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1.1" stroke-linecap="round" stroke-linejoin="round"><path d="M18.5 8.5A7.5 7.5 0 0 0 5 8"/><path d="M18.8 3.8v4.8h-4.8"/><path d="M4.5 14.5A7.5 7.5 0 0 0 18 15"/><path d="M4.2 19.2v-4.8H9"/></g></symbol>
<symbol id="ss-pn" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="0.9" stroke-linejoin="round" stroke-linecap="round"><path d="M4 19l.8-3.8L15.6 4.4q1-1 2 0l1 1q1 1 0 2L7.8 18.2z"/><path d="M13.8 6.2l3 3"/></g></symbol>
<symbol id="ss-in" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round"><circle cx="11.5" cy="11.5" r="8.5"/><path d="M11.5 10.5v5.5"/><circle cx="11.5" cy="7.4" r=".5"/></g></symbol>
<symbol id="ss-sl" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round"><path d="M4 6h15M4 11.5h15M4 17h15"/><circle cx="8" cy="6" r="1.8" fill="#fff"/><circle cx="15" cy="11.5" r="1.8" fill="#fff"/><circle cx="10" cy="17" r="1.8" fill="#fff"/></g></symbol>
<symbol id="ss-ly" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><path d="M11.5 3.5l8.5 4.3-8.5 4.3L3 7.8z"/><path d="M3 11.6l8.5 4.3 8.5-4.3"/><path d="M3 15.4l8.5 4.3 8.5-4.3"/></g></symbol>
<symbol id="ss-wr" viewBox="0 0 24 24"><g fill="none" stroke="#0b5c75" stroke-width="1" stroke-linecap="round" stroke-linejoin="round"><path d="M14.7 6.3a1 1 0 0 0 0 1.4l1.6 1.6a1 1 0 0 0 1.4 0l3.77-3.77a6 6 0 0 1-7.94 7.94l-6.91 6.91a2.12 2.12 0 0 1-3-3l6.91-6.91a6 6 0 0 1 7.94-7.94l-3.76 3.76z"/></g></symbol>
<symbol id="ss-gl" viewBox="0 0 23 23"><g fill="none" stroke="#0b5c75" stroke-width="0.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="6.3" cy="13.5" r="3.9"/><circle cx="16.7" cy="13.5" r="3.9"/><path d="M10.2 13q1.3-1.1 2.6 0"/><path d="M2.5 12.6L4 7.5h2M20.5 12.6L19 7.5h-2"/></g></symbol>
</defs></svg>`;

const FICHIER_MENU_CONNECTES = 'config/fonds-de-plan/menu-par-defaut-connectes.json';
const MSG_CODE = 'Demandé pour enregistrer sur le serveur. Il n\'est jamais enregistré : il est gardé seulement le temps de cet onglet du navigateur.';

/** Adresse raccourcie pour la page (sans https://, milieu abrégé quand elle est longue), comme sur la maquette. */
function court(url) {
  const u = String(url || '').replace(/^https?:\/\//, '');
  if (u.length <= 56) return u;
  const p = u.split('/');
  return p.length > 3 ? `${p[0]}/…/${p.slice(-2).join('/')}` : u;
}

// ---------------------------------------------------------------------------------------------------------------------
// Contrôles : « Tester » (services) et « Vérifier » (dépôt). Chaque contrôle rend { etat: 'ok'|'ko'|'av', texte }.

/** Interroge un service OGC (GetCapabilities). Le navigateur peut refuser de lire la réponse (CORS) : on le dit. */
async function sonder(url, service, couche) {
  if (!url) return { etat: 'ko', texte: 'adresse non renseignée' };
  const cible = `${url}${url.includes('?') ? '&' : '?'}service=${service}&request=GetCapabilities`;
  const ctl = new AbortController();
  const minuterie = setTimeout(() => ctl.abort(), 15000);
  try {
    const r = await fetch(cible, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return { etat: 'ko', texte: `le service répond une erreur (HTTP ${r.status})` };
    const t = await r.text();
    // Un service peut répondre « 200 » avec un rapport d'erreur (ex. « Service WMS is disabled ») : on le dit.
    if (/ExceptionReport|ServiceExceptionReport/.test(t.slice(0, 600))) {
      const m = t.match(/<(?:[\w-]+:)?(?:ExceptionText|ServiceException)[^>]*>\s*([\s\S]*?)\s*</);
      return { etat: 'ko', texte: `le service répond par une erreur : ${(m ? m[1] : 'rapport d\'exception').replace(/\s+/g, ' ').slice(0, 160)}` };
    }
    if (!couche) return { etat: 'ok', texte: 'le service répond' };
    const nom = String(couche).split(':').pop();
    return t.includes(couche) || t.includes(nom)
      ? { etat: 'ok', texte: 'le service répond, couche trouvée' }
      : { etat: 'av', texte: `le service répond, mais la couche « ${couche} » n'est pas dans sa liste` };
  } catch (err) {
    if (err && err.name === 'AbortError') return { etat: 'ko', texte: 'pas de réponse au bout de 15 s' };
    try { // réponse illisible par le navigateur (CORS) : on sait au moins si le serveur répond
      await fetch(cible, { mode: 'no-cors', signal: ctl.signal, cache: 'no-store' });
      return { etat: 'av', texte: 'le serveur répond, mais le navigateur ne laisse pas lire la réponse (la couche n\'est pas contrôlée)' };
    } catch (err2) {
      return { etat: 'ko', texte: 'injoignable (réseau ou adresse)' };
    }
  } finally { clearTimeout(minuterie); }
}

/** Noms des couches d'un service (GetCapabilities) : { noms: [...] } ou { erreur: '…' }. */
async function lireCouches(url, service) {
  if (!url) return { erreur: 'adresse du service non renseignée' };
  // Selon le serveur, la demande passe sans version, ou seulement avec une version précise : on essaie dans l'ordre.
  const versions = service === 'WMS' ? ['', '1.3.0', '1.1.1'] : service === 'WFS' ? ['', '2.0.0', '1.1.0'] : [''];
  let derniere = 'aucune couche trouvée';
  for (const v of versions) {
    const r = await lireCapacites(url, service, v);
    if (r.noms) return r;
    derniere = r.erreur;
    if (r.reseau) break; // injoignable ou illisible : inutile d'insister
  }
  return { erreur: derniere };
}

async function lireCapacites(url, service, version) {
  const ctl = new AbortController();
  const minuterie = setTimeout(() => ctl.abort(), 20000);
  try {
    const cible = `${url}${url.includes('?') ? '&' : '?'}service=${service}&request=GetCapabilities${version ? `&version=${version}` : ''}`;
    const r = await fetch(cible, { signal: ctl.signal, cache: 'no-store' });
    if (!r.ok) return { erreur: `le service répond une erreur (HTTP ${r.status})`, reseau: true };
    const texte = await r.text();
    const doc = new DOMParser().parseFromString(texte, 'text/xml');
    const enfant = (el, nom) => Array.from(el.children).find((c) => c.localName === nom);
    const tag = service === 'WMTS' ? 'Layer' : service === 'WFS' ? 'FeatureType' : 'Layer';
    const champ = service === 'WMTS' ? 'Identifier' : 'Name';
    let noms = Array.from(doc.getElementsByTagNameNS('*', tag)).map((l) => { const e = enfant(l, champ); return e ? e.textContent.trim() : ''; }).filter(Boolean);
    if (!noms.length) { // lecture de secours : balises de nom repérées dans le texte
      const re = new RegExp(`<(?:[\\w-]+:)?${champ}>\\s*([^<\\s][^<]*?)\\s*</`, 'g');
      noms = Array.from(texte.matchAll(re), (m) => m[1]).filter((n) => n !== 'WMS' && n !== 'WFS' && n !== 'WMTS');
    }
    const uniques = [...new Set(noms)].sort((a, b) => a.localeCompare(b));
    if (uniques.length) return { noms: uniques };
    const racine = doc.documentElement ? doc.documentElement.localName : '?';
    const motif = Array.from(doc.getElementsByTagNameNS('*', 'ExceptionText')).map((e) => e.textContent.trim()).filter(Boolean)[0]
      || Array.from(doc.getElementsByTagNameNS('*', 'ServiceException')).map((e) => e.textContent.trim()).filter(Boolean)[0];
    const code = Array.from(doc.getElementsByTagNameNS('*', 'Exception'))[0];
    const detail = motif || (code && code.getAttribute('exceptionCode')) || texte.replace(/\s+/g, ' ').slice(0, 120);
    return { erreur: `aucune couche trouvée (réponse « ${racine} »${version ? `, version ${version}` : ''} : ${detail.slice(0, 220)})` };
  } catch (err) {
    return { erreur: err && err.name === 'AbortError' ? 'pas de réponse au bout de 20 s' : 'liste non lisible (réseau, adresse ou règle du navigateur)', reseau: true };
  } finally { clearTimeout(minuterie); }
}

async function sonderGeocodeur(url) {
  if (!url) return { etat: 'ko', texte: 'adresse non renseignée' };
  try {
    const r = await fetch(`${url}?spatialReference=31370&language=fr&address=${encodeURIComponent('Rue de la Loi 16')}`, { cache: 'no-store' });
    if (!r.ok) return { etat: 'ko', texte: `le service répond une erreur (HTTP ${r.status})` };
    const d = await r.json();
    const n = Array.isArray(d.result) ? d.result.length : null;
    return n === null ? { etat: 'av', texte: 'le service répond, forme de la réponse inattendue' } : { etat: n ? 'ok' : 'av', texte: n ? 'le service répond (adresse de test trouvée)' : 'le service répond, mais l\'adresse de test n\'est pas trouvée' };
  } catch (err) {
    return { etat: 'ko', texte: 'injoignable ou réponse illisible par le navigateur' };
  }
}

/** Vrai si le service répond qu'il est désactivé (« Service WMS is disabled »), lisible seulement si le navigateur le permet. */
async function serviceDesactive(url, service) {
  if (!url) return false;
  const ctl = new AbortController();
  const minuterie = setTimeout(() => ctl.abort(), 8000);
  try {
    const r = await fetch(`${url}${url.includes('?') ? '&' : '?'}service=${service}&request=GetCapabilities`, { signal: ctl.signal, cache: 'no-store' });
    return /is disabled/i.test((await r.text()).slice(0, 2000));
  } catch (err) { return false; } finally { clearTimeout(minuterie); }
}

/** État du dépôt R2 (null hors connexion). */
async function etatDepot() {
  if (!window.AMGT4CEM_Stockage) return null;
  try { return await AMGT4CEM_Stockage.actualiser(); } catch (err) { return null; }
}

async function lireRoute(route) {
  try { await Auth.call(route, { reponse: true }); return true; } catch (err) { return err && err.status === 404 ? false : null; }
}
const verdict = (ok) => (ok === null ? { etat: 'av', texte: 'non lisible (serveur de dépôt injoignable ?)' } : ok ? { etat: 'ok', texte: 'présent' } : { etat: 'ko', texte: 'absent de R2' });

/** Fichier d'état de la copie de la nappe (nappe-sync) : { etat.json } ou null. */
async function etatNappe() {
  const base = (AMGT4CEM_CONFIG.nappe && AMGT4CEM_CONFIG.nappe.snapshotUrl) || '';
  if (!base) return null;
  try {
    const r = await fetch(`${base.replace(/\/+$/, '')}/nappe/etat.json?t=${Date.now()}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch (err) { return null; }
}
/** Vrai si les isopièzes ont changé depuis le calcul du fichier des intervalles. */
const recalculNecessaire = (e) => !!(e && e.intervalles && e.intervalles.disponible && e.parties && e.parties.isopieses && e.parties.isopieses.sha256
  && e.intervalles.isopiezesSha256 && e.parties.isopieses.sha256 !== e.intervalles.isopiezesSha256);

// ---------------------------------------------------------------------------------------------------------------------
// Panneaux. champs : { cle, lib } modifiable ; { lib, val } lecture seule ; { sousTitre } ; { fichier, lib }.

const SEL = (ouvre, ...fichiers) => ({ ico: 'sl', titre: 'Sélection par défaut', ouvre, lignes: fichiers });

const PANNEAUX = {
  fond: {
    titre: 'Fond de plan UrbIS', modifiable: true,
    champs: [
      { cle: 'urbisTuilesUrl', lib: 'Adresse du service de tuiles (WMTS)' },
      { cle: 'urbisTuilesLayer', lib: 'Nom de la couche de tuiles', liste: { service: 'WMTS', url: 'urbisTuilesUrl' } },
      { cle: 'urbisUrl', lib: 'Adresse du service WMS (repli)' },
      { cle: 'urbisLayers', lib: 'Nom de la couche WMS', liste: { service: 'WMS', url: 'urbisUrl' } },
    ],
    info: 'WMS désactivé par la CIRB (constaté le 16/12/2026) : le serveur répond « Service WMS is disabled », à l\'ancienne adresse comme à BaseMaps. Le repli est donc inactif ; les tuiles (WMTS) assurent l\'affichage. Le repli se réactivera de lui-même si le service revient.',
    bouton: 'Tester',
    controles: (v) => [
      ['Tuiles', () => sonder(v.urbisTuilesUrl, 'WMTS', v.urbisTuilesLayer)],
      ['WMS', () => sonder(v.urbisUrl, 'WMS', v.urbisLayers)],
    ],
  },
  ortho: {
    titre: 'Orthophotos', modifiable: true,
    champs: [
      { cle: 'brucielHistoriqueUrl', lib: 'Bruciel, 1935 à 1996 (WMS)' },
      { cle: 'brucielRecentUrl', lib: 'Photos aériennes UrbIS, 2004 à 2024 (WMS)' },
      { cle: 'flandreUrl', lib: 'Digitaal Vlaanderen, 2000 à 2025 (WMS)' },
      { cle: 'masqueUrl', lib: 'Masque de la Région (WFS)' },
    ],
    blocs: [SEL('ortho', 'config/fonds-de-plan/orthophotos-selection-par-defaut.json')],
    bouton: 'Tester',
    controles: (v) => [
      ['Bruciel', () => sonder(v.brucielHistoriqueUrl, 'WMS')],
      ['UrbIS', () => sonder(v.brucielRecentUrl, 'WMS')],
      ['Digitaal Vlaanderen', () => sonder(v.flandreUrl, 'WMS')],
      ['Masque', () => sonder(v.masqueUrl, 'WFS')],
    ],
  },
  metro: {
    titre: 'Transport public - Métro', modifiable: true,
    champs: [
      { cle: 'metroUrl', lib: 'Adresse du service MobiGIS (WFS)' },
      { cle: 'metroCouche', lib: 'Nom de la couche', liste: { service: 'WFS', url: 'metroUrl' } },
    ],
    bouton: 'Tester',
    controles: (v) => [['MobiGIS', () => sonder(v.metroUrl, 'WFS', v.metroCouche)]],
  },
  topo: {
    titre: 'UrbIS Topo', modifiable: true,
    champs: [{ cle: 'urbisTopoUrl', lib: 'Adresse du service (WFS)' }],
    blocs: [SEL('topo', 'config/urbis-topo/selection-par-defaut.json', 'config/urbis-topo/parametres.json', FICHIER_MENU_CONNECTES)],
    bouton: 'Tester',
    controles: (v) => [['UrbIS Topo', () => sonder(v.urbisTopoUrl, 'WFS')]],
  },
  outilsPublic: {
    titre: 'Outils (public)', modifiable: true,
    champs: [
      { cle: 'geocoderUrl', lib: 'Adresse du géocodeur (recherche d\'adresse)' },
      { fichier: 'config/fonds-de-plan/geocodeur.json', lib: 'Fichier des paramètres fixes' },
    ],
    blocs: [{ ico: 'wr', titre: 'Paramètres envoyés par l\'application', paires: [['address', 'texte saisi dans la recherche'], ['spatialReference', '31370 (Lambert 72)'], ['language', 'fr'], ['Résultats affichés', '5 au maximum']] }],
    info: 'Catalogue GéoBru : <a href="https://geobru-geonetwork.irisnet.be/geonetwork/srv/api/records/88709c80-760c-11ed-9589-00090ffe0001" target="_blank" rel="noopener">fiche du service</a><div class="sp">Un nouveau service « BeSt Address » existe depuis avril 2026 dans le catalogue de la Région.</div>',
    bouton: 'Tester',
    controles: (v) => [['Géocodeur', () => sonderGeocodeur(v.geocoderUrl)]],
  },
  ditp: {
    titre: 'DITP-DIOV', modifiable: false,
    champs: [
      { lib: 'Contours (shapefile)', val: 'prive/geometries/shapefile/polygones/' },
      { lib: 'Attributs', val: 'prive/attributs/ditp-diov.json' },
    ],
    blocs: [SEL('ditp', 'config/ditp-diov/selection-par-defaut.json', 'config/ditp-diov/vocabulaires.json', FICHIER_MENU_CONNECTES)],
    bouton: 'Vérifier',
    controles: () => {
      let e;
      const lire = async () => (e === undefined ? (e = await etatDepot()) : e);
      return [
        ['Contours', async () => { const d = await lire(); return d ? verdict(!!(d.couches && d.couches.polygones)) : verdict(null); }],
        ['Attributs', async () => { const d = await lire(); return d ? verdict(!!(d.attributs && d.attributs['ditp-diov'])) : verdict(null); }],
      ];
    },
  },
  plans: {
    titre: 'Plans patrimoine', modifiable: false,
    champs: [
      { sousTitre: 'INFRAVIEW' },
      { lib: 'Plans d\'ensemble : cadre des planches (genre = planche)', val: 'prive/geometries/shapefile/polygones/' },
      { lib: 'Plans d\'ensemble : attributs des planches', val: 'prive/attributs/plans-patrimoine.json' },
      { lib: 'Plans d\'ensemble : références des planches', val: 'prive/attributs/reperes-planches.json' },
      { lib: 'Plans d\'ensemble : repères de tronçons', val: 'prive/attributs/reperes-troncons.json' },
      { lib: 'Numéros interstation', val: 'prive/attributs/numeros-interstation.json' },
      { sousTitre: 'Autres' },
      { lib: 'Zones à intégrer', val: 'prive/geometries/json/lieux.json' },
      { lib: 'PK validés', val: 'prive/geometries/json/pk.json' },
    ],
    blocs: [SEL('patrimoine', 'config/plans-patrimoine/selection-par-defaut.json', 'config/plans-patrimoine/vocabulaires.json', 'config.js : patrimoine.colorPalette', FICHIER_MENU_CONNECTES)],
    bouton: 'Vérifier',
    controles: () => {
      let e;
      const lire = async () => (e === undefined ? (e = await etatDepot()) : e);
      return [
        ['Planches', async () => { const d = await lire(); return d ? verdict(!!(d.couches && d.couches.polygones)) : verdict(null); }],
        ['Attributs des planches', async () => { const d = await lire(); return d ? verdict(!!(d.attributs && d.attributs['plans-patrimoine'])) : verdict(null); }],
        ['Références des planches', async () => verdict(await lireRoute('/etiquettes/reperes-planches'))],
        ['Repères de tronçons', async () => verdict(await lireRoute('/etiquettes/reperes-troncons'))],
        ['Numéros interstation', async () => verdict(await lireRoute('/etiquettes/numeros-interstation'))],
        ['Zones à intégrer', async () => { const d = await lire(); return d ? verdict(!!d.lieux) : verdict(null); }],
        ['PK validés', async () => verdict(await lireRoute('/geometries/pk'))],
      ];
    },
  },
  geo: {
    titre: 'Géotechnique', modifiable: true,
    champs: [
      { cle: 'eauxUrl', lib: 'Service des stations (WFS)' },
      { cle: 'geologieUrl', lib: 'Service des isopièzes (WFS)' },
      { lib: 'Stations piézométriques', val: 'public/nappe/stations.json' },
      { lib: 'Isopièzes', val: 'public/nappe/isopieses.json' },
      { lib: 'Intervalles colorés', val: 'public/nappe/intervalles.json' },
    ],
    blocs: [SEL('nappe', 'config/nappe/selection-par-defaut.json', 'config/nappe/parametres.json', FICHIER_MENU_CONNECTES)],
    bouton: 'Tester',
    controles: (v) => [
      ['Stations', () => sonder(v.eauxUrl, 'WFS')],
      ['Isopièzes', () => sonder(v.geologieUrl, 'WFS')],
      ['Copie R2', async () => {
        const e = await etatNappe();
        if (!e || !e.parties) return { etat: 'av', texte: 'état de la copie illisible (service nappe-sync injoignable ?)' };
        const manque = ['stations', 'isopieses'].filter((k) => !(e.parties[k] && e.parties[k].disponible));
        const interv = !!(e.intervalles && e.intervalles.disponible);
        if (manque.length || !interv) return { etat: 'ko', texte: `manque : ${[...manque, ...(interv ? [] : ['intervalles'])].join(', ')}` };
        return recalculNecessaire(e) ? { etat: 'av', texte: 'présente, mais les intervalles sont à recalculer (isopièzes mises à jour)' } : { etat: 'ok', texte: 'présente, intervalles à jour' };
      }],
    ],
  },
  pm: {
    titre: 'Points métier', modifiable: false,
    champs: [{ lib: 'Fiches de signalement et demandes', val: 'prive/entrees/signalement-demande/' }],
    blocs: [SEL(null, FICHIER_MENU_CONNECTES)],
    bouton: 'Vérifier',
    controles: () => [['Serveur de dépôt', async () => ((await etatDepot()) ? { etat: 'ok', texte: 'répond (le contenu du dossier des fiches n\'est pas contrôlé ici)' } : { etat: 'ko', texte: 'ne répond pas' })]],
  },
  oc: {
    titre: 'Outils (connecté)', modifiable: false,
    champs: [
      { lib: 'Sondage virtuel : isopièzes et profondeur de la nappe (WFS)', val: (v) => v.geologieUrl },
      { lib: 'Sondage virtuel : stations piézométriques (WFS)', val: (v) => v.eauxUrl },
      { lib: 'Fichier des paramètres fixes', val: 'config/nappe/parametres.json (section sondage)' },
    ],
    blocs: [{ ico: 'wr', titre: 'Paramètres utilisés par l\'application', paires: [['Rayon de recherche des isopièzes et de la profondeur', '300 m'], ['Rayon de recherche des stations', '2000 m'], ['Stations retenues', 'les 3 plus proches'], ['Écart pour interpoler entre isopièzes', '2 m'], ['Position interrogée', 'X et Y du réticule (Lambert 72)']] }],
    info: 'Les adresses des services se modifient dans la carte Géotechnique.<div class="sp">Coupe géologique officielle : <a href="https://geodata.environnement.brussels/client/brugeotool/technical/{x}/{y}" target="_blank" rel="noopener">BrugeoTool</a>, ouvert au point du réticule.</div>',
    bouton: 'Vérifier',
    controles: (v) => [
      ['Isopièzes', () => sonder(v.geologieUrl, 'WFS')],
      ['Stations', () => sonder(v.eauxUrl, 'WFS')],
    ],
  },
};

// ---------------------------------------------------------------------------------------------------------------------
// Page : cartes.

const item = ({ ico = 'g', titre, em, lignes = [], cls = '', plus = '' }) =>
  `<div class="it ${cls}">${ic(ico)}<div class="t"><b>${titre}</b>${em ? ` <em>· ${em}</em>` : ''}${lignes.map((l) => `<i>${esc(l)}</i>`).join('')}${plus}</div></div>`;
const carte = (id, ico, titre, crayon, corps, info) =>
  `<div class="card" data-carte="${id}"><div class="nm">${ic(ico, 'ti')}<span>${esc(titre)}</span><button type="button" class="pen" data-ouvre="${id}" aria-label="${crayon === 'gl' ? 'Voir' : 'Modifier'} : ${esc(titre)}" title="${crayon === 'gl' ? 'Voir (lecture seule)' : 'Modifier'}">${ic(crayon, 'pen')}</button></div>${corps}${info ? `<div class="info">${ic('in')}<div>${info}</div></div>` : ''}</div>`;
const fichierSimple = (titre, chemin, cls = '') => item({ ico: 'db', titre, lignes: [chemin], cls });

function pageHtml(v, recalcul, wmsHs) {
  const publicHtml = [
    carte('fond', 'ly', 'Fond de plan UrbIS', 'pn',
      item({ titre: 'Tuiles WMTS (CIRB)', lignes: [court(v.urbisTuilesUrl), `(nom de la couche : ${v.urbisTuilesLayer})`], cls: 'pd' })
      + item({ titre: 'WMS UrbIS', em: 'repli', lignes: [court(v.urbisUrl), `(nom de la couche : ${v.urbisLayers})`], cls: `l d${wmsHs ? ' cut ko' : ''}`,
        plus: wmsHs ? `<div class="cmt ko">${ic('in')}<span>service désactivé par la CIRB</span></div>` : '' })),
    carte('ortho', 'ly', 'Orthophotos', 'pn',
      item({ titre: 'Bruciel', em: '1935 à 1996', lignes: [court(v.brucielHistoriqueUrl)] })
      + item({ titre: 'Photos aériennes UrbIS', em: '2004 à 2024', lignes: [court(v.brucielRecentUrl)] })
      + item({ titre: 'Digitaal Vlaanderen', em: '2000 à 2025', lignes: [court(v.flandreUrl)] })
      + item({ titre: 'Masque de la Région', em: 'découpe Digitaal Vlaanderen', lignes: [court(v.masqueUrl)], cls: 'l' }),
      'Les services se complètent : aucun n\'est le repli d\'un autre. Le masque limite l\'affichage aux contours de la Région.'),
    carte('metro', 'ly', 'Transport public - Métro', 'pn',
      item({ titre: 'WFS MobiGIS', em: `couche ${esc(String(v.metroCouche).split(':').pop())}`, lignes: [court(v.metroUrl)], cls: 'l' })),
    carte('topo', 'ly', 'UrbIS Topo', 'pn', item({ titre: 'WFS UrbIS Topo', lignes: [court(v.urbisTopoUrl)], cls: 'l' })),
    carte('outilsPublic', 'wr', 'Outils (public)', 'pn',
      item({ titre: 'Recherche d\'adresse', em: 'géocodeur UrbIS', lignes: [court(v.geocoderUrl)], cls: 'l' })),
  ].join('');

  const synchro = (adresse, rythme) => `<div class="sb">${ic('g', 'sv')}<div class="t"><i>${esc(court(adresse))}</i><div class="sy">${ic('rf')}${rythme} <span class="mono">· nappe-sync</span></div></div></div>`;
  const plans = `<div class="it">${ic('ly')}<div class="t"><b>INFRAVIEW</b>
<div class="sb m">${ic('db', 'sv')}<div class="t"><b>Plans d'ensemble (1/500e)</b>
<div class="fe"><span class="de">Cadre des planches</span><i>prive/geometries/shapefile/polygones/</i><i class="ft">filtre : genre = planche</i></div>
<div class="fe"><span class="de">Attributs des planches</span><i>prive/attributs/plans-patrimoine.json</i></div>
<div class="fe"><span class="de">Références des planches</span><i>prive/attributs/reperes-planches.json</i></div>
<div class="fe"><span class="de">Repères de tronçons</span><i>prive/attributs/reperes-troncons.json</i></div></div></div>
<div class="sb">${ic('db', 'sv')}<div class="t"><b>Numéros interstation</b><i>prive/attributs/numeros-interstation.json</i></div></div></div></div>
<div class="it l">${ic('ly')}<div class="t"><b>Autres</b>
<div class="sb m">${ic('db', 'sv')}<div class="t"><b>Zones à intégrer</b><i>prive/geometries/json/lieux.json</i></div></div>
<div class="sb">${ic('db', 'sv')}<div class="t"><b>PK validés</b><i>prive/geometries/json/pk.json</i></div></div></div></div>`;

  const commentaire = recalcul ? `<div class="cmt">${ic('in')}<span>recalcul nécessaire suite à la mise à jour des isopièzes</span></div>` : '';
  const geo = `<div class="it">${ic('db')}<div class="t"><b>Stations piézométriques</b><i>public/nappe/stations.json</i>${synchro(v.eauxUrl, 'chaque jour')}</div></div>
<div class="it">${ic('db')}<div class="t"><b>Isopièzes</b><i>public/nappe/isopieses.json</i>${synchro(v.geologieUrl, 'tous les 30 jours')}</div></div>
<div class="it l${recalcul ? ' cut' : ''}">${ic('db')}<div class="t"><b>Intervalles colorés</b><i>public/nappe/intervalles.json</i>${commentaire}</div></div>`;

  const priveHtml = [
    carte('ditp', 'ly', 'DITP-DIOV', 'gl',
      item({ ico: 'db', titre: 'Contours (shapefile)', lignes: ['prive/geometries/shapefile/polygones/'] })
      + item({ ico: 'db', titre: 'Attributs', lignes: ['prive/attributs/ditp-diov.json'], cls: 'l' })),
    carte('plans', 'ly', 'Plans patrimoine', 'gl', plans, 'Organisation actuelle, à rationaliser plus tard. Le fichier d\'attributs ne concerne que les 36 planches. Les repères de tronçon s\'affichent avec la case des plans d\'ensemble.'),
    carte('geo', 'ly', 'Géotechnique', 'pn', geo, 'La lenteur du service impose d\'en utiliser une copie mise à jour à intervalle régulier ; le fichier de rendu des intervalles se recalcule manuellement quand les isopièzes changent.'),
    carte('pm', 'ly', 'Points métier', 'gl', item({ ico: 'db', titre: 'Fiches de signalement et demandes', lignes: ['prive/entrees/signalement-demande/'], cls: 'l' })),
    carte('oc', 'wr', 'Outils (connecté)', 'gl', item({ titre: 'Sondage virtuel', lignes: [court(v.geologieUrl)], cls: 'l' })),
  ].join('');

  const leg = (i, t) => `<span>${ic(i, 'lg')}${t}</span>`;
  return `<div class="niv">PUBLIC <small>· sans connexion</small></div>${publicHtml}
<div class="niv">PRIVÉ <small>· connecté</small></div>${priveHtml}
<div class="leg">${leg('ly', 'couche de la carte')}${leg('wr', 'outil')}${leg('g', 'service externe')}${leg('db', 'stockage des données (R2 ou autre)')}${leg('fl', 'fichier du site (selon l\'hébergement)')}${leg('rf', 'mise à jour régulière')}<span>trait pointillé : repli</span></div>
<div class="foot">Le crayon ouvre le panneau de modification (test, enregistrement). Les lunettes ouvrent un panneau en lecture seule.</div>`;
}

// ---------------------------------------------------------------------------------------------------------------------
// Panneau.

const AUTRE = '__autre__';
/**
 * Liste déroulante des couches d'un service (remplace la saisie du nom de la couche) : lue dans le service, avec « Autre »
 * pour saisir à la main. `inp` reste la valeur de référence du champ (enregistrement, annulation, test).
 */
function listeCouches(c, inp, saisies, majEtat) {
  const boite = h('div', { class: 'cl' });
  const sel = h('select', { class: 'cl-sel', 'aria-label': c.lib });
  const rond = h('button', { type: 'button', class: 'ib cl-rf', 'aria-label': 'Actualiser la liste', title: 'Actualiser la liste', html: ic('rf') });
  const note = h('div', { class: 'cl-note' });
  let noms = [];
  const afficher = () => {
    const val = inp.value.trim();
    sel.textContent = '';
    const liste = noms.includes(val) || !val ? noms : [val, ...noms];
    for (const n of liste) sel.append(h('option', { value: n, text: n === val && !noms.includes(n) ? `${n} (valeur actuelle)` : n }));
    sel.append(h('option', { value: AUTRE, text: 'Autre (saisir à la main)…' }));
    const libre = !noms.length;
    sel.value = libre ? AUTRE : (val || noms[0]);
    inp.hidden = !libre;
    if (sel.value !== AUTRE && !val) { inp.value = sel.value; majEtat(); }
  };
  sel.addEventListener('change', () => {
    if (sel.value === AUTRE) { inp.hidden = false; inp.focus(); } else { inp.hidden = true; inp.value = sel.value; majEtat(); }
  });
  const charger = async () => {
    note.textContent = 'Lecture de la liste…';
    const urlSrv = (saisies[c.liste.url] ? saisies[c.liste.url].value : '');
    const r = await lireCouches(urlSrv.trim(), c.liste.service);
    if (r.noms) { noms = r.noms; note.textContent = `${noms.length} couche${noms.length > 1 ? 's' : ''} lue${noms.length > 1 ? 's' : ''} dans le service`; } else { noms = []; note.textContent = `Liste non disponible : ${r.erreur}. Saisie à la main.`; }
    afficher();
  };
  rond.addEventListener('click', charger);
  // l'annulation et l'enregistrement remettent la valeur : la liste suit
  inp.addEventListener('amgt-sync', afficher);
  boite.append(h('div', { class: 'cl-lig' }, sel, rond), inp, note);
  afficher();
  charger();
  return boite;
}

function panneauDom(id, v, fermer, rafraichirPage) {
  const def = PANNEAUX[id];
  const I = AMGT4CEM_Icones;
  const saisies = {};
  const racine = h('div', { class: 'pan', role: 'region', 'aria-label': def.titre });

  const btnIcone = (svg, titre, onClick) => {
    const b = h('button', { type: 'button', class: 'ib', 'aria-label': titre, title: titre, html: svg });
    b.addEventListener('click', onClick);
    return b;
  };
  const msg = h('div', { class: 'msg', hidden: '' });
  const dire = (t, k) => { msg.textContent = t || ''; msg.hidden = !t; msg.className = `msg${k ? ' ' + k : ''}`; };

  const entete = h('div', { class: 'ph' }, h('b', { text: def.titre }));
  const btnAnnuler = def.modifiable ? btnIcone(I.svg('annuler'), 'Annuler les modifications', () => { for (const [cle, inp] of Object.entries(saisies)) { inp.value = v[cle] || ''; inp.classList.remove('mod'); inp.dispatchEvent(new Event('amgt-sync')); } majEtat(); dire(''); }) : null;
  const btnEnreg = def.modifiable ? btnIcone(I.svg('disquette'), 'Enregistrer sur le serveur', () => enregistrer()) : null;
  if (def.modifiable) entete.append(btnAnnuler, btnEnreg);
  entete.append(btnIcone(I.svg('fermer'), 'Fermer', fermer));
  racine.append(entete);

  const modifiees = () => Object.keys(saisies).filter((c) => saisies[c].value.trim() !== String(v[c] || '').trim());
  const majEtat = () => {
    if (!def.modifiable) return;
    const n = modifiees().length;
    btnAnnuler.disabled = !n; btnEnreg.disabled = !n;
    for (const [cle, inp] of Object.entries(saisies)) inp.classList.toggle('mod', inp.value.trim() !== String(v[cle] || '').trim());
  };

  for (const c of def.champs) {
    if (c.sousTitre) { racine.append(h('div', { class: 'sect', html: `${ic('ly')}${esc(c.sousTitre)}` })); continue; }
    if (c.fichier) { racine.append(h('div', { class: 'ln fix', html: `<em>${esc(c.lib)}</em><i>${esc(c.fichier)}</i>` })); continue; }
    const champ = h('label', { class: `fl${c.cle ? '' : ' ro'}` }, h('span', { text: c.lib }));
    if (c.cle) {
      const inp = h('input', { type: 'text', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false' });
      inp.value = v[c.cle] || '';
      inp.addEventListener('input', majEtat);
      saisies[c.cle] = inp;
      if (c.liste) champ.append(listeCouches(c, inp, saisies, majEtat)); else champ.append(inp);
    } else {
      champ.append(h('div', { text: typeof c.val === 'function' ? c.val(v) : c.val }));
    }
    racine.append(champ);
  }

  for (const b of def.blocs || []) {
    const titre = h('div', { class: 'st' });
    if (b.ouvre) {
      const lien = h('a', { class: 'lk', href: `home.html?page=carto&selecteur=${b.ouvre}`, 'aria-label': 'Ouvrir l\'écran de sélection sur la carte', title: 'Ouvrir l\'écran de sélection sur la carte', html: ic(b.ico) });
      titre.append(lien);
    } else titre.insertAdjacentHTML('beforeend', `<span class="lk">${ic(b.ico)}</span>`);
    titre.append(document.createTextNode(b.titre));
    const bloc = h('div', { class: 'sel' }, titre);
    for (const f of b.lignes || []) bloc.append(h('div', { class: 'ln', html: `<i>${esc(f)}</i>` }));
    for (const [cap, val] of b.paires || []) bloc.append(h('div', { class: 'ln', html: `<em>${esc(cap)}</em><i>${esc(val)}</i>` }));
    racine.append(bloc);
  }
  if (def.info) racine.append(h('div', { class: 'ron', html: `${ic('in')}<div>${def.info}</div>` }));

  const res = h('div', { class: 'res', 'aria-live': 'polite' });
  const bouton = h('button', { type: 'button', class: 'btn', html: `${ic('rf')}${esc(def.bouton)}` });
  bouton.addEventListener('click', async () => {
    bouton.disabled = true; res.textContent = ''; dire('');
    // Les contrôles lisent les valeurs saisies à l'écran (on teste avant d'enregistrer).
    const vals = { ...v }; for (const [c, inp] of Object.entries(saisies)) vals[c] = inp.value.trim();
    await Promise.all(def.controles(vals).map(async ([nom, f]) => {
      const ligne = h('span', { text: `${nom} : …` }); res.append(ligne);
      let r;
      try { r = await f(); } catch (err) { r = { etat: 'ko', texte: String(err && err.message ? err.message : err) }; }
      ligne.className = r.etat === 'ko' ? 'ko' : r.etat === 'av' ? 'av' : 'ok';
      ligne.textContent = '';
      ligne.insertAdjacentHTML('afterbegin', r.etat === 'ok' ? I.svg('coche') : '<b aria-hidden="true">!</b>');
      ligne.append(document.createTextNode(`${nom} : ${r.texte}`));
    }));
    bouton.disabled = false;
  });
  racine.append(bouton, res, msg);

  async function enregistrer() {
    const cles = modifiees();
    if (!cles.length) return;
    const relais = (AMGT4CEM_CONFIG.peLabelAnchorsRelayUrl || '').trim();
    if (!relais) { dire('L\'adresse du relais d\'enregistrement n\'est pas renseignée : voir Réglages > Avancé > Relais d’enregistrement.', 'ko'); return; }
    const code = await AMGT4CEM_PeLabelAnchors.demanderCode(MSG_CODE);
    if (!code) { dire('Enregistrement annulé : le code administrateur n\'a pas été saisi.'); return; }
    btnEnreg.disabled = true; btnAnnuler.disabled = true;
    dire('Enregistrement…');
    try {
      const valeurs = { ...AMGT4CEM_Services.current() };
      for (const c of cles) valeurs[c] = saisies[c].value.trim();
      delete valeurs.relayUrl; // l'adresse du relais n'est pas touchée ici
      await AMGT4CEM_Services.save(valeurs, relais, code);
      Object.assign(v, AMGT4CEM_Services.current());
      for (const [c, inp] of Object.entries(saisies)) { inp.value = v[c] || ''; inp.dispatchEvent(new Event('amgt-sync')); }
      majEtat();
      dire('Enregistré sur le serveur. Le site se met à jour en 1 à 3 minutes : les autres appareils verront la nouvelle valeur après ce délai.', 'ok');
      rafraichirPage();
    } catch (err) {
      dire(err && err.message ? err.message : 'Enregistrement impossible.', 'ko');
      majEtat();
    }
  }
  majEtat();
  return racine;
}

// ---------------------------------------------------------------------------------------------------------------------

async function monter(conteneur) {
  conteneur.textContent = '';
  conteneur.append(h('p', { class: 'rgl-note', text: 'Chargement…' }));
  await AMGT4CEM_Services.load();
  const v = { ...AMGT4CEM_Services.current() };
  const etat = await etatNappe();
  conteneur.textContent = '';

  const racine = h('div', { class: 'ss' });
  racine.insertAdjacentHTML('beforeend', SYMBOLES);
  const zone = h('div');
  racine.append(zone);
  conteneur.append(racine);

  let wmsHs = false;
  const liste = () => {
    zone.textContent = '';
    zone.insertAdjacentHTML('beforeend', pageHtml(v, recalculNecessaire(etat), wmsHs));
    zone.querySelectorAll('[data-ouvre]').forEach((b) => b.addEventListener('click', () => ouvrir(b.getAttribute('data-ouvre'))));
    if (AMGT4CEM_Services.enAttente()) zone.prepend(h('div', { class: 'msg ok', text: 'Un enregistrement récent est en cours de déploiement sur le site (1 à 3 minutes) : les valeurs affichées sont celles que vous avez enregistrées.' }));
  };
  const ouvrir = (id) => {
    zone.textContent = '';
    zone.append(panneauDom(id, v, () => { liste(); window.scrollTo(0, 0); }, () => {}));
    window.scrollTo(0, 0);
  };
  liste();
  // Contrôle du repli WMS en arrière-plan : la page s'affiche d'abord, la croix rouge s'ajoute si le service est désactivé.
  serviceDesactive(v.urbisUrl, 'WMS').then((hs) => { if (hs && zone.querySelector('[data-carte]')) { wmsHs = true; liste(); } });
}

window.AMGT4CEM_SourcesStockage = { ecran: { id: 'sources', titre: 'Sources et stockage', monter } };
})();
