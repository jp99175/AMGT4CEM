/**
 * Réglages > Administration temporaire > « Envoi des points kilométriques » (droits « utilisateurs » et « plans »).
 * FONCTION TEMPORAIRE (11/12/2026) : dépose dans R2 le fichier pk.json (plan AutoCAD des tunnels recalé tronçon par tronçon,
 * couche Plans patrimoine > Autres > « Points kilométriques (PK) »), choisi sur l'appareil. Le fichier n'est pas dans le dépôt
 * GitHub (donnée privée). Premier dépôt : le serveur refuse d'écraser ; remplacement : l'ancienne version est archivée dans R2.
 * Une fois le fichier dans R2, « Retirer cette fonction » masque la ligne sur l'appareil ; le code se retire dans un commit à part
 * (ce fichier, sa ligne dans reglages.js, config.js et sw.js).
 */
(function () {
const CLE_RETIRE = 'amgt4cem.admin.pkEnvoi.retire';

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

/** Résumé d'un contenu pk.json : nombre de tronçons, de traits et de textes. */
function resumer(j) {
  const lieux = Object.values((j && j.lieux) || {});
  let traits = 0; let textes = 0;
  for (const l of lieux) {
    for (const o of l.objets || []) traits += (o.lignes || []).length;
    textes += (l.textes || []).length;
  }
  return { troncons: lieux.length, traits, textes };
}

/** Contrôle côté appareil (le serveur refait le sien) : Lambert 72 et au moins un tronçon. */
function controler(j) {
  if (!j || typeof j !== 'object') return 'Ce fichier n\'est pas un JSON lisible.';
  if (j.crs !== 'EPSG:31370') return 'Ce fichier n\'est pas en Lambert 72 (crs EPSG:31370 attendu).';
  if (!j.lieux || !Object.keys(j.lieux).length) return 'Ce fichier ne contient aucun tronçon.';
  return null;
}

/** Contenu de R2 : { contenu, etag }, ou null si le fichier n'y est pas encore. */
async function lireR2() {
  try {
    const r = await AMGT4CEM_Auth.call(`/geometries/pk?t=${Date.now()}`, { reponse: true });
    return { contenu: await r.json(), etag: (r.headers.get('ETag') || '').replace(/^W\//, '') }; // ETag faible (W/) rendu par Cloudflare : sans le préfixe
  } catch (err) {
    if (err.status === 404) return null;
    throw err;
  }
}

async function monter(conteneur) {
  conteneur.replaceChildren();
  const statut = h('p', { class: 'rgl-statut', text: 'Lecture de R2…' });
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
  const decrire = (r) => `${pluriel(r.troncons, 'tronçon')}, ${pluriel(r.traits, 'trait')}, ${pluriel(r.textes, 'texte')}`;

  async function afficher() {
    corps.replaceChildren(); actions.replaceChildren();
    let r2;
    try { r2 = await lireR2(); } catch (err) { dire(`Lecture impossible : ${err.message}`, 'erreur'); return; }
    corps.append(ligne('Dans R2', r2
      ? `${decrire(resumer(r2.contenu))}${r2.contenu.deposeLe ? `, déposé le ${new Date(r2.contenu.deposeLe).toLocaleString('fr-BE')}` : ''}`
      : 'aucun fichier'));
    dire(r2 ? 'Le fichier est dans R2. Les blocs se calent avec « Dessiner une zone » ; la couche « PK validés » montre les blocs validés.' : 'R2 n\'a pas encore le fichier pk.json.', r2 ? 'ok' : null);

    // Choix du fichier sur l'appareil, puis contrôle et envoi.
    const choix = h('input', { type: 'file', accept: '.json,application/json' });
    choix.style.display = 'none';
    const choisir = h('button', { type: 'button', class: `rgl-btn${r2 ? '' : ' rgl-btn--primary'}`, text: r2 ? 'Remplacer par un autre pk.json' : 'Choisir le fichier pk.json' });
    choisir.addEventListener('click', () => choix.click());
    choix.addEventListener('change', async () => {
      const f = choix.files && choix.files[0];
      choix.value = '';
      if (!f) return;
      let j;
      try { j = JSON.parse(await f.text()); } catch (err) { dire(`${f.name} : ce n'est pas un JSON lisible.`, 'erreur'); return; }
      const pb = controler(j);
      if (pb) { dire(`${f.name} : ${pb}`, 'erreur'); return; }
      const res = resumer(j);
      const question = r2
        ? `Remplacer le fichier de R2 par ${f.name} (${decrire(res)}) ?\n\nL'ancienne version est archivée dans R2.`
        : `Envoyer ${f.name} (${decrire(res)}) vers R2 ?`;
      if (!confirm(question)) return;
      choisir.disabled = true;
      try {
        dire('Envoi vers R2…');
        await AMGT4CEM_Auth.call('/geometries/pk', { method: 'POST', body: { contenu: j, etagBase: r2 ? r2.etag : null } });
        // La couche relira le fichier au prochain affichage (cache de la page vidé).
        if (typeof AMGT4CEM_PkLayer !== 'undefined') AMGT4CEM_PkLayer._donnees = null;
        await afficher();
      } catch (err) { dire(err.message, 'erreur'); choisir.disabled = false; }
    });
    actions.append(choix, choisir);

    if (r2) {
      const retirer = h('button', { type: 'button', class: 'rgl-btn', text: 'Retirer cette fonction' });
      retirer.addEventListener('click', () => {
        if (!confirm('Retirer cette fonction de la liste ?\n\nLe fichier reste dans R2. Le code de la fonction sera supprimé à une prochaine mise à jour de l\'application.')) return;
        try { localStorage.setItem(CLE_RETIRE, '1'); } catch (err) { /* sans mémoire locale : la ligne reste affichée, sans conséquence */ }
        actions.replaceChildren();
        dire('Fonction retirée de la liste (sur cet appareil). Le code sera supprimé à une prochaine mise à jour.', 'ok');
      });
      actions.append(retirer);
    }
  }

  await afficher();
}

window.AMGT4CEM_PkEnvoiEcran = { id: 'pk-envoi', titre: 'Envoi des points kilométriques', monter, estRetiree, resumer, controler };
})();
