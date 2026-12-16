/**
 * Nettoyage du stockage R2 avec corbeille (16/12/2026). Réglages > Administration temporaire > « Nettoyage du stockage » (droit « utilisateurs »).
 *
 * Principe : rien n'est effacé tout de suite. Les fichiers proposés sont d'abord DÉPLACÉS dans la corbeille
 * (prive/corbeille/<lot>/<clé d'origine>), d'où ils se restaurent ; ils partent pour de bon après 30 jours ou sur demande
 * (confirmation « EFFACER »). Il n'y a pas de minuterie : les lots de plus de 30 jours sont purgés à l'ouverture de l'écran.
 *
 * Sécurité : le client n'envoie JAMAIS de noms de fichiers, seulement des identifiants de groupes. Le serveur recalcule lui-même
 * les fichiers de chaque groupe à partir de familles fixes (ci-dessous) et refuse tout ce qui est protégé (comptes, référentiels,
 * fichiers courants, journaux, données publiques). Les purges automatiques existantes ne sont pas modifiées.
 *
 * Routes (jeton + droit utilisateurs) :
 *   GET  /admin/nettoyage                       groupes proposés, contenu de la corbeille, derniers événements du journal
 *   POST /admin/nettoyage/corbeille   { groupes: [id], lot? }          déplace un lot de fichiers ; l'écran rappelle tant que restant > 0
 *   POST /admin/nettoyage/restaurer   { lot, suite? }                   remet un lot à sa place (jamais par-dessus un fichier existant)
 *   POST /admin/nettoyage/vider       { confirmation: 'EFFACER', lot? } efface pour de bon (un lot, ou toute la corbeille)
 * Journal : journal/nettoyage/<date>_<action>_<matricule>_<nombre>.json (un petit fichier par opération).
 */

const PREFIXE_CORBEILLE = 'prive/corbeille/';
const PREFIXE_JOURNAL = 'journal/nettoyage/';
export const JOURS_CORBEILLE = 30;
const DEPLACE_PAR_APPEL = 12; // chaque déplacement = lecture + écriture ; on reste très en dessous du plafond de demandes par appel
const EFFACE_PAR_APPEL = 500;
const MAX_LECTURE = 20000;

// Familles de fichiers que l'on peut proposer (rien d'autre n'est jamais déplaçable).
const CLE_PK = 'prive/geometries/json/pk.json';
const PREFIXE_ARCHIVE_PK = 'prive/geometries/json/archive/pk/';
const PREFIXE_RECEPTION = 'prive/entrees/_reception/';
const PREFIXE_DEPOTS = 'prive/geometries/depots/';
const FAMILLES = [CLE_PK, PREFIXE_ARCHIVE_PK, PREFIXE_RECEPTION, PREFIXE_DEPOTS];

/** Jamais proposé, jamais déplacé, quoi qu'il arrive. */
export function estProtege(cle) {
  return typeof cle !== 'string' || !cle
    || cle.startsWith('referentiel/')          // dont referentiel/intervenants.json (les comptes)
    || cle.startsWith('prive/referentiels/')   // compteurs, sécurité, source des données
    || cle.startsWith('public/')               // données publiques (nappe, etc.)
    || cle.startsWith('journal/')
    || cle.startsWith(PREFIXE_CORBEILLE)
    || cle.endsWith('/courant.json')           // pointeur de version du shapefile
    || cle.includes('/versions/')              // versions du shapefile (gérées par la règle de conservation)
    || cle.startsWith('prive/attributs/')
    || cle === 'prive/geometries/json/lieux.json'
    || cle.endsWith('/index.json');
}

/** Autorisé = appartient à l'une des familles proposables ET n'est pas protégé. */
export function estAutorise(cle) {
  if (estProtege(cle)) return false;
  return FAMILLES.some((f) => (f.endsWith('/') ? cle.startsWith(f) : cle === f));
}

async function lister(env, prefix, max = MAX_LECTURE, include) {
  const out = []; let curseur;
  do {
    const page = await env.DEPOTS.list({ prefix, cursor: curseur, limit: 1000, ...(include ? { include } : {}) });
    for (const o of page.objects) { out.push(o); if (out.length >= max) return out; }
    curseur = page.truncated ? page.cursor : undefined;
  } while (curseur);
  return out;
}

const vue = (o) => ({ cle: o.key, taille: o.size, date: o.uploaded instanceof Date ? o.uploaded.toISOString() : String(o.uploaded || '') });

