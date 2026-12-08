/**
 * Réglages > Administration temporaire > « Reprise des repères de planches » (droits « utilisateurs » et « plans »).
 * FONCTION TEMPORAIRE (08/12/2026) : envoie une fois dans R2 les repères de planches que seul le dépôt possède
 * (data/plans-patrimoine/etiquettes-planches.json), pour que R2 devienne la seule source du privé. Le serveur refuse d'écraser un
 * fichier déjà présent. Quand R2 et le dépôt concordent, le bouton « Retirer cette fonction » la masque de la liste (sur cet
 * appareil) ; le code lui-même se retire au commit suivant (ce fichier, sa ligne dans reglages.js, config.js et sw.js).
 */
(function () {
const NOM = 'reperes-planches';
const CLE_RETIRE = 'amgt4cem.admin.reperesPlanches.retire';
const CHAMPS = ['r1', 'a1', 'r2', 'a2', 'ref']; // champs que le serveur conserve (workers/depot/geometries.js, controlerEtiquettes)

const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;

function estRetiree() {
  try { return localStorage.getItem(CLE_RETIRE) === '1'; } catch (err) { return false; }
}

/** Réduit une définition aux champs que le serveur conserve, pour comparer ce qui a été envoyé et ce qui est relu. */
function reduire(d) {
  const o = {};
  for (const c of CHAMPS) if (d && d[c] !== undefined) o[c] = d[c];
  return JSON.stringify(o);
}

/** Écarts entre deux jeux d'étiquettes { clé: définition } : { manquantes, enPlus, differentes } (listes de clés). */
function comparer(depot, r2) {
  const cles = (o) => Object.keys(o || {});
  return {
    manquantes: cles(depot).filter((k) => !(k in r2)),
    enPlus: cles(r2).filter((k) => !(k in depot)),
    differentes: cles(depot).filter((k) => k in r2 && reduire(depot[k]) !== reduire(r2[k])),
  };
}

async function lireDepot() {
  const r = await fetch(`${AMGT4CEM_CONFIG.peLabelAnchorsUrl}?t=${Date.now()}`, { cache: 'no-store' });
  if (!r.ok) throw new Error(`Lecture du dépôt impossible (HTTP ${r.status}).`);
  const j = await r.json();
  return j.labels || {};
}

/** Contenu de R2 : { labels, etag }, ou null si le fichier n'y est pas encore. */
async function lireR2() {
  try {
    const j = await AMGT4CEM_Auth.call(`/etiquettes/${NOM}`);
    return { labels: j.labels || {}, etag: j.etag || null };
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function monter(conteneur) {
  conteneur.replaceChildren();
  const statut = h('p', { class: 'rgl-statut', text: 'Lecture de R2 et du dépôt…' });
  const corps = h('div', {});
  const actions = h('div', { class: 'rgl-actions' });
  conteneur.append(
    h('p', { class: 'rgl-row__aide', text: 'Fonction temporaire : à retirer après usage.' }),
    statut, corps, actions);
  const dire = (t, type) => { statut.className = `rgl-statut${type ? ` rgl-statut--${type}` : ''}`; statut.textContent = t; };
  const ligne = (texte, valeur) => h('div', { class: 'rgl-row' },
    h('span', { class: 'rgl-row__body' },
      h('span', { class: 'rgl-row__text', text: texte }),
      h('span', { class: 'rgl-row__aide', text: valeur })));

  async function afficher() {
    corps.replaceChildren(); actions.replaceChildren();
    let depot; let r2;
    try { [depot, r2] = await Promise.all([lireDepot(), lireR2()]); } catch (err) { dire(`Lecture impossible : ${err.message}`, 'erreur'); return; }
    const nDepot = Object.keys(depot).length;
    corps.append(
      ligne('Dans R2', r2 ? pluriel(Object.keys(r2.labels).length, 'repère') : 'aucun fichier'),
      ligne('Dans le dépôt', pluriel(nDepot, 'repère')));

    if (!r2) {
      dire('R2 n\'a pas encore ces repères.');
      const envoyer = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: `Envoyer les ${nDepot} repères vers R2` });
      envoyer.addEventListener('click', async () => {
        if (!confirm(`Envoyer les ${nDepot} repères de planches du dépôt vers R2 ?\n\nC'est une copie : le dépôt n'est pas modifié, et le serveur refuse si R2 a déjà ce fichier.`)) return;
        envoyer.disabled = true;
        try {
          dire('Envoi vers R2…');
          await AMGT4CEM_Stockage.ecrireEtiquettes(NOM, { labels: depot, etagBase: null });
          await afficher();
        } catch (err) { dire(err.message, 'erreur'); envoyer.disabled = false; }
      });
      actions.append(envoyer);
      return;
    }

    const ec = comparer(depot, r2.labels);
    const ecarts = ec.manquantes.length + ec.enPlus.length + ec.differentes.length;
    if (ecarts) {
      const liste = (t, l) => (l.length ? `${t} (${l.length}) : ${l.slice(0, 8).join(', ')}${l.length > 8 ? '…' : ''}` : '');
      dire(['R2 et le dépôt ne concordent pas.', liste('Absents de R2', ec.manquantes), liste('Seulement dans R2', ec.enPlus), liste('Différents', ec.differentes)].filter(Boolean).join('\n'), 'erreur');
      corps.append(h('p', { class: 'rgl-row__aide', text: 'Rien n\'est modifié par cette fonction. Si l\'écart vient de repères déplacés dans R2 depuis, c\'est normal : R2 fait foi.' }));
      return;
    }
    dire(`Vérifié : R2 contient les ${nDepot} repères, identiques à ceux du dépôt. Rien à refaire.`, 'ok');
    const retirer = h('button', { type: 'button', class: 'rgl-btn', text: 'Retirer cette fonction' });
    retirer.addEventListener('click', () => {
      if (!confirm('Retirer cette fonction de la liste ?\n\nLes repères restent dans R2. Le code de la fonction sera supprimé à la prochaine mise à jour de l\'application.')) return;
      try { localStorage.setItem(CLE_RETIRE, '1'); } catch (err) { /* sans mémoire locale : la ligne reste affichée, sans conséquence */ }
      actions.replaceChildren();
      dire('Fonction retirée de la liste (sur cet appareil). Le code sera supprimé à la prochaine mise à jour.', 'ok');
    });
    actions.append(retirer);
  }

  await afficher();
}

window.AMGT4CEM_ReperesPlanchesEcran = { id: 'reperes-planches', titre: 'Reprise des repères de planches', monter, estRetiree, comparer, reduire };
})();
