/**
 * Points de retour du réseau et historique des modifications (étape 1 « sécuriser », 04/12/2026).
 *
 * Un point de retour est une photo de tout le réseau (shapefile, attributs, zones dessinées, étiquettes et repères), prise
 * avant chaque grosse écriture (intégration au shapefile, dépôt, restauration, suppression d'attributs, retour) et à la demande.
 * Chaque modification est notée au moment où elle se fait, dans le journal du dernier point : l'historique entre deux points
 * se relit tel quel, sans être recalculé.
 *
 * Rangement R2 :
 *   prive/retours/index.json            { points: [...], depart: {comptes, modifications}, telechargement }
 *   prive/retours/photos/<id>.bin       la photo en un seul objet (peu de calcul) : "AMGTPT1\n", longueur de l'en-tête
 *                                       (4 octets), en-tête JSON, puis les fichiers bout à bout
 *   prive/retours/journal/<id>.json     { id, evenements: [...] } ; <id> = « depart » avant le premier point
 * Conservation des photos (décision du 05/12/2026) : les 5 dernières automatiques, toutes celles faites à la demande, et la
 * dernière automatique de chaque mois sans sauvegarde à la demande. Les journaux et l'index restent.
 * Chaque modification notée porte aussi la liste des entités touchées (identifiant, genre et nom figés au moment de l'écriture).
 */

export const AUTOMATIQUES_GARDEES = 5;
const CLE_INDEX = 'prive/retours/index.json';
export const clePhoto = (id) => `prive/retours/photos/${id}.bin`;
const cleSegment = (id) => `prive/retours/journal/${id}.json`;
export const MOTIF_ID = /^r\d{8}_\d{6}(_\d+)?$/;
const MAGIE = 'AMGTPT1\n';
const MAX_LIGNES = 100; // lignes de détail gardées par modification (le reste est compté)
const MAX_EVENEMENTS = 1000; // par journal
const MAX_OBJETS = 1000; // entités gardées par modification (le reste est compté)
const JSON_R2 = { httpMetadata: { contentType: 'application/json' } };