/** Fichiers proposés, par groupe. `maintenant` est une date (testable). */
export async function candidats(env, maintenant = new Date()) {
  const groupes = [];

  const pk = [];
  const cle = await env.DEPOTS.head(CLE_PK);
  if (cle) pk.push({ cle: CLE_PK, taille: cle.size, date: cle.uploaded instanceof Date ? cle.uploaded.toISOString() : '' });
  for (const o of await lister(env, PREFIXE_ARCHIVE_PK)) pk.push(vue(o));
  groupes.push({ id: 'pk', titre: 'Plan des points kilométriques abandonné', aide: 'Fichier pk.json et ses anciennes versions : l\'application ne les lit plus.', precoche: true, objets: pk });

  const limite = maintenant.getTime() - JOURS_CORBEILLE * 86400000;
  const colis = (await lister(env, PREFIXE_RECEPTION)).filter((o) => new Date(o.uploaded).getTime() < limite).map(vue);
  groupes.push({ id: 'reception', titre: `Colis de réception de plus de ${JOURS_CORBEILLE} jours`, aide: 'Colis ZIP gardés parce que leur vérification avait posé problème.', precoche: false, objets: colis });

  const zips = (await lister(env, PREFIXE_DEPOTS)).filter((o) => o.key.endsWith('.zip'));
  const parCouche = new Map();
  for (const o of zips) {
    const couche = o.key.slice(PREFIXE_DEPOTS.length).split('/')[0];
    if (!parCouche.has(couche)) parCouche.set(couche, []);
    parCouche.get(couche).push(o);
  }
  const anciens = [];
  for (const l of parCouche.values()) {
    l.sort((a, b) => new Date(b.uploaded).getTime() - new Date(a.uploaded).getTime());
    anciens.push(...l.slice(1).map(vue)); // on garde le plus récent de chaque couche
  }
  groupes.push({ id: 'zips', titre: 'Anciens ZIP de dépôts du shapefile', aide: 'Le plus récent de chaque couche est gardé. Les versions du shapefile ne sont pas touchées ; seul le téléchargement du ZIP d\'origine disparaît.', precoche: false, objets: anciens });

  for (const g of groupes) g.objets = g.objets.filter((o) => estAutorise(o.cle)); // double garde
  return groupes;
}

const horodatage = (d = new Date()) => d.toISOString().replace(/[-:]/g, '').replace(/\.\d+/, ''); // 20261216T173000Z
const dateDuLot = (lot) => {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z$/.exec(lot);
  return m ? new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6])) : null;
};
const nomSur = (s) => String(s || '').replace(/[^A-Za-z0-9-]/g, '').slice(0, 24) || 'inconnu';

async function noter(env, action, moi, fichiers, lot) {
  const t = horodatage();
  const cle = `${PREFIXE_JOURNAL}${t}_${action}_${nomSur(moi.matricule)}_${fichiers.length}_${Math.random().toString(36).slice(2, 5)}.json`;
  await env.DEPOTS.put(cle, JSON.stringify({ le: new Date().toISOString(), action, par: moi.matricule, lot: lot || null, fichiers }), { httpMetadata: { contentType: 'application/json' } });
}

/** Contenu de la corbeille, regroupé par lot. */
async function lireCorbeille(env, maintenant) {
  const objets = await lister(env, PREFIXE_CORBEILLE, MAX_LECTURE, ['customMetadata']);
  const lots = new Map();
  for (const o of objets) {
    const lot = o.key.slice(PREFIXE_CORBEILLE.length).split('/')[0];
    if (!lots.has(lot)) lots.set(lot, { lot, fichiers: 0, octets: 0, par: '', cles: [] });
    const l = lots.get(lot);
    l.fichiers += 1; l.octets += o.size; l.cles.push(o.key);
    if (!l.par && o.customMetadata && o.customMetadata.par) l.par = o.customMetadata.par;
  }
  return [...lots.values()].map((l) => {
    const d = dateDuLot(l.lot);
    const expire = d ? new Date(d.getTime() + JOURS_CORBEILLE * 86400000) : null;
    return { ...l, le: d ? d.toISOString() : null, expireLe: expire ? expire.toISOString() : null, expire: !!expire && expire.getTime() <= maintenant.getTime() };
  }).sort((a, b) => (a.lot < b.lot ? 1 : -1));
}

async function purgerExpires(env, maintenant) {
  const lots = await lireCorbeille(env, maintenant);
  const effaces = [];
  for (const l of lots.filter((x) => x.expire)) {
    for (let i = 0; i < l.cles.length && effaces.length < EFFACE_PAR_APPEL; i += 100) {
      const tranche = l.cles.slice(i, i + 100);
      await env.DEPOTS.delete(tranche); effaces.push(...tranche);
    }
  }
  return effaces;
}

/**
 * @param {Request} request
 * @param {*} env
 * @param {URL} url
 * @param {{exigerDroit: Function, HttpError: Function, lireJson: Function, maintenant?: Date}} ctx
 */
