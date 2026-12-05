/**
 * Réglages > Avancé > « Sauvegardes du réseau » (05/12/2026, maquette validée par Jph).
 *
 * Voir, créer et télécharger : droit « attributs » ou « plans » ; restaurer : les deux (le serveur reste seul juge).
 * Chaque sauvegarde est une photo de tout le réseau (shapefile, attributs, zones, étiquettes) prise par le serveur avant chaque
 * grosse écriture ou à la demande (workers/depot/retours.js). La liste « Entités à contrôler » dit ce qu'il faudra vérifier ou
 * refaire si l'on restaure : elle relit les modifications notées au moment où elles se sont faites, sans rien recalculer.
 * « Télécharger » fabrique sur l'appareil le ZIP TECH_Sauvegarde-reseau_AAAAMMJJ_FR.zip, à ranger hors de R2.
 */
(function () {
const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (v === null || v === undefined || v === false) continue;
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v === true ? '' : v);
  }
  for (const c of kids) if (c !== null && c !== undefined && c !== false) n.append(c);
  return n;
};

const JOURS_AVANT_ALERTE = 30; // dernière copie téléchargée trop ancienne
const JOURS_A_REFAIRE = 30; // la liste « À refaire » reste proposée pendant ce délai
const LARGEUR = 344; // largeur de dessin de la ligne du temps
const PAS = 78; // écart entre deux sauvegardes quand la ligne défile
const PETROLE = '#0b5c75';
const PALE = '#a9c6cf';

const GENRES = {
  station: ['station', 'stations'], tunnel: ['tronçon', 'tronçons'], planche: ['planche', 'planches'],
  depot: ['dépôt', 'dépôts'], ouvrage_atypique: ['ouvrage atypique', 'ouvrages atypiques'], autre: ['autre', 'autres'],
};
const NATURES = [
  ['ajout', 'ajout', 'ajouts'], ['contour', 'contour', 'contours'], ['retrait', 'retrait', 'retraits'], ['nom', 'nom modifié', 'noms modifiés'],
  ['attribut', 'attribut modifié', 'attributs modifiés'], ['suppression', 'suppression', 'suppressions'], ['etiquette', 'étiquette', 'étiquettes'],
  ['zone', 'zone dessinée', 'zones dessinées'], ['autre', 'autre changement', 'autres changements'],
];

const pluriel = (n, un, des) => `${n} ${n > 1 ? des : un}`;
const entitesEnTexte = (n) => pluriel(n, 'entité', 'entités');

