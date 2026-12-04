/**
 * Réglages > Adaptations de plans > « Points de retour » (droit « plans ») — étape 1 « sécuriser » (04/12/2026).
 *
 * Chaque point garde tout le réseau (shapefile, attributs, zones, étiquettes). Le serveur en prend un avant chaque grosse
 * écriture et à la demande (workers/depot/retours.js). Les modifications sont notées au moment où elles se font : l'écran les
 * relit telles quelles, sans rien recalculer.
 * « Télécharger » fabrique sur l'appareil le ZIP TECH_Sauvegarde-reseau_AAAAMMJJ_FR.zip, à ranger hors de R2.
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

const JOURS_AVANT_ALERTE = 30;
const MOIS = ['janvier', 'février', 'mars', 'avril', 'mai', 'juin', 'juillet', 'août', 'septembre', 'octobre', 'novembre', 'décembre'];
const COMPTES = [
  ['contoursModifies', 'contour modifié', 'contours modifiés'], ['objetsAjoutes', 'objet ajouté', 'objets ajoutés'], ['objetsRetires', 'objet retiré', 'objets retirés'],
  ['nomsCorriges', 'nom corrigé', 'noms corrigés'], ['attributsModifies', 'ligne d\'attributs modifiée', 'lignes d\'attributs modifiées'], ['attributsSupprimes', 'attribut supprimé', 'attributs supprimés'],
  ['zonesDessinees', 'zone dessinée', 'zones dessinées'], ['zonesModifiees', 'zone modifiée', 'zones modifiées'], ['zonesSupprimees', 'zone supprimée', 'zones supprimées'],
  ['etiquettes', 'étiquette touchée', 'étiquettes touchées'],
];

/** Morceaux d'une date, à l'heure de Bruxelles. */
function morceaux(iso) {
  return Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(iso)).map((x) => [x.type, x.value]));
}
/** « 04/12 · 07:40 » (avec l'année si ce n'est pas l'année en cours). */
function jourHeure(iso) {
  const p = morceaux(iso);
  return `${p.day}/${p.month}${p.year === morceaux(new Date().toISOString()).year ? '' : `/${p.year}`} · ${p.hour}:${p.minute}`;
}

/**
 * Ce qui a été fait depuis le point d'indice `k` (liste du plus récent au plus ancien) : somme des nombres notés.
 * Ce qu'un retour a déjà annulé (les modifications entre le point visé et le retour) n'est pas recompté.
 * `plusAncien` : il y a eu depuis un retour à un état antérieur à ce point ; une somme serait alors trompeuse.
 */
function depuis(points, k) {
  const total = {};
  let plusAncien = false;
  for (let i = 0; i <= k; i++) {
    const p = points[i];
    let saut = null;
    if (p.motif === 'retour' && p.cible) {
      const j = points.findIndex((x) => x.id === p.cible);
      if (j > i && j <= k) saut = j; else if (j > k) plusAncien = true;
    }
    for (const [cle, n] of Object.entries(p.comptes || {})) if (cle !== 'retours') total[cle] = (total[cle] || 0) + n;
    if (saut !== null) i = saut;
  }
  return { plusAncien, lignes: COMPTES.filter(([c]) => total[c]).map(([c, un, des]) => `${total[c]} ${total[c] > 1 ? des : un}`) };
}