export async function routeNettoyage(request, env, url, ctx) {
  const { exigerDroit, HttpError, lireJson } = ctx;
  const p = url.pathname;
  if (p !== '/admin/nettoyage' && !p.startsWith('/admin/nettoyage/')) return null;
  const moi = await exigerDroit(request, env, 'utilisateurs');
  const maintenant = ctx.maintenant || new Date();

  if (request.method === 'GET' && p === '/admin/nettoyage') {
    const purges = await purgerExpires(env, maintenant);
    if (purges.length) await noter(env, 'purge30j', moi, purges.map((k) => k.slice(PREFIXE_CORBEILLE.length)), null);
    const [groupes, corbeille, journal] = await Promise.all([candidats(env, maintenant), lireCorbeille(env, maintenant), lister(env, PREFIXE_JOURNAL, 2000)]);
    return { status: 200, body: {
      delaiJours: JOURS_CORBEILLE,
      groupes: groupes.map((g) => ({ id: g.id, titre: g.titre, aide: g.aide, precoche: g.precoche, fichiers: g.objets.length, octets: g.objets.reduce((s, o) => s + o.taille, 0), exemples: g.objets.slice(0, 5).map((o) => o.cle) })),
      corbeille: corbeille.map(({ lot, le, expireLe, fichiers, octets, par }) => ({ lot, le, expireLe, fichiers, octets, par })),
      journal: journal.map((o) => o.key.slice(PREFIXE_JOURNAL.length).replace(/\.json$/, '')).sort().reverse().slice(0, 15),
    } };
  }
  if (request.method !== 'POST') return null;
  const b = await lireJson(request);

  if (p === '/admin/nettoyage/corbeille') {
    const demandes = Array.isArray(b.groupes) ? b.groupes.filter((x) => typeof x === 'string') : [];
    if (!demandes.length) throw new HttpError(400, 'Aucun groupe choisi.');
    const lot = b.lot ? String(b.lot) : horodatage(maintenant);
    if (!dateDuLot(lot)) throw new HttpError(400, 'Numéro de lot invalide.');
    const tous = (await candidats(env, maintenant)).filter((g) => demandes.includes(g.id)).flatMap((g) => g.objets);
    const fichiers = tous.slice(0, DEPLACE_PAR_APPEL);
    const faits = [];
    for (const f of fichiers) {
      if (!estAutorise(f.cle)) throw new HttpError(500, 'Fichier non autorisé : opération annulée.');
      const o = await env.DEPOTS.get(f.cle);
      if (!o) continue; // disparu entre-temps
      const ecrit = await env.DEPOTS.put(`${PREFIXE_CORBEILLE}${lot}/${f.cle}`, o.body, { httpMetadata: o.httpMetadata, customMetadata: { origine: f.cle, par: String(moi.matricule || ''), le: new Date().toISOString() } });
      if (!ecrit) throw new HttpError(500, 'Copie vers la corbeille non confirmée : rien n\'a été effacé pour ce fichier.');
      faits.push(f.cle);
    }
    if (faits.length) { await env.DEPOTS.delete(faits); await noter(env, 'corbeille', moi, faits, lot); }
    return { status: 200, body: { lot, deplaces: faits.length, restant: tous.length - fichiers.length } };
  }

  if (p === '/admin/nettoyage/restaurer') {
    const lot = String(b.lot || '');
    if (!dateDuLot(lot)) throw new HttpError(400, 'Numéro de lot invalide.');
    const page = await env.DEPOTS.list({ prefix: `${PREFIXE_CORBEILLE}${lot}/`, limit: DEPLACE_PAR_APPEL, cursor: b.suite || undefined });
    const remis = []; const conflits = [];
    for (const o of page.objects) {
      const origine = o.key.slice(`${PREFIXE_CORBEILLE}${lot}/`.length);
      if (!estAutorise(origine)) throw new HttpError(500, 'Chemin d\'origine non autorisé : opération annulée.');
      const src = await env.DEPOTS.get(o.key);
      if (!src) continue;
      const ecrit = await env.DEPOTS.put(origine, src.body, { httpMetadata: src.httpMetadata, onlyIf: { etagDoesNotMatch: '*' } });
      if (!ecrit) { conflits.push(origine); continue; } // un fichier existe déjà à cet endroit : on ne l'écrase jamais
      remis.push(o.key);
    }
    if (remis.length) { await env.DEPOTS.delete(remis); await noter(env, 'restauration', moi, remis.map((k) => k.slice(`${PREFIXE_CORBEILLE}${lot}/`.length)), lot); }
    return { status: 200, body: { restaures: remis.length, conflits, suite: page.truncated ? page.cursor : null } };
  }

  if (p === '/admin/nettoyage/vider') {
    if (b.confirmation !== 'EFFACER') throw new HttpError(400, 'Confirmation absente : écrivez EFFACER.');
    const lot = b.lot ? String(b.lot) : '';
    if (lot && !dateDuLot(lot)) throw new HttpError(400, 'Numéro de lot invalide.');
    const prefix = lot ? `${PREFIXE_CORBEILLE}${lot}/` : PREFIXE_CORBEILLE;
    const page = await env.DEPOTS.list({ prefix, limit: EFFACE_PAR_APPEL });
    const cles = page.objects.map((o) => o.key);
    if (cles.length) { await env.DEPOTS.delete(cles); await noter(env, 'effacement', moi, cles.map((k) => k.slice(PREFIXE_CORBEILLE.length)), lot || null); }
    return { status: 200, body: { effaces: cles.length, restant: page.truncated ? 1 : 0 } };
  }
  return null;
}