// ------------------------------------------------------------------ dates (heure de Bruxelles)
function morceaux(iso) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
}
const cetteAnnee = (p) => p.year === morceaux(new Date().toISOString()).year;
/** « 04/12 · 07:40 » (avec l'année si ce n'est pas l'année en cours). */
function jourHeure(iso) {
  const p = morceaux(iso);
  return `${p.day}/${p.month}${cetteAnnee(p) ? '' : `/${p.year.slice(2)}`} · ${p.hour}:${p.minute}`;
}
function estAujourdhui(iso) {
  const p = morceaux(iso); const a = morceaux(new Date().toISOString());
  return p.day === a.day && p.month === a.month && p.year === a.year;
}
/** « 07:40 » si c'est aujourd'hui, sinon « 04/12 · 07:40 ». */
const court = (iso) => (estAujourdhui(iso) ? `${morceaux(iso).hour}:${morceaux(iso).minute}` : jourHeure(iso));
/** « 04/12/2026 à 07:40 » (texte copié : rien n'est sous-entendu). */
const complet = (iso) => { const p = morceaux(iso); return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}`; };

// ------------------------------------------------------------------ historique : quels journaux séparent deux états ?
/**
 * Suite des journaux qui ont mené à un état, du plus récent au plus ancien. `points` : du plus récent au plus ancien.
 * `depart` : indice du premier journal. Un retour à un point saute tout ce qu'il a annulé.
 */
function chemin(points, depart) {
  const suite = [];
  for (let i = depart; i < points.length; i++) {
    const p = points[i];
    const j = p.motif === 'retour' && p.cible ? points.findIndex((x) => x.id === p.cible) : -1;
    if (j > i) { suite.push({ i, sansRetour: true }); i = j; } else suite.push({ i, sansRetour: false });
  }
  return suite;
}

/**
 * Différence entre la situation actuelle et la sauvegarde d'indice `k`.
 * `perdus` : journaux dont les changements sont présents aujourd'hui et pas dans la sauvegarde ;
 * `reviendraient` : changements contenus dans la sauvegarde mais annulés depuis par un retour plus ancien.
 */
function comparer(points, k) {
  const actuel = chemin(points, 0); const vise = chemin(points, k + 1);
  const cle = (s) => `${s.i}${s.sansRetour ? 'r' : ''}`;
  const a = new Set(actuel.map(cle)); const v = new Set(vise.map(cle));
  return { perdus: actuel.filter((s) => !v.has(cle(s))), reviendraient: vise.filter((s) => !a.has(cle(s))) };
}

// ------------------------------------------------------------------ journaux -> entités
function natureDe(texte) {
  const t = texte.toLowerCase();
  if (t.startsWith('zone dessinée') || t.startsWith('zone modifiée') || t.startsWith('zone supprimée')) return 'zone';
  if (t.includes('étiquette')) return 'etiquette';
  if (t.includes('contour')) return 'contour';
  if (t.includes('supprim')) return 'suppression';
  if (t.includes('retiré')) return 'retrait';
  if (t.includes('ajouté') || t.includes('intégrée') || t.includes('revenu')) return 'ajout';
  if (t.includes('nom ')) return 'nom';
  return 'attribut';
}

/** Entité d'une ligne notée avant le 05/12/2026 (journal sans liste d'entités). null : ligne sans entité. */
function entiteDeLigne(ligne, action) {
  if (/^(Fichier remis|Non remis) : /.test(ligne)) return null;
  let m = /^([^:]*?) : (P\d{6,})(?: · (.*))?$/.exec(ligne);
  if (m) { const quoi = m[1].toLowerCase(); return { cle: m[2], id: m[2], genre: '', nom: m[3] || '', quoi, nature: natureDe(quoi) }; }
  m = /^(P\d{6,})(?: · (.*?))? : (.*)$/.exec(ligne);
  if (m) return { cle: m[1], id: m[1], genre: '', nom: m[2] || '', quoi: m[3], nature: natureDe(m[3]) };
  m = /^Zone (dessinée|modifiée|supprimée) : (.*)$/.exec(ligne);
  if (m) return { cle: `zone:${m[2]}`, id: null, genre: 'zone', nom: m[2], quoi: `zone ${m[1]}`, nature: 'zone' };
  if (action === 'etiquettes') {
    m = /^(Ajoutée|Déplacée ou modifiée|Retirée) : (.*)$/.exec(ligne);
    if (m) return { cle: `etiquette:${m[2]}`, id: null, genre: 'étiquette', nom: m[2].split('#')[0], quoi: `étiquette ${m[1].toLowerCase()}`, nature: 'etiquette' };
  }
  return { cle: `ligne:${ligne}`, id: null, genre: '', nom: ligne, quoi: '', nature: 'autre' };
}

/** Ajoute à `liste` (Map cle -> entité) un changement ; le même texte n'est gardé qu'une fois (le plus récent). */
function ajouter(liste, o, date) {
  let e = liste.get(o.cle);
  if (!e) { e = { cle: o.cle, id: o.id, genre: o.genre || '', nom: o.nom || '', zone: String(o.cle).startsWith('zone:'), changements: [] }; liste.set(o.cle, e); }
  if (o.genre) e.genre = o.genre;
  if (o.nom) e.nom = o.nom;
  e.changements = e.changements.filter((c) => c.quoi !== o.quoi);
  e.changements.push({ quoi: o.quoi, nature: o.nature, date });
}

/**
 * Une zone dessinée puis intégrée au shapefile n'est qu'une entité : ses changements d'avant l'intégration prennent le P…
 * reçu alors. On remonte le temps : le lien vaut jusqu'à la création de la zone (le même nom peut resservir ensuite).
 */
function relier(segs) {
  const evenements = segs.flatMap((s) => s.journal.evenements).sort((a, b) => (a.date < b.date ? 1 : -1));
  const liens = new Map(); const remplaces = new Map();
  for (const e of evenements) {
    for (const o of e.objets || []) {
      if (o.deZone) liens.set(`zone:${o.deZone}`, o);
      const l = liens.get(o.cle);
      if (!l) continue;
      remplaces.set(o, { ...o, cle: l.cle, id: l.id, genre: l.genre || o.genre });
      if (o.quoi === 'zone dessinée') liens.delete(o.cle);
    }
  }
  return remplaces;
}

/** Rassemble les entités de segments déjà lus (`segs` : [{ journal, sansRetour }] du plus récent au plus ancien). */
function rassembler(segs, liens = relier(segs)) {
  const liste = new Map();
  let incomplet = false;
  for (const s of [...segs].reverse()) {
    if (s.journal.oublies) incomplet = true;
    for (const e of s.journal.evenements) {
      if (s.sansRetour && e.action === 'retour') continue; // ce que le retour a défait n'est pas un changement présent
      if (e.objets) { if (e.objetsPlus) incomplet = true; for (const o of e.objets) ajouter(liste, liens.get(o) || o, e.date); } else {
        if (e.plus) incomplet = true;
        for (const l of e.lignes || []) { const o = entiteDeLigne(l, e.action); if (o) ajouter(liste, o, e.date); }
      }
    }
  }
  return { liste, incomplet };
}

function fusionner(...listes) {
  const total = new Map();
  for (const l of listes) {
    for (const e of l.values()) for (const c of e.changements) ajouter(total, { cle: e.cle, id: e.id, genre: e.genre, nom: e.nom, quoi: c.quoi, nature: c.nature }, c.date);
  }
  for (const e of total.values()) e.changements.sort((a, b) => (a.date < b.date ? -1 : 1));
  return total;
}

function resumer(liste) {
  const n = {};
  for (const e of liste.values()) for (const nature of new Set(e.changements.map((c) => c.nature))) n[nature] = (n[nature] || 0) + 1;
  return NATURES.filter(([c]) => n[c]).map(([c, un, des]) => pluriel(n[c], un, des)).join(' · ');
}

/** Les entités les plus récemment touchées d'abord. */
const triees = (liste) => [...liste.values()].sort((a, b) => {
  const da = a.changements[a.changements.length - 1].date; const db = b.changements[b.changements.length - 1].date;
  return da === db ? String(a.cle).localeCompare(String(b.cle)) : da < db ? 1 : -1;
});

const nomGenre = (g) => (!g ? '' : GENRES[g] ? GENRES[g][0] : g.replace(/_/g, ' '));
function titreEntite(e) {
  const tete = e.id || (e.zone ? 'Zone' : e.genre === 'planche' ? 'Planche' : e.genre === 'étiquette' ? 'Étiquette' : '');
  const genre = e.genre === 'zone' || (!e.id && (e.genre === 'planche' || e.genre === 'étiquette')) ? '' : nomGenre(e.genre);
  return { tete, suite: [genre, e.nom].filter(Boolean).join(' ') };
}

function enTexte(liste) {
  return triees(liste).map((e) => {
    const t = titreEntite(e);
    return `- ${[t.tete, t.suite].filter(Boolean).join(' · ')} : ${e.changements.map((c) => `${c.quoi || 'modifiée'} (${jourHeure(c.date)})`).join(' ; ')}`;
  });
}

// ------------------------------------------------------------------ libellés
function libelle(points, p) {
  if (p.motif === 'manuel') return 'Sauvegarde manuelle';
  if (p.motif === 'appliquer') return 'Avant intégration au shapefile';
  if (p.motif === 'depot') return 'Avant dépôt d\'un shapefile';
  if (p.motif === 'restauration') return 'Avant restauration d\'anciens contours';
  if (p.motif === 'retour') {
    const c = points.find((x) => x.id === p.cible);
    return c ? `Avant restauration au ${jourHeure(c.date)}` : 'Avant une restauration';
  }
  return p.libelle || 'Sauvegarde';
}

// ------------------------------------------------------------------ fichiers
/** Lit la photo d'un point (même format que workers/depot/retours.js). */
function desassembler(octets) {
  const dec = new TextDecoder();
  if (dec.decode(octets.subarray(0, 8)) !== 'AMGTPT1\n') throw new Error('Sauvegarde illisible.');
  const n = new DataView(octets.buffer, octets.byteOffset, octets.byteLength).getUint32(8, false);
  const entete = JSON.parse(dec.decode(octets.subarray(12, 12 + n)));
  let pos = 12 + n;
  const fichiers = [];
  for (const f of entete.fichiers) {
    if (f.absent) continue;
    if (pos + f.taille > octets.length) throw new Error('Sauvegarde incomplète.');
    fichiers.push({ nom: f.nom, octets: octets.subarray(pos, pos + f.taille) }); pos += f.taille;
  }
  return { entete, fichiers };
}

function lisezMoi(entete) {
  return [
    'Sauvegarde du réseau AMGT4CEM',
    '',
    `État du ${jourHeure(entete.date)} (${entete.libelle}, ${entete.par}). Nombre d'objets du shapefile : ${entete.objets}.`,
    `Prochain identifiant P… à ce moment : ${entete.prochainP || '—'}.`,
    '',
    'shapefile/    le shapefile des polygones (Lambert 72)',
    'attributs/    attributs des objets (stations, tunnels, dépôts, ouvrages, planches)',
    'lieux.json    zones dessinées',
    'etiquettes/   étiquettes et repères des plans (absent = pas encore écrit à cette date)',
    'historique.json   les modifications notées par l\'application',
    '',
    'Les fiches de signalement et leurs photos ne sont pas dans cette sauvegarde.',
    'Dans l\'application : Réglages > Avancé > Sauvegardes du réseau.',
    'Depuis ce fichier : seul le shapefile se redépose (Réglages > Adaptations de plans > Déposer un shapefile).',
    'Les autres fichiers ne se rechargent pas encore par un bouton.',
    '',
  ].join('\r\n');
}