/** Lit la photo d'un point (même format que workers/depot/retours.js). */
function desassembler(octets) {
  const dec = new TextDecoder();
  if (dec.decode(octets.subarray(0, 8)) !== 'AMGTPT1\n') throw new Error('Photo du point illisible.');
  const n = new DataView(octets.buffer, octets.byteOffset, octets.byteLength).getUint32(8, false);
  const entete = JSON.parse(dec.decode(octets.subarray(12, 12 + n)));
  let pos = 12 + n;
  const fichiers = [];
  for (const f of entete.fichiers) {
    if (f.absent) continue;
    if (pos + f.taille > octets.length) throw new Error('Photo du point incomplète.');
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
    'Remise en place : le shapefile se redépose par Réglages > Adaptations de plans > Déposer un shapefile.',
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

/** Télécharge le point `id` en ZIP et note ce téléchargement. Renvoie le nom du fichier. */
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

/** Bloc dépliable : les modifications notées dans les journaux `ids` (du plus ancien au plus récent). */
function detail(titre, ids) {
  const contenu = h('div', { class: 'rgl-pr__journal' }, h('p', { class: 'rgl-compteur', text: 'Lecture…' }));
  const d = h('details', { class: 'rgl-pr__detail' }, h('summary', { text: titre }), contenu);
  let lu = false;
  d.addEventListener('toggle', async () => {
    if (!d.open || lu) return;
    lu = true;
    try {
      const segments = [];
      for (const id of ids) segments.push(await AMGT4CEM_Auth.call(`/geometries/retours/historique/${id}`));
      contenu.replaceChildren();
      for (const s of segments) {
        if (s.oublies) contenu.append(h('p', { class: 'rgl-compteur', text: `${s.oublies} modification(s) plus anciennes ne sont plus détaillées.` }));
        for (const e of s.evenements) {
          const liste = h('ul', {}, ...e.lignes.map((l) => h('li', { text: l })), e.plus ? h('li', { text: `… et ${e.plus} autres` }) : null);
          contenu.append(h('div', { class: 'rgl-pr__evt' },
            h('span', { class: 'rgl-compteur', text: `${jourHeure(e.date)} · ${e.par}` }),
            h('strong', { text: e.titre }),
            e.lignes.length ? liste : null));
        }
      }
      if (!contenu.firstChild) contenu.append(h('p', { class: 'rgl-compteur', text: 'Rien de noté.' }));
    } catch (err) { lu = false; contenu.replaceChildren(h('p', { class: 'rgl-statut rgl-statut--erreur', text: messageServeur(err) })); }
  });
  return d;
}

/** Monte l'écran dans `conteneur`. `opts.retour()` : revenir à Adaptations de plans. */
function monter(conteneur, opts = {}) {
  const R = window.AMGT4CEM_Reglages;
  if (R && R.chaine) R.chaine({ nom: 'Points de retour', retour: () => { R.chaine(null); if (opts.retour) opts.retour(); } });
  conteneur.replaceChildren();
  const statut = h('p', { class: 'rgl-statut', role: 'status' });
  const corps = h('div', {});
  conteneur.append(h('p', { class: 'rgl-note', text: 'Chaque point garde tout le réseau : shapefile, attributs, zones, étiquettes.' }), statut, corps);
  const dire = (texte, type) => { statut.hidden = !texte; statut.className = `rgl-statut${type ? ` rgl-statut--${type}` : ''}`; statut.textContent = texte || ''; };
  let occupe = false;

  async function agir(bouton, attente, fn) {
    if (occupe) return;
    occupe = true;
    const avant = bouton.textContent; bouton.disabled = true; bouton.textContent = attente;
    try { await fn(); } catch (err) { dire(messageServeur(err), 'erreur'); } finally { occupe = false; bouton.disabled = false; bouton.textContent = avant; }
  }

  function demanderRetour(points, k) {
    const p = points[k];
    dire('');
    const { lignes: faits, plusAncien } = depuis(points, k);
    const annonce = plusAncien ? 'Depuis ce point, le réseau est revenu à un état plus ancien. Revenir ici remet exactement l\'état de ce point, y compris ce qui avait été annulé alors.'
      : faits.length ? 'Ce qui a été fait depuis sera remplacé :' : 'Aucune modification n\'est notée depuis ce point.';
    const mot = h('input', { type: 'text', class: 'rgl-input rgl-input--large', placeholder: 'Écrire RETOUR', 'aria-label': 'Écrire RETOUR pour confirmer', autocomplete: 'off', autocapitalize: 'characters' });
    const non = h('button', { type: 'button', class: 'rgl-btn', text: 'Annuler' });
    const oui = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Revenir' });
    oui.disabled = true;
    mot.addEventListener('input', () => { oui.disabled = mot.value.trim().toUpperCase() !== 'RETOUR'; });
    non.addEventListener('click', () => { if (!occupe) afficher(); });
    oui.addEventListener('click', () => agir(oui, 'Retour en cours…', async () => {
      non.disabled = true;
      let r;
      try { r = await AMGT4CEM_Auth.call(`/geometries/retours/${p.id}/revenir`, { method: 'POST', body: { mot: 'RETOUR' } }); } catch (err) {
        non.disabled = false;
        if (!err.status) throw new Error('Le serveur n\'a pas confirmé. Rouvrez cet écran pour vérifier avant de recommencer.');
        throw err;
      }
      if (window.AMGT4CEM_Stockage) await AMGT4CEM_Stockage.actualiser();
      await afficher();
      dire(r.avertissement || `Le réseau est revenu à l'état du ${jourHeure(p.date)}. Rechargez les pages ouvertes.`, r.avertissement ? 'erreur' : 'ok');
    }));
    corps.replaceChildren(h('div', { class: 'rgl-confirmation rgl-pr__confirmation' },
      h('p', {}, h('strong', { text: `Revenir au ${jourHeure(p.date)} ?` })),
      h('p', { text: annonce }),
      faits.length && !plusAncien ? h('ul', {}, ...faits.map((t) => h('li', { text: t }))) : null,
      h('p', { text: 'L\'état actuel est gardé dans un nouveau point. Les identifiants déjà donnés restent réservés.' }),
      mot,
      h('div', { class: 'rgl-actions' }, non, oui)));
    window.scrollTo(0, 0);
  }

  function pied(liste) {
    const t = liste.telechargement;
    const vieux = !t || Date.now() - new Date(t.date).getTime() > JOURS_AVANT_ALERTE * 86400000;
    const etat = h('p', { class: vieux ? 'rgl-pr__alerte' : 'rgl-note', text: t ? `Dernière sauvegarde téléchargée : le ${jourHeure(t.date)} (${t.par}).` : 'Dernière sauvegarde téléchargée : jamais.' });
    const b = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary rgl-pr__creer', text: 'Créer un point et le télécharger' });
    b.addEventListener('click', () => agir(b, 'Création…', async () => {
      const point = await AMGT4CEM_Auth.call('/geometries/retours', { method: 'POST', body: {} });
      let nom;
      try { nom = await telechargerPoint(point.id); } catch (err) { await afficher(); throw new Error(`Le point est créé, mais le téléchargement a échoué (${messageServeur(err)}).`); }
      await afficher();
      dire(`Point créé. Fichier ${nom} : à ranger sur l'espace de l'équipe.`, 'ok');
    }));
    return h('div', { class: 'rgl-pr__pied' }, etat, b, h('p', { class: 'rgl-aide', text: 'Les fiches de signalement ne sont pas dans cette sauvegarde.' }));
  }

  async function afficher() {
    let liste;
    try { liste = await AMGT4CEM_Auth.call('/geometries/retours'); } catch (err) { corps.replaceChildren(); dire(messageServeur(err), 'erreur'); return; }
    corps.replaceChildren();
    dire('');
    if (window.AMGT4CEM_Stockage && AMGT4CEM_Stockage.source() !== 'r2') corps.append(h('p', { class: 'rgl-pr__alerte', text: 'La source de lecture est le dépôt : les points de retour ne couvrent que les données de R2.' }));
    const points = liste.points;
    const visibles = points.map((p, k) => ({ p, k })).filter((x) => x.p.photo);
    const bloc = h('section', { class: 'rgl-bloc rgl-pr__liste' });
    if (!visibles.length) bloc.append(h('div', { class: 'rgl-row' }, h('span', { class: 'rgl-row__body' }, h('span', { class: 'rgl-row__aide', text: 'Aucun point pour l\'instant. Le premier sera pris à la prochaine grosse écriture, ou avec le bouton ci-dessous.' }))));
    let precedent = -1; // indice du point visible plus récent
    visibles.forEach(({ p, k }, rang) => {
      const mensuel = rang >= liste.gardes;
      const revenir = h('button', { type: 'button', class: 'rgl-btn rgl-btn--petit', text: 'Revenir ici' });
      revenir.addEventListener('click', () => { if (!occupe) demanderRetour(points, k); });
      const charger = h('button', { type: 'button', class: 'rgl-btn rgl-btn--petit', text: 'Télécharger' });
      charger.addEventListener('click', () => agir(charger, 'Préparation…', async () => {
        const nom = await telechargerPoint(p.id);
        await afficher();
        dire(`Fichier ${nom} téléchargé : à ranger sur l'espace de l'équipe.`, 'ok');
      }));
      // Journaux entre ce point et le point visible suivant (les points dont la photo est partie gardent leur historique).
      const suite = points.slice(precedent + 1, k + 1).reverse();
      const n = suite.reduce((s, x) => s + (x.modifications || 0), 0);
      precedent = k;
      bloc.append(h('div', { class: 'rgl-row rgl-pr' }, h('span', { class: 'rgl-row__body' },
        h('span', { class: 'rgl-row__text', text: jourHeure(p.date) }),
        h('span', { class: 'rgl-row__aide', text: `${mensuel ? `Point du mois de ${MOIS[Number(morceaux(p.date).month) - 1]}` : p.libelle} · ${p.par}` }),
        h('span', { class: 'rgl-actions' }, charger, revenir),
        n ? detail(`Ce qui a été fait ensuite (${n})`, suite.filter((x) => x.modifications).map((x) => x.id)) : null)));
    });
    if (liste.depart && liste.depart.modifications) {
      bloc.append(h('div', { class: 'rgl-row rgl-pr' }, h('span', { class: 'rgl-row__body' }, detail(`Avant le premier point (${liste.depart.modifications})`, ['depart']))));
    }
    corps.append(bloc, pied(liste));
  }

  dire('Lecture de l\'état du serveur…');
  afficher();
}

window.AMGT4CEM_RetoursEcran = { monter, depuis };
})();
