/**
 * Réglages > Avancé > « Relais d'enregistrement » : adresse du relais par lequel l'application écrit sur le serveur.
 * Les adresses des services externes sont dans « Sources et stockage » (sourcesStockage.js), depuis le 16/12/2026.
 *
 * Réservé au droit « utilisateurs ». Le code administrateur du relais est demandé par une fenêtre au moment d'enregistrer
 * et n'est jamais enregistré : il n'est gardé que le temps de l'onglet du navigateur (sessionStorage).
 * Contient aussi l'écran « Adaptations de plans » et la déclaration du bloc Avancé.
 */
(function () {
const Reglages = window.AMGT4CEM_Reglages;

const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

const MSG_CODE = 'Demandé pour enregistrer sur le serveur. Il n\'est jamais enregistré : il est gardé seulement le temps de cet onglet du navigateur.';

/**
 * Écran « Relais d'enregistrement » : l'adresse du relais, par lequel l'application écrit sur le serveur. Les adresses des
 * services externes se modifient dans « Sources et stockage ». Le code administrateur est demandé par une fenêtre au moment
 * de tester ou d'enregistrer (gardé seulement le temps de l'onglet).
 */
async function monter(conteneur) {
  conteneur.textContent = '';
  conteneur.append(h('p', { class: 'rgl-note', text: 'Chargement…' }));
  await AMGT4CEM_Services.load(); // valeurs du serveur à jour
  conteneur.textContent = '';

  const valeurs = AMGT4CEM_Services.current();
  const input = h('input', { type: 'text', class: 'rgl-input rgl-input--large', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', placeholder: 'https://…workers.dev' });
  input.value = valeurs.relayUrl || '';

  const statut = h('p', { class: 'rgl-statut', role: 'status', hidden: '' });
  const dire = (texte, genre) => {
    statut.textContent = texte;
    statut.hidden = !texte;
    statut.className = `rgl-statut${genre ? ` rgl-statut--${genre}` : ''}`;
  };

  const tester = h('button', { type: 'button', class: 'rgl-btn', text: 'Tester le relais' });
  tester.addEventListener('click', async () => {
    const code = await AMGT4CEM_PeLabelAnchors.demanderCode(MSG_CODE);
    if (!code) { dire('Test annulé : le code administrateur n\'a pas été saisi.'); return; }
    dire('Test en cours…');
    try { dire(await AMGT4CEM_PeLabelAnchors.checkConnection(input.value.trim(), code), 'ok'); } catch (err) { AMGT4CEM_PeLabelAnchors.setAdminCode(''); dire(err.message, 'erreur'); }
  });

  const enregistrer = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Enregistrer' });
  enregistrer.addEventListener('click', async () => {
    const relais = input.value.trim();
    if (!relais) { dire('Renseigner l\'adresse du relais.', 'erreur'); return; }
    const code = await AMGT4CEM_PeLabelAnchors.demanderCode(MSG_CODE);
    if (!code) { dire('Enregistrement annulé : le code administrateur n\'a pas été saisi.'); return; }
    dire('Enregistrement sur le serveur…');
    enregistrer.disabled = true;
    try {
      await AMGT4CEM_Services.save({ ...valeurs, relayUrl: relais }, relais, code);
      dire('Enregistré sur le serveur. Appliqué à tous après le redéploiement du site (1 à 3 minutes) ; rechargez ensuite la page. Sur cet appareil, la valeur enregistrée est gardée en attendant.', 'ok');
    } catch (err) {
      dire(err.message, 'erreur'); // un code refusé est déjà oublié (putToRelay)
    } finally { enregistrer.disabled = false; }
  });

  conteneur.append(
    h('p', { class: 'rgl-note', text: 'Adresse du relais par lequel l\'application écrit sur le serveur. Les adresses des services externes se modifient dans « Sources et stockage ».' }),
    h('section', { class: 'rgl-bloc rgl-bloc--formulaire' }, h('h2', { class: 'rgl-bloc__titre', text: 'Relais d\'enregistrement' }),
      h('label', { class: 'rgl-champ' }, h('span', { text: 'Adresse du relais d\'enregistrement' }), input)),
    statut,
    h('div', { class: 'rgl-actions' }, tester, enregistrer));
  if (AMGT4CEM_Services.enAttente()) dire('Un enregistrement récent est en cours de déploiement sur le site (1 à 3 minutes) : les valeurs affichées sont celles que vous avez enregistrées.', 'ok');
}

/** Écran « Adaptations de plans » : outils de la page carte réservés au droit « plans » (paramètres locaux, src/plansPrefs.js). */
function monterPlans(conteneur) {
  conteneur.textContent = '';
  const P = AMGT4CEM_PlansPrefs;
  const case_ = h('input', { type: 'checkbox', class: 'rgl-check' });
  case_.checked = P.lieuxActif();
  case_.addEventListener('change', () => P.fixerLieuxActif(case_.checked));
  // Intégration des zones dessinées dans le shapefile (src/reglages/integrationZones.js), affichée dans ce même écran.
  const integration = h('button', { type: 'button', class: 'rgl-row rgl-row--action' },
    h('span', { class: 'rgl-row__body' },
      h('span', { class: 'rgl-row__text', text: 'Intégrer au shapefile' }),
      h('span', { class: 'rgl-row__aide', text: 'Ajouter au shapefile les zones dessinées, ou en retirer des objets.' })),
    (() => { const c = h('span', { class: 'rgl-row__chevron', 'aria-hidden': 'true' }); c.innerHTML = window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg('chevronDroite') : '›'; return c; })());
  integration.addEventListener('click', async () => {
    if (!window.AMGT4CEM_IntegrationZones) return;
    window.scrollTo(0, 0);
    const e = await AMGT4CEM_IntegrationZones.monter(conteneur, { retour: () => { ECRAN_PLANS.modifs = () => false; monterPlans(conteneur); } });
    ECRAN_PLANS.modifs = () => e.modifs();
  });
  ECRAN_PLANS.modifs = () => false;
  // Édition des étiquettes de planche et de tronçon : sur la carte, en mode édition (src/peLabelEditor/).
  const etiquettes = h('button', { type: 'button', class: 'rgl-row rgl-row--action' },
    h('span', { class: 'rgl-row__body' },
      h('span', { class: 'rgl-row__text', text: 'Modifier les étiquettes de planche et de tronçon' }),
      h('span', { class: 'rgl-row__aide', text: 'Ouvre la carte en mode édition.' })),
    (() => { const c = h('span', { class: 'rgl-row__chevron', 'aria-hidden': 'true' }); c.innerHTML = window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg('chevronDroite') : '›'; return c; })());
  etiquettes.addEventListener('click', () => location.assign('home.html?page=carto&etiquettes=1'));
  // Un seul cadre « Outils de zone » : l'affichage du bouton (réglage de l'appareil) puis l'intégration au shapefile (données de tous).
  conteneur.append(
    h('p', { class: 'rgl-note', text: 'Outils d\'adaptation de la carte, réservés au droit « plans ».' }),
    h('section', { class: 'rgl-bloc' },
      h('h2', { class: 'rgl-bloc__titre', text: 'Outils de zone' }),
      h('label', { class: 'rgl-row' },
        h('span', { class: 'rgl-row__body' },
          h('span', { class: 'rgl-row__text', text: 'Dessiner / modifier une zone' }),
          h('span', { class: 'rgl-row__aide', text: 'Affiche le bouton sur la page Carte (sous le bouton de forage). Réglage propre à cet appareil et à votre compte.' })),
        case_),
      integration),
    h('section', { class: 'rgl-bloc' },
      h('h2', { class: 'rgl-bloc__titre', text: 'Étiquettes de plans' }),
      etiquettes),
    // Stockage des données : source de lecture (dépôt ou R2), état de R2, chargement initial (src/reglages/stockageEcran.js).
    ...(window.AMGT4CEM_StockageEcran ? [AMGT4CEM_StockageEcran.cadre()] : []),
    ...(window.AMGT4CEM_DepotEcran ? [AMGT4CEM_DepotEcran.cadre()] : []));
}

const ECRAN_PLANS = { id: 'plans', titre: 'Adaptations de plans', monter: monterPlans, modifs: () => false };
// Retour du mode édition des étiquettes (src/app.js pose « amgt4cem.reglages.plans » = heure) : on rouvre directement cet écran.
setTimeout(() => {
  let t = null;
  try { t = sessionStorage.getItem('amgt4cem.reglages.plans'); sessionStorage.removeItem('amgt4cem.reglages.plans'); } catch (e) { /* stockage indisponible */ }
  if (t && Date.now() - Number(t) < 120000 && AMGT4CEM_Auth.session() && AMGT4CEM_Auth.aDroit('plans')) Reglages.ouvrir(ECRAN_PLANS);
}, 0);

Reglages.register({
  id: 'services',
  ordre: 90,
  titre: 'Avancé',
  droit: null, // chaque ligne porte son propre droit
  lignes: (s) => [
    // Sources et stockage (onglet Carte) : droit « utilisateurs », à renommer « admin » plus tard.
    ...(AMGT4CEM_Auth.aDroit('utilisateurs', s) && window.AMGT4CEM_SourcesStockage ? [{
      texte: 'Sources et stockage',
      aide: 'Où chaque couche et chaque outil de la carte lit ses données ; adresses des services externes.',
      ecran: AMGT4CEM_SourcesStockage.ecran,
    }] : []),
    // Relais d'enregistrement : droit « utilisateurs » (la ligne n'apparaît pas sans lui).
    ...(AMGT4CEM_Auth.aDroit('utilisateurs', s) ? [{
      texte: 'Relais d\'enregistrement',
      aide: 'Adresse du relais par lequel l\'application écrit sur le serveur.',
      ecran: { id: 'services', titre: 'Relais d\'enregistrement', monter },
    }] : []),
    // Utilisateurs : droit « utilisateurs » ; grisée sans lui (écran défini dans reglages.js : liste des intervenants, droits, sécurité).
    {
      texte: 'Utilisateurs',
      pastille: 'Utilisateurs',
      aide: 'Intervenants, droits, trigrammes, codes d\'activation et sécurité des mots de passe.',
      ...(AMGT4CEM_Auth.aDroit('utilisateurs', s) && Reglages.ECRAN_UTILISATEURS ? { ecran: Reglages.ECRAN_UTILISATEURS } : { desactive: 'Réservé aux comptes disposant du droit « utilisateurs ».' }),
    },
    // Attributs : droit « attributs » ; grisée sans lui (écran défini dans attributs.js).
    {
      texte: 'Attributs',
      pastille: 'Attributs',
      aide: 'Tableau des noms, genres et références des stations, tunnels, dépôts, ouvrages et planches.',
      ...(AMGT4CEM_Auth.aDroit('attributs', s) && window.AMGT4CEM_AttributsEcran ? { ecran: window.AMGT4CEM_AttributsEcran } : { desactive: 'Réservé aux comptes disposant du droit « attributs ».' }),
    },
    // Adaptations de plans : droit « plans » ; grisée sans lui.
    {
      texte: 'Adaptations de plans',
      pastille: 'Plans',
      aide: 'Outils d\'adaptation de la carte (zones, étiquettes de plans).',
      ...(AMGT4CEM_Auth.aDroit('plans', s) ? { ecran: ECRAN_PLANS } : { desactive: 'Réservé aux comptes disposant du droit « plans ».' }),
    },
    // Sauvegardes du réseau : les deux droits « attributs » et « plans » (badges séparés, signe +) ; écran défini dans retoursEcran.js.
    {
      texte: 'Sauvegardes du réseau',
      pastille: ['Attributs', 'Plans'],
      aide: 'Sauvegarder, consulter l\'historique, restaurer.',
      ...((AMGT4CEM_Auth.aDroit('attributs', s) && AMGT4CEM_Auth.aDroit('plans', s)) && window.AMGT4CEM_RetoursEcran ? { ecran: window.AMGT4CEM_RetoursEcran } : { desactive: 'Réservé aux comptes disposant des deux droits « attributs » et « plans ».' }),
    },
  ],
});
})();