const messageServeur = (err) => (err.status === 404 && /Route inconnue/.test(err.message) ? 'Le serveur de dépôt n\'est pas encore à jour : réessayez dans quelques minutes.' : err.message);

function enregistrer(blob, nom) {
  const a = h('a', { href: URL.createObjectURL(blob), download: nom });
  document.body.append(a); a.click(); a.remove();
  setTimeout(() => URL.revokeObjectURL(a.href), 60000);
}

/** Télécharge la sauvegarde `id` en ZIP et note ce téléchargement. Renvoie le nom du fichier. */
async function telechargerPoint(id) {
  const reponse = await AMGT4CEM_Auth.call(`/geometries/retours/${id}/photo`, { reponse: true });
  const { entete, fichiers } = desassembler(new Uint8Array(await reponse.arrayBuffer()));
  const historique = await AMGT4CEM_Auth.call('/geometries/retours/historique');
  const enc = new TextEncoder();
  const entrees = fichiers.map((f) => ({ name: f.nom, data: f.octets }));
  entrees.push({ name: 'historique.json', data: enc.encode(JSON.stringify(historique, null, 1)) });
  entrees.push({ name: 'LISEZ-MOI.txt', data: enc.encode(lisezMoi(entete)) });
  const p = morceaux(entete.date);
  const nom = `TECH_Sauvegarde-reseau_${p.year}${p.month}${p.day}_FR.zip`;
  enregistrer(AMGT4CEM_Signalements.Zip.build(entrees), nom);
  await AMGT4CEM_Auth.call('/geometries/retours/telechargement', { method: 'POST', body: { id } });
  return nom;
}

async function copier(texte) {
  try { await navigator.clipboard.writeText(texte); return true; } catch (err) { /* repli */ }
  const z = h('textarea', { style: 'position:fixed;top:0;left:0;opacity:0' });
  z.value = texte; document.body.append(z); z.select();
  let ok = false;
  try { ok = document.execCommand('copy'); } catch (err) { ok = false; }
  z.remove();
  return ok;
}

// ------------------------------------------------------------------ dessin
function icone(nom, opt) {
  const s = h('span', { class: 'rgl-sv__ic', 'aria-hidden': 'true' });
  if (window.AMGT4CEM_Icones) s.innerHTML = AMGT4CEM_Icones.svg(nom, opt);
  return s;
}

function bouton(texte, opt = {}) {
  const b = h('button', { type: 'button', class: `rgl-sv__btn${opt.classe ? ` ${opt.classe}` : ''}`, 'aria-label': opt.nom }, opt.icone ? icone(opt.icone, opt.trace) : null, texte ? h('span', { class: 'rgl-sv__lib', text: texte }) : null);
  if (opt.clic) b.addEventListener('click', opt.clic);
  return b;
}

const SVG = 'http://www.w3.org/2000/svg';
const s = (tag, attrs) => { const n = document.createElementNS(SVG, tag); for (const [k, v] of Object.entries(attrs || {})) n.setAttribute(k, v); return n; };

/**
 * Ligne du temps au formalisme du synoptique : les sauvegardes sont des stations, la partie non sauvegardée a un trait-tillé,
 * ce qui serait perdu en restaurant la sauvegarde choisie est pâli. `vus` : sauvegardes de la plus ancienne à la plus récente.
 */