/** Texte stable d'une valeur (clés triées) : deux contenus identiques écrits dans un autre ordre restent égaux. */
export function stable(v) {
  if (v === undefined) return 'null';
  if (v === null || typeof v !== 'object') return JSON.stringify(v);
  if (Array.isArray(v)) return `[${v.map(stable).join(',')}]`;
  return `{${Object.keys(v).filter((k) => v[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${stable(v[k])}`).join(',')}}`;
}

/** Différences entre deux dictionnaires { clé: valeur } : { ajoutes, modifies, retires } (listes de clés). */
export function differences(avant, apres) {
  const a = avant || {}; const b = apres || {};
  const ajoutes = []; const modifies = []; const retires = [];
  for (const k of Object.keys(b)) { if (!(k in a)) ajoutes.push(k); else if (stable(a[k]) !== stable(b[k])) modifies.push(k); }
  for (const k of Object.keys(a)) if (!(k in b)) retires.push(k);
  return { ajoutes: ajoutes.sort(), modifies: modifies.sort(), retires: retires.sort() };
}

/** « 04/12 à 06:40 » (heure de Bruxelles) d'après une date ISO. */
export function dateCourte(iso) {
  const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
  return `${p.day}/${p.month}/${p.year} à ${p.hour}:${p.minute}`;
}

export function assembler(entete, fichiers) {
  const enc = new TextEncoder();
  const tete = enc.encode(JSON.stringify({ ...entete, fichiers: fichiers.map((f) => (f.octets ? { nom: f.nom, taille: f.octets.length } : { nom: f.nom, absent: true })) }));
  const total = MAGIE.length + 4 + tete.length + fichiers.reduce((s, f) => s + (f.octets ? f.octets.length : 0), 0);
  const out = new Uint8Array(total);
  out.set(enc.encode(MAGIE), 0);
  new DataView(out.buffer).setUint32(MAGIE.length, tete.length, false);
  out.set(tete, MAGIE.length + 4);
  let pos = MAGIE.length + 4 + tete.length;
  for (const f of fichiers) if (f.octets) { out.set(f.octets, pos); pos += f.octets.length; }
  return out;
}

export function desassembler(octets) {
  const dec = new TextDecoder();
  if (dec.decode(octets.subarray(0, MAGIE.length)) !== MAGIE) throw new Error('photo illisible');
  const n = new DataView(octets.buffer, octets.byteOffset, octets.byteLength).getUint32(MAGIE.length, false);
  const entete = JSON.parse(dec.decode(octets.subarray(MAGIE.length + 4, MAGIE.length + 4 + n)));
  let pos = MAGIE.length + 4 + n;
  const fichiers = new Map();
  for (const f of entete.fichiers) {
    if (f.absent) { fichiers.set(f.nom, null); continue; }
    if (pos + f.taille > octets.length) throw new Error('photo tronquée');
    fichiers.set(f.nom, octets.subarray(pos, pos + f.taille)); pos += f.taille;
  }
  return { entete, fichiers };
}

/** Identifiants des points dont la photo est gardée (voir la règle en tête de fichier). `points` : du plus ancien au plus récent. */
export function photosAGarder(points) {
  const avec = points.filter((p) => p.photo); // l'ordre de l'index fait foi (deux noms d'une même seconde ne se trient pas comme du texte)
  const manuels = avec.filter((p) => p.motif === 'manuel');
  const autos = avec.filter((p) => p.motif !== 'manuel');
  const garder = new Set(manuels.map((p) => p.id));
  for (const p of autos.slice(-AUTOMATIQUES_GARDEES)) garder.add(p.id);
  const mois = (p) => p.id.slice(1, 7); // rAAAAMMJJ_…
  const avecManuel = new Set(manuels.map(mois));
  const dernier = new Map();
  for (const p of autos) dernier.set(mois(p), p.id);
  for (const [m, id] of dernier) if (!avecManuel.has(m)) garder.add(id);
  return garder;
}

function cumuler(cible, comptes) {
  const c = { ...(cible || {}) };
  for (const [k, v] of Object.entries(comptes || {})) if (v) c[k] = (c[k] || 0) + v;
  return c;
}

/**
 * @param {object} outils  { HttpError, nomVersion, listerFichiers(env) -> [{ nom, cle }] , prochainP(env) }
 */
export function creerRetours(outils) {
  const { HttpError, nomVersion, listerFichiers, prochainP } = outils;

  async function lireIndex(env) {
    const o = await env.DEPOTS.get(CLE_INDEX);
    if (!o) return { index: { version: 1, points: [], depart: { comptes: {}, modifications: 0 } }, etag: null };
    return { index: await o.json(), etag: o.etag };
  }

  /** Lecture, modification, écriture conditionnelle de l'index. */
  async function modifierIndex(env, fn) {
    for (let essai = 0; essai < 6; essai++) {
      const { index, etag } = await lireIndex(env);
      const r = fn(index);
      const ok = await env.DEPOTS.put(CLE_INDEX, JSON.stringify(index), { ...JSON_R2, onlyIf: etag ? { etagMatches: etag } : { etagDoesNotMatch: '*' } });
      if (ok) return r;
    }
    throw new HttpError(409, 'La liste des points de retour est occupée ; réessayez dans un instant.');
  }

  /**
   * Note une modification dans le journal du dernier point (ou de `segment`). Ne fait jamais échouer l'écriture déjà faite.
   * `evt` : { action, titre, lignes?, objets? } ; `comptes` : nombres cumulés sur le point.
   * `objets` : entités touchées [{ cle, id, genre, nom, nature, quoi }].
   */
  async function noter(env, par, evt, comptes, segment) {
    try {
      let id = segment;
      if (!id) { const { index } = await lireIndex(env); id = index.points.length ? index.points[index.points.length - 1].id : 'depart'; }
      const lignes = evt.lignes || [];
      const e = { date: new Date().toISOString(), par, action: evt.action, titre: evt.titre, lignes: lignes.slice(0, MAX_LIGNES), plus: Math.max(0, lignes.length - MAX_LIGNES) };
      if (evt.objets) { e.objets = evt.objets.slice(0, MAX_OBJETS); e.objetsPlus = Math.max(0, evt.objets.length - MAX_OBJETS); }
      let ecrit = null;
      for (let essai = 0; essai < 6 && !ecrit; essai++) {
        const o = await env.DEPOTS.get(cleSegment(id));
        const j = o ? await o.json() : { id, evenements: [] };
        j.evenements.push(e);
        if (j.evenements.length > MAX_EVENEMENTS) { j.oublies = (j.oublies || 0) + j.evenements.length - MAX_EVENEMENTS; j.evenements = j.evenements.slice(-MAX_EVENEMENTS); }
        ecrit = await env.DEPOTS.put(cleSegment(id), JSON.stringify(j), { ...JSON_R2, onlyIf: o ? { etagMatches: o.etag } : { etagDoesNotMatch: '*' } });
      }
      if (!ecrit) throw new Error('journal occupé');
      await modifierIndex(env, (index) => {
        const cible = id === 'depart' ? index.depart : index.points.find((p) => p.id === id);
        if (!cible) return;
        cible.comptes = cumuler(cible.comptes, comptes);
        cible.modifications = (cible.modifications || 0) + 1;
      });
      return true;
    } catch (err) {
      console.error('historique', err);
      return false;
    }
  }

  async function lireReseau(env) {
    const liste = await listerFichiers(env);
    const fichiers = [];
    for (const f of liste) {
      const o = f.cle ? await env.DEPOTS.get(f.cle) : null;
      fichiers.push({ nom: f.nom, cle: f.cle, octets: o ? new Uint8Array(await o.arrayBuffer()) : null, etag: o ? o.etag : null });
    }
    return fichiers;
  }

  async function purgerPhotos(env) {
    try {
      const { index } = await lireIndex(env);
      const avec = index.points.filter((p) => p.photo).map((p) => p.id);
      const garder = photosAGarder(index.points);
      const partent = avec.filter((id) => !garder.has(id));
      if (!partent.length) return;
      await modifierIndex(env, (i) => { for (const p of i.points) if (partent.includes(p.id)) p.photo = false; });
      for (let k = 0; k < partent.length; k += 100) await env.DEPOTS.delete(partent.slice(k, k + 100).map(clePhoto));
    } catch (err) { console.error('purge des points de retour', err); }
  }

  /** Prend une photo du réseau. Échec = exception : aucune grosse écriture ne se fait sans photo. */
  async function photographier(env, par, motif, libelle) {
    const fichiers = await lireReseau(env);
    const date = new Date().toISOString();
    let compteurP = null;
    try { compteurP = await prochainP(env); } catch (err) { console.error('compteur P', err); }
    const dbf = fichiers.find((f) => f.nom === 'shapefile/polygones.dbf');
    const objets = dbf && dbf.octets ? new DataView(dbf.octets.buffer, dbf.octets.byteOffset, dbf.octets.byteLength).getUint32(4, true) : null;
    // Écriture conditionnelle : deux photos prises dans la même seconde reçoivent deux noms. Un nom déjà dans l'index reste
    // pris même si sa photo a été retirée (sinon deux points partageraient le même journal).
    const pris = new Set((await lireIndex(env)).index.points.map((p) => p.id));
    let id = null; let photo = null;
    for (let n = 1; n <= 60 && !id; n++) {
      const essai = `${nomVersion().replace(/^v/, 'r')}${n === 1 ? '' : `_${n}`}`;
      if (pris.has(essai)) continue;
      photo = assembler({ id: essai, date, par, motif, libelle, objets, prochainP: compteurP }, fichiers);
      if (await env.DEPOTS.put(clePhoto(essai), photo, { httpMetadata: { contentType: 'application/octet-stream' }, onlyIf: { etagDoesNotMatch: '*' } })) id = essai;
    }
    if (!id) throw new HttpError(409, 'Trop de points de retour en même temps ; réessayez dans un instant.');
    try {
      await modifierIndex(env, (index) => { index.points.push({ id, date, par, motif, libelle, objets, taille: photo.length, photo: true, comptes: {}, modifications: 0 }); });
    } catch (err) { await env.DEPOTS.delete(clePhoto(id)); throw err; }
    return { id, date, fichiers };
  }

  /** Retire un point qui n'a servi à rien (écriture refusée avant d'avoir rien changé). */
  async function abandonner(env, id) {
    try {
      await modifierIndex(env, (index) => { index.points = index.points.filter((p) => p.id !== id); });
      await env.DEPOTS.delete([clePhoto(id), cleSegment(id)]);
    } catch (err) { console.error('abandon du point de retour', err); }
  }

  /**
   * Exécute une grosse écriture précédée d'une photo. `fn(point)` doit mettre `point.aEcrit = true` juste avant sa première
   * écriture visible et renvoyer { reponse, evenement, comptes }.
   */
  async function avecPoint(env, par, motif, libelle, fn) {
    const point = await photographier(env, par, motif, libelle);
    let r;
    try {
      r = await fn(point);
    } catch (err) {
      if (point.aEcrit) await noter(env, par, { action: motif, titre: `Écriture interrompue (${err.message})` }, {}, point.id);
      else await abandonner(env, point.id);
      throw err;
    }
    await noter(env, par, r.evenement, r.comptes, point.id);
    if (r.cible) {
      // « Ce qui a été fait depuis » ne doit pas compter ce que ce retour vient d'annuler.
      try { await modifierIndex(env, (index) => { const p = index.points.find((x) => x.id === point.id); if (p) p.cible = r.cible; }); } catch (err) { console.error('cible du retour', err); }
    }
    await purgerPhotos(env);
    return { ...r.reponse, pointRetour: point.id };
  }

  async function lirePhoto(env, id) {
    const o = await env.DEPOTS.get(clePhoto(id));
    if (!o) throw new HttpError(404, 'La photo de ce point n\'existe plus (règle de conservation).');
    return new Uint8Array(await o.arrayBuffer());
  }

  async function lireSegment(env, id) {
    const o = await env.DEPOTS.get(cleSegment(id));
    return o ? o.json() : { id, evenements: [] };
  }

  async function liste(env) {
    const { index } = await lireIndex(env);
    return { points: [...index.points].reverse(), depart: index.depart || { comptes: {}, modifications: 0 }, telechargement: index.telechargement || null, gardes: AUTOMATIQUES_GARDEES };
  }

  /** Tous les journaux (pour la sauvegarde hors R2) : les 300 points les plus récents et le journal de départ. */
  async function historiqueComplet(env) {
    const { index } = await lireIndex(env);
    const out = [];
    const depart = await lireSegment(env, 'depart');
    if (depart.evenements.length) out.push(depart);
    for (const p of index.points.slice(-300)) out.push({ ...(await lireSegment(env, p.id)), point: { date: p.date, par: p.par, libelle: p.libelle } });
    return { journaux: out };
  }

  async function noterTelechargement(env, par, id) {
    await modifierIndex(env, (index) => { index.telechargement = { date: new Date().toISOString(), par, point: id }; });
  }

  return { noter, photographier, abandonner, avecPoint, lirePhoto, lireSegment, liste, historiqueComplet, noterTelechargement, purgerPhotos, lireReseau };
}