function dessinerLigne(vus, choisi, choisir) {
  const n = vus.length + 1; // + « maintenant »
  const defile = n > 4;
  const largeur = defile ? 46 + (n - 1) * PAS + 62 : LARGEUR;
  const x = (i) => (n === 1 ? 282 : defile ? 46 + i * PAS : 46 + (i * 236) / (n - 1));
  const y = 74;
  const sel = vus.findIndex((p) => p.id === choisi);
  const svg = s('svg', { viewBox: `0 0 ${largeur} 106`, class: 'rgl-sv__ligne', role: 'group', 'aria-label': 'Ligne du temps des sauvegardes' });
  svg.style.width = `${(largeur / LARGEUR) * 100}%`;
  const trait = (a, b, couleur) => svg.append(s('path', { d: `M${a} ${y}H${b}`, stroke: couleur, 'stroke-width': 10, fill: 'none' }));
  const xSel = sel < 0 ? x(n - 1) : x(sel);
  trait(0, xSel, PETROLE);
  trait(xSel, x(n - 1), PALE);
  svg.append(s('path', { d: `M${vus.length ? x(vus.length - 1) : 0} ${y}H${x(n - 1)}`, stroke: '#fff', 'stroke-width': 3.4, 'stroke-dasharray': '6 6', fill: 'none' }));
  for (let i = 0; i < n; i++) {
    const p = vus[i] || null; // null : « maintenant »
    const perdu = sel >= 0 && i > sel; const on = i === sel;
    const g = s('g', p ? { class: 'rgl-sv__station', tabindex: '0', role: 'button', 'aria-label': `Sauvegarde du ${jourHeure(p.date)}`, 'aria-pressed': on ? 'true' : 'false', 'data-id': p.id } : { class: 'rgl-sv__maintenant' });
    if (p) g.append(s('rect', { x: x(i) - 22, y: 6, width: 44, height: 98, fill: 'transparent' }));
    g.append(s('circle', { cx: x(i), cy: y, r: on ? 12 : 7.5, fill: on ? PETROLE : '#fff', stroke: on ? '#fff' : perdu ? PALE : PETROLE, 'stroke-width': on ? 2.5 : 3.5 }));
    if (on) g.append(s('circle', { cx: x(i), cy: y, r: 14.5, fill: 'none', stroke: PETROLE, 'stroke-width': 2 }));
    const t = s('text', { transform: `translate(${x(i) - 2} ${y - 18}) rotate(-40)`, 'font-size': 12.5, fill: on ? PETROLE : perdu ? '#9aa1a8' : '#2b3238', 'font-weight': on ? 700 : 400 });
    t.textContent = p ? jourHeure(p.date) : 'maintenant';
    g.append(t);
    if (p && p.motif === 'manuel' && window.AMGT4CEM_Icones) {
      const d = s('g', { transform: `translate(${x(i) - 7} ${y + 15})`, color: PETROLE, class: 'rgl-sv__manuelle' });
      d.innerHTML = AMGT4CEM_Icones.svg('disquette', { taille: 14, trait: 1.5 });
      g.append(d);
    }
    if (p) {
      g.addEventListener('click', () => choisir(p.id));
      g.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); choisir(p.id, true); } });
    }
    svg.append(g);
  }
  return h('div', { class: 'rgl-sv__defile' }, svg);
}

function legende() {
  const l = h('div', { class: 'rgl-sv__legende' },
    h('span', {}, h('i', { class: 'rgl-sv__lg rgl-sv__lg--pale' }), 'perdu si restauré'),
    h('span', {}, h('i', { class: 'rgl-sv__lg rgl-sv__lg--tirets' }), 'non sauvegardé'),
    h('span', {}, icone('disquette', { taille: 13, trait: 1.5 }), 'manuelle'));
  return l;
}

/** Liste d'entités : identifiant, genre et nom, puis chaque changement avec son heure. */
function dessinerListe(liste) {
  const bloc = h('div', { class: 'rgl-sv__liste' });
  for (const e of triees(liste)) {
    const t = titreEntite(e);
    const changements = h('div', { class: 'rgl-sv__changements' });
    for (const c of [...e.changements].sort((a, b) => (a.date < b.date ? -1 : 1))) {
      const p = morceaux(c.date);
      changements.append(h('span', { class: 'rgl-sv__quoi', text: c.quoi.replace(/« /g, '«\u00a0').replace(/ »/g, '\u00a0»') }),
        h('span', { class: 'rgl-sv__heure', text: estAujourdhui(c.date) ? `${p.hour}:${p.minute}` : `${p.day}/${p.month} ${p.hour}:${p.minute}` }));
    }
    bloc.append(h('div', { class: 'rgl-sv__entite' },
      h('div', {}, t.tete ? h('b', { text: t.tete }) : null, t.tete && t.suite ? ' · ' : null, t.suite),
      changements));
  }
  return bloc;
}

// ------------------------------------------------------------------ écran
function monter(conteneur) {
  const R = window.AMGT4CEM_Reglages;
  conteneur.replaceChildren();
  const statut = h('p', { class: 'rgl-statut', role: 'status', hidden: true });
  const corps = h('div', { class: 'rgl-sv' });
  conteneur.append(statut, corps);
  const dire = (texte, type) => {
    statut.hidden = !texte; statut.className = `rgl-statut${type ? ` rgl-statut--${type}` : ''}`; statut.textContent = texte || '';
    if (texte) window.scrollTo(0, 0);
  };
  const chaine = (niveau) => { if (R && R.chaine) R.chaine(niveau); };

  let liste = null; // réponse du serveur
  let choisi = null; // identifiant de la sauvegarde choisie
  let occupe = false;
  let tour = 0; // une lecture dépassée ne doit pas écraser l'affichage
  const ouvertes = new Set(); // sections dépliées
  const journaux = new Map(); // id -> { cle, promesse }

  const points = () => liste.points;
  const indice = (id) => points().findIndex((p) => p.id === id);

  function lireJournal(p) {
    if (!p.modifications) return Promise.resolve({ evenements: [] });
    const connu = journaux.get(p.id);
    if (connu && connu.n === p.modifications) return connu.promesse;
    const promesse = AMGT4CEM_Auth.call(`/geometries/retours/historique/${p.id}`);
    journaux.set(p.id, { n: p.modifications, promesse });
    promesse.catch(() => journaux.delete(p.id));
    return promesse;
  }
  const lireSegments = (segments) => Promise.all(segments.map(async (x) => ({ ...x, journal: await lireJournal(points()[x.i]) })));

  /** Les entités à contrôler pour la sauvegarde `id`, rangées en sections. */
  async function analyser(id) {
    const k = indice(id);
    const { perdus, reviendraient } = comparer(points(), k);
    const [a, b] = await Promise.all([lireSegments(perdus), lireSegments(reviendraient)]);
    const liens = relier([...a, ...b]);
    const recent = rassembler(a.filter((x) => x.i === 0), liens);
    const ancien = rassembler(a.filter((x) => x.i > 0), liens);
    const retour = rassembler(b, liens);
    const sections = [{ cle: 'recent', titre: 'Depuis la dernière sauvegarde', periode: `${court(points()[0].date)} → maintenant`, liste: recent.liste }];
    if (k > 0) sections.push({ cle: 'ancien', titre: 'Modifications antérieures', periode: `${court(points()[k].date)} → ${court(points()[0].date)}`, liste: ancien.liste });
    if (retour.liste.size) sections.push({ cle: 'retour', titre: 'Annulé par une restauration', periode: 'reviendrait avec ce point', liste: retour.liste });
    return {
      sections, total: fusionner(...sections.map((x) => x.liste)), annulees: retour.liste,
      incomplet: recent.incomplet || ancien.incomplet || retour.incomplet, plusAncien: reviendraient.length > 0,
    };
  }

  function boutonCopier(texte) {
    const b = bouton('Copier', { icone: 'copier', classe: 'rgl-sv__btn--copier', trace: { taille: 21 } });
    const lib = b.querySelector('.rgl-sv__lib');
    b.addEventListener('click', async () => {
      const ok = await copier(texte());
      lib.textContent = ok ? 'Copié' : 'Échec';
      setTimeout(() => { lib.textContent = 'Copier'; }, 2000);
    });
    return b;
  }

  /** Exécute une action longue sur un bouton (un seul à la fois). */
  async function agir(b, attente, fn) {
    if (occupe) return;
    occupe = true;
    const lib = b.querySelector('.rgl-sv__lib'); const avant = lib.textContent;
    b.disabled = true; lib.textContent = attente; dire('');
    try { await fn(); } catch (err) { dire(messageServeur(err), 'erreur'); } finally { occupe = false; b.disabled = false; lib.textContent = avant; }
  }

  async function relire() {
    liste = await AMGT4CEM_Auth.call('/geometries/retours');
  }

  const vus = () => points().filter((p) => p.photo).reverse(); // de la plus ancienne à la plus récente

  /** La dernière restauration réussie, si elle est assez récente pour que sa liste « À refaire » reste proposée. */
  function derniereRestauration() {
    const r = points().find((p) => p.motif === 'retour' && p.cible);
    return r && Date.now() - new Date(r.date).getTime() < JOURS_A_REFAIRE * 86400000 ? r : null;
  }

  function carteSituation() {
    const a = liste.actuel;
    const detail = h('div', { class: 'rgl-sv__second' });
    if (a) {
      const g = a.genres || {};
      const mot = (c) => (g[c] ? pluriel(g[c], ...GENRES[c]) : '');
      const autres = Object.keys(g).filter((c) => !GENRES[c]).map((c) => `${g[c]} ${c.replace(/_/g, ' ')}`);
      for (const ligne of [[mot('station'), mot('tunnel')], [mot('planche'), mot('depot')], [mot('ouvrage_atypique')], [mot('autre'), ...autres]]) {
        const t = ligne.filter(Boolean).join(' · ');
        if (t) detail.append(h('div', { text: t }));
      }
    }
    const sauver = bouton('Sauver maintenant', { icone: 'disquette', classe: 'rgl-sv__btn--plein rgl-sv__btn--sauver' });
    sauver.addEventListener('click', () => agir(sauver, 'Sauvegarde…', async () => {
      const p = await AMGT4CEM_Auth.call('/geometries/retours', { method: 'POST', body: {} });
      await relire();
      choisi = p.id;
      principal();
      dire(`Sauvegarde faite : ${jourHeure(p.date)}.`, 'ok');
    }));
    return h('div', { class: 'rgl-sv__carte rgl-sv__situation' },
      h('div', {}, h('div', { class: 'rgl-sv__titre', text: 'Situation actuelle' }), detail,
        a ? h('div', { class: 'rgl-sv__gros', text: entitesEnTexte(a.total) }) : null),
      sauver);
  }

  /** Écran principal. */
  function principal(garderFocus) {
    chaine(null);
    const moi = ++tour;
    corps.replaceChildren();
    if (window.AMGT4CEM_Stockage && AMGT4CEM_Stockage.source() !== 'r2') corps.append(h('p', { class: 'rgl-sv__alerte', text: 'La source de lecture est le dépôt : les sauvegardes ne couvrent que les données de R2.' }));
    const r = derniereRestauration();
    if (r) corps.append(h('div', { class: 'rgl-sv__rappel' }, bouton(`À refaire après la restauration du ${jourHeure(r.date)}`, { icone: 'chevronDroite', trace: { taille: 19 }, clic: () => { if (!occupe) apresRestauration(r.id); } })));
    corps.append(carteSituation());
    const sauvegardes = vus();
    if (!sauvegardes.length) {
      corps.append(h('div', { class: 'rgl-sv__carte' }, dessinerLigne([], null, () => {}), h('p', { class: 'rgl-sv__second', text: 'Aucune sauvegarde pour l\'instant. La première sera prise avec « Sauver maintenant » ou avant la prochaine grosse écriture.' })), pied());
      return;
    }
    if (!sauvegardes.some((p) => p.id === choisi)) choisi = sauvegardes[sauvegardes.length - 1].id;
    const rang = sauvegardes.findIndex((p) => p.id === choisi);
    const p = sauvegardes[rang];
    const choisir = (id, clavier) => { if (occupe || id === choisi) return; choisi = id; dire(''); principal(clavier ? 'station' : null); };
    const aller = (pas, nom) => () => { const q = sauvegardes[rang + pas]; if (q && !occupe) { choisi = q.id; dire(''); principal(nom); } };
    const avant = bouton('', { icone: 'chevronDroite', classe: 'rgl-sv__btn--fleche rgl-sv__btn--avant', nom: 'Sauvegarde précédente', clic: aller(-1, 'avant') });
    const apres = bouton('', { icone: 'chevronDroite', classe: 'rgl-sv__btn--fleche rgl-sv__btn--apres', nom: 'Sauvegarde suivante', clic: aller(1, 'apres') });
    avant.disabled = rang === 0; apres.disabled = rang === sauvegardes.length - 1;
    const ligne = dessinerLigne(sauvegardes, choisi, choisir);
    corps.append(h('div', { class: 'rgl-sv__carte' }, ligne,
      h('div', { class: 'rgl-sv__choix' }, avant,
        h('div', { class: 'rgl-sv__choisie', 'aria-live': 'polite' },
          h('div', { class: 'rgl-sv__titre', text: jourHeure(p.date) }),
          h('div', { class: 'rgl-sv__second', text: libelle(points(), p) }),
          p.objets !== null && p.objets !== undefined ? h('div', { class: 'rgl-sv__second', text: entitesEnTexte(p.objets) }) : null),
        apres),
      legende()));

    const journal = h('div', { class: 'rgl-sv__carte' }, h('div', { class: 'rgl-sv__tete' }, h('div', { class: 'rgl-sv__titre', text: 'Entités à contrôler' })), h('p', { class: 'rgl-sv__second', text: 'Lecture…' }));
    const commandes = barre(p);
    corps.append(journal, commandes, pied());

    // la ligne montre la sauvegarde choisie
    requestAnimationFrame(() => {
      const g = ligne.querySelector(`[data-id="${choisi}"]`);
      if (!g) return;
      if (rang === sauvegardes.length - 1) ligne.scrollLeft = ligne.scrollWidth;
      else { const a = g.getBoundingClientRect(); const b = ligne.getBoundingClientRect(); ligne.scrollLeft += a.left + a.width / 2 - (b.left + b.width / 2); }
      if (garderFocus === 'station') g.focus({ preventScroll: true });
    });
    if (garderFocus === 'avant' || garderFocus === 'apres') { const b = garderFocus === 'avant' ? avant : apres; if (!b.disabled) b.focus({ preventScroll: true }); }

    analyser(p.id).then((a) => { if (moi === tour) remplirJournal(journal, p, a); }, (err) => {
      if (moi !== tour) return;
      journal.querySelector('p').replaceWith(h('div', {}, h('p', { class: 'rgl-statut rgl-statut--erreur', text: `Liste non lue : ${messageServeur(err)}` }), bouton('Réessayer', { classe: 'rgl-sv__btn--discret', clic: () => principal() })));
    });
  }

  function remplirJournal(carte, p, a) {
    const texte = () => {
      const lignes = ['Réseau AMGT4CEM : entités à contrôler',
        `Sauvegarde choisie : ${complet(p.date)} (${libelle(points(), p)})`,
        `Entités : ${p.objets ?? '—'} dans cette sauvegarde, ${liste.actuel ? liste.actuel.total : '—'} actuellement`, ''];
      for (const x of a.sections) lignes.push(`${x.titre} (${x.periode}) : ${entitesEnTexte(x.liste.size)}${x.liste.size ? ` : ${resumer(x.liste)}` : ''}`);
      lignes.push(`Total : ${entitesEnTexte(a.total.size)}`);
      if (a.incomplet) lignes.push('Liste incomplète : certains changements ne sont plus détaillés.');
      if (a.total.size) lignes.push('', ...enTexte(a.total));
      return lignes.join('\n');
    };
    carte.replaceChildren(h('div', { class: 'rgl-sv__tete' }, h('div', { class: 'rgl-sv__titre', text: 'Entités à contrôler' }), boutonCopier(texte)));
    if (a.plusAncien) carte.append(h('p', { class: 'rgl-sv__alerte', text: 'Depuis cette sauvegarde, le réseau a été ramené à un état plus ancien : la restaurer ferait aussi revenir ce qui avait été annulé.' }));
    for (const x of a.sections) {
      const n = x.liste.size;
      const resume = h('span', { class: 'rgl-sv__sec-texte' }, h('b', { text: x.titre }), h('span', { class: 'rgl-sv__second', text: x.periode }), h('span', { text: n ? resumer(x.liste) : 'Aucune modification notée' }));
      const nombre = h('span', { class: 'rgl-sv__nombre' }, h('span', { text: String(n) }), h('small', { text: n > 1 ? 'entités' : 'entité' }));
      const fleche = icone(ouvertes.has(x.cle) ? 'replier' : 'chevronDroite', { taille: 19, trait: 1.3 });
      const tete = h('button', { type: 'button', class: 'rgl-sv__sec-tete', 'aria-expanded': ouvertes.has(x.cle) ? 'true' : 'false' }, resume, nombre, n ? fleche : null);
      const contenu = h('div', { hidden: !(n && ouvertes.has(x.cle)) });
      if (n) contenu.append(dessinerListe(x.liste));
      tete.disabled = !n;
      tete.addEventListener('click', () => {
        const ouvrir = contenu.hidden;
        contenu.hidden = !ouvrir; tete.setAttribute('aria-expanded', ouvrir ? 'true' : 'false');
        if (ouvrir) ouvertes.add(x.cle); else ouvertes.delete(x.cle);
        if (window.AMGT4CEM_Icones) fleche.innerHTML = AMGT4CEM_Icones.svg(ouvrir ? 'replier' : 'chevronDroite', { taille: 19, trait: 1.3 });
      });
      carte.append(h('div', { class: `rgl-sv__section${x.cle === 'recent' ? ' rgl-sv__section--recent' : ''}` }, tete, contenu));
    }
    if (a.sections.length > 1) {
      carte.append(h('div', { class: 'rgl-sv__total' }, h('b', { text: `Total depuis ${court(p.date)}` }),
        h('span', { class: 'rgl-sv__nombre' }, h('span', { text: String(a.total.size) }), h('small', { text: a.total.size > 1 ? ' entités' : ' entité' }))));
    }
    if (a.incomplet) carte.append(h('p', { class: 'rgl-sv__alerte', text: 'Liste incomplète : certains changements ne sont plus détaillés. Contrôlez aussi les objets voisins.' }));
  }

  function barre(p) {
    const charger = bouton('Télécharger', { icone: 'enregistrerLocal' });
    charger.addEventListener('click', () => agir(charger, 'Préparation…', async () => {
      const nom = await telechargerPoint(p.id);
      await relire(); principal();
      dire(`Fichier ${nom} téléchargé : à ranger sur l'espace de l'équipe.`, 'ok');
    }));
    const permis = AMGT4CEM_Auth.aDroit('plans') && AMGT4CEM_Auth.aDroit('attributs');
    const restaurer = bouton('Restaurer ce point', { icone: 'annuler', classe: `rgl-sv__btn--plein${permis ? '' : ' rgl-sv__btn--refuse'}` });
    restaurer.addEventListener('click', () => {
      if (occupe) return;
      if (!permis) { dire('Restaurer exige les deux droits : «\u00a0plans\u00a0» et «\u00a0attributs\u00a0».', 'erreur'); return; }
      confirmer(p);
    });
    return h('div', { class: 'rgl-sv__barre' }, charger, restaurer);
  }

  function pied() {
    const t = liste.telechargement;
    const vieux = !t || Date.now() - new Date(t.date).getTime() > JOURS_AVANT_ALERTE * 86400000;
    return h('div', { class: 'rgl-sv__pied' },
      h('div', { class: vieux ? 'rgl-sv__pied-alerte' : '', text: `Dernière copie téléchargée : ${t ? jourHeure(t.date) : 'jamais'}` }),
      h('div', { text: 'Fiches de signalement non comprises' }));
  }

  /** Confirmation d'une restauration : rien n'est remplacé sans le mot RETOUR. */
  function confirmer(p) {
    const moi = ++tour;
    dire('');
    chaine({ nom: 'Restaurer', retour: () => { if (!occupe) principal(); } });
    const synthese = h('div', { class: 'rgl-sv__synthese' }, h('p', { class: 'rgl-sv__second', text: 'Lecture de ce qui sera perdu…' }));
    const mot = h('input', { type: 'text', class: 'rgl-input rgl-input--large', placeholder: 'Écrire RETOUR', 'aria-label': 'Écrire RETOUR pour confirmer', autocomplete: 'off', autocapitalize: 'characters' });
    const non = bouton('Annuler', { clic: () => { if (!occupe) principal(); } });
    const oui = bouton('Restaurer', { icone: 'annuler', classe: 'rgl-sv__btn--rouge' });
    let lu = false;
    const juger = () => { oui.disabled = !lu || mot.value.trim().toUpperCase() !== 'RETOUR'; };
    juger();
    mot.addEventListener('input', juger);
    oui.addEventListener('click', () => agir(oui, 'En cours…', async () => {
      non.disabled = true;
      try {
        await AMGT4CEM_Auth.call(`/geometries/retours/${p.id}/revenir`, { method: 'POST', body: { mot: 'RETOUR' } });
      } catch (err) {
        non.disabled = false;
        if (!err.status) throw new Error('Le serveur n\'a pas confirmé. Rouvrez cet écran pour vérifier avant de recommencer.');
        throw err;
      }
      if (window.AMGT4CEM_Stockage) await AMGT4CEM_Stockage.actualiser();
      await relire();
      choisi = null;
      const r = points().find((x) => x.motif === 'retour' && x.cible === p.id);
      if (r) apresRestauration(r.id); else { principal(); dire(`Le réseau est revenu à l'état du ${jourHeure(p.date)}. Rechargez les pages ouvertes.`, 'ok'); }
    }));
    corps.replaceChildren(h('div', { class: 'rgl-sv__carte rgl-sv__confirmation' },
      h('div', { class: 'rgl-sv__titre', text: `Restaurer le réseau au ${jourHeure(p.date)} ?` }),
      h('div', { class: 'rgl-sv__second', text: `${libelle(points(), p)}${p.objets !== null && p.objets !== undefined ? ` · ${entitesEnTexte(p.objets)}` : ''}` }),
      h('p', { text: 'Tout le réseau est remplacé : contours, attributs, zones dessinées, étiquettes.' }),
      synthese,
      h('p', { text: 'La situation actuelle est d\'abord sauvegardée. Les identifiants déjà donnés restent réservés.' }),
      mot,
      h('div', { class: 'rgl-sv__barre rgl-sv__barre--fixe' }, non, oui)));
    window.scrollTo(0, 0);
    analyser(p.id).then((a) => {
      if (moi !== tour) return;
      const perdues = fusionner(...a.sections.filter((x) => x.cle !== 'retour').map((x) => x.liste));
      synthese.replaceChildren(h('p', {}, h('b', { text: perdues.size ? `À refaire ensuite : ${entitesEnTexte(perdues.size)}` : 'Aucune modification notée depuis ce point.' }), perdues.size ? ` (${resumer(perdues)})` : null));
      if (a.annulees.size) synthese.append(h('p', { class: 'rgl-sv__alerte', text: `${entitesEnTexte(a.annulees.size)} dont les changements avaient été annulés reviendraient aussi.` }));
      if (a.incomplet) synthese.append(h('p', { class: 'rgl-sv__alerte', text: 'La liste est incomplète.' }));
      lu = true; juger();
    }, (err) => {
      if (moi !== tour) return;
      synthese.replaceChildren(h('p', { class: 'rgl-sv__alerte', text: `La liste de ce qui sera perdu n'a pas pu être lue (${messageServeur(err)}). Revenez en arrière et réessayez.` }));
    });
  }

  /** Après une restauration (ou en y revenant) : ce qu'il faut refaire. `id` : la sauvegarde prise juste avant. */
  function apresRestauration(id) {
    const moi = ++tour;
    chaine(null);
    dire('');
    const ir = indice(id); const r = points()[ir];
    const cible = points().find((p) => p.id === r.cible);
    const entete = h('div', { class: 'rgl-sv__carte rgl-sv__reussi' },
      h('div', { class: 'rgl-sv__titre', text: `Réseau restauré au ${jourHeure(cible.date)}` }),
      h('div', { class: 'rgl-sv__second', text: `${cible.objets !== null && cible.objets !== undefined ? `${entitesEnTexte(cible.objets)}. ` : ''}L'état d'avant est gardé : sauvegarde de ${court(r.date)}.` }));
    const carte = h('div', { class: 'rgl-sv__carte' }, h('p', { class: 'rgl-sv__second', text: 'Lecture de la liste à refaire…' }));
    const dessous = h('div', {});
    if (r.photo) {
      const charger = bouton(`Télécharger l'état d'avant (${court(r.date)})`, { icone: 'enregistrerLocal', classe: 'rgl-sv__btn--large' });
      charger.addEventListener('click', () => agir(charger, 'Préparation…', async () => {
        const nom = await telechargerPoint(r.id);
        await relire();
        dire(`Fichier ${nom} téléchargé : à ranger sur l'espace de l'équipe.`, 'ok');
      }));
      dessous.append(charger, h('p', { class: 'rgl-sv__pied', text: 'Il contient les nouveaux contours à reprendre.' }));
    } else dessous.append(h('p', { class: 'rgl-sv__pied', text: 'La sauvegarde de l\'état d\'avant n\'est plus conservée.' }));
    dessous.append(bouton('Voir les sauvegardes', { classe: 'rgl-sv__btn--large rgl-sv__btn--discret', clic: () => { if (!occupe) { dire(''); principal(); window.scrollTo(0, 0); } } }));
    corps.replaceChildren(entete, carte, dessous);
    window.scrollTo(0, 0);

    (async () => {
      const { perdus } = comparer(points().slice(ir + 1), indice(r.cible) - ir - 1);
      const decales = perdus.map((x) => ({ ...x, i: x.i + ir + 1 }));
      const [segs, apres] = await Promise.all([lireSegments(decales), lireJournal(r)]);
      const { liste: refaire, incomplet } = rassembler(segs);
      // Garde-fou : un contour que le retour a changé sans qu'aucun journal ne l'explique est listé aussi.
      const evt = apres.evenements.find((e) => e.action === 'retour');
      const AVANT = { ajout: ['avait été retiré', 'retrait'], retrait: ['avait été ajouté', 'ajout'], contour: ['contour avait été modifié', 'contour'] };
      for (const o of (evt && evt.objets) || []) if (!refaire.has(o.cle) && AVANT[o.nature]) ajouter(refaire, { ...o, quoi: AVANT[o.nature][0], nature: AVANT[o.nature][1] }, r.date);
      if (moi !== tour) return;
      const manques = ((evt && evt.lignes) || []).filter((l) => l.startsWith('Non remis : '));
      if (manques.length) entete.after(h('p', { class: 'rgl-statut rgl-statut--erreur', text: `Restauration incomplète : ${manques.map((l) => l.slice(12)).join(', ')} n'a pas été remis. Recommencez la restauration.` }));
      const texte = () => [`Réseau AMGT4CEM : à refaire après la restauration du ${complet(r.date)}`,
        `Réseau ramené à l'état du ${complet(cible.date)}`,
        `${entitesEnTexte(refaire.size)}${refaire.size ? ` : ${resumer(refaire)}` : ''}`,
        ...(incomplet ? ['Liste incomplète : certains changements ne sont plus détaillés.'] : []), '', ...enTexte(refaire)].join('\n');
      carte.replaceChildren(h('div', { class: 'rgl-sv__tete' }, h('div', { class: 'rgl-sv__titre', text: `À refaire : ${entitesEnTexte(refaire.size)}` }), refaire.size ? boutonCopier(texte) : null),
        refaire.size ? h('div', { class: 'rgl-sv__section rgl-sv__section--recent' }, dessinerListe(refaire)) : h('p', { class: 'rgl-sv__second', text: 'Aucune modification notée entre les deux états.' }));
      if (incomplet) carte.append(h('p', { class: 'rgl-sv__alerte', text: 'Liste incomplète : certains changements ne sont plus détaillés.' }));
    })().catch((err) => {
      if (moi !== tour) return;
      carte.replaceChildren(h('p', { class: 'rgl-statut rgl-statut--erreur', text: `Liste non lue : ${messageServeur(err)}` }), bouton('Réessayer', { classe: 'rgl-sv__btn--discret', clic: () => apresRestauration(id) }));
    });
  }

  corps.append(h('p', { class: 'rgl-sv__second', text: 'Lecture de l\'état du serveur…' }));
  relire().then(() => {
    // Juste après une restauration, tant qu'aucune autre sauvegarde n'a été prise, la liste « À refaire » reste affichée.
    const p = points()[0];
    if (p && p.motif === 'retour' && p.cible && points().some((x) => x.id === p.cible)) apresRestauration(p.id); else principal();
  }).catch((err) => { corps.replaceChildren(); dire(messageServeur(err), 'erreur'); });
}

window.AMGT4CEM_RetoursEcran = { id: 'reseau', titre: 'Sauvegardes du réseau', monter, chemin, comparer, entiteDeLigne };
})();
