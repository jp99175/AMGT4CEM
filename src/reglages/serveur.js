/**
 * Réglages > « Services et relais (avancé) » : adresses des services externes (UrbIS, orthophotos, géocodeur),
 * adresse du relais d'enregistrement et code administrateur. Reprend, en un seul écran, les onglets « Sources » et
 * « Serveur » de la fenêtre ⚙ de l'ancienne interface (src/settingsPanel.js, non modifiée), avec les mêmes
 * services (AMGT4CEM_Services, AMGT4CEM_PeLabelAnchors) : les valeurs enregistrées sont donc les mêmes.
 *
 * Réservé au droit « utilisateurs » (comme l'était l'engrenage). Le code administrateur du relais n'est jamais
 * enregistré : il n'est gardé que le temps de l'onglet du navigateur (sessionStorage).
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

const CHAMPS = [
  { cle: 'urbisTuilesUrl', libelle: 'Fond UrbIS — adresse du service de tuiles (WMTS)' },
  { cle: 'urbisTuilesLayer', libelle: 'Fond UrbIS — nom de la couche de tuiles' },
  { cle: 'urbisUrl', libelle: 'Fond UrbIS, repli — adresse du service WMS' },
  { cle: 'urbisLayers', libelle: 'Fond UrbIS, repli — nom de la couche WMS' },
  { cle: 'brucielHistoriqueUrl', libelle: 'Orthophotos historiques (1935–1996) — adresse du service WMS' },
  { cle: 'brucielRecentUrl', libelle: 'Orthophotos récentes (2004–2022) — adresse du service WMS' },
  { cle: 'flandreUrl', libelle: 'Orthophotos Flandre (2000–2025) — adresse du service WMS' },
  { cle: 'geocoderUrl', libelle: 'Recherche d\'adresses — adresse du géocodeur' },
  { cle: 'relayUrl', libelle: 'Adresse du relais d\'enregistrement', placeholder: 'https://…workers.dev' },
];

async function monter(conteneur) {
  conteneur.textContent = '';
  conteneur.append(h('p', { class: 'rgl-note', text: 'Chargement…' }));
  await AMGT4CEM_Services.load(); // valeurs du serveur à jour
  conteneur.textContent = '';

  const valeurs = AMGT4CEM_Services.current();
  const champs = {};
  const ligne = (c) => {
    const input = h('input', { type: 'text', class: 'rgl-input rgl-input--large', autocomplete: 'off', autocapitalize: 'none', spellcheck: 'false', ...(c.placeholder ? { placeholder: c.placeholder } : {}) });
    input.value = valeurs[c.cle] || '';
    champs[c.cle] = input;
    return h('label', { class: 'rgl-champ' }, h('span', { text: c.libelle }), input);
  };

  // Mode d'affichage du fond UrbIS (commun à tous les agents) : tuiles avec WMS en repli, ou WMS seul.
  const mode = h('select', { class: 'rgl-input rgl-input--large' },
    h('option', { value: 'tuiles', text: 'Tuiles, avec le WMS en repli' }),
    h('option', { value: 'wms', text: 'WMS seul (sans les tuiles)' }));
  mode.value = valeurs.urbisMode === 'wms' ? 'wms' : 'tuiles';

  const code = h('input', { type: 'password', class: 'rgl-input rgl-input--large', autocomplete: 'off' });
  const majCode = () => {
    code.value = '';
    code.placeholder = AMGT4CEM_PeLabelAnchors.getAdminCode() ? 'Code déjà saisi (laisser vide pour le garder)' : 'Code administrateur du relais';
  };
  majCode();
  const codeActuel = () => code.value.trim() || AMGT4CEM_PeLabelAnchors.getAdminCode();

  const statut = h('p', { class: 'rgl-statut', role: 'status', hidden: '' });
  const dire = (texte, genre) => {
    statut.textContent = texte;
    statut.hidden = !texte;
    statut.className = `rgl-statut${genre ? ` rgl-statut--${genre}` : ''}`;
  };

  const tester = h('button', { type: 'button', class: 'rgl-btn', text: 'Tester le relais' });
  tester.addEventListener('click', async () => {
    dire('Test en cours…');
    try { dire(await AMGT4CEM_PeLabelAnchors.checkConnection(champs.relayUrl.value.trim(), codeActuel()), 'ok'); } catch (err) { dire(err.message, 'erreur'); }
  });

  const enregistrer = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Enregistrer' });
  enregistrer.addEventListener('click', async () => {
    const saisie = { ...Object.fromEntries(Object.entries(champs).map(([k, input]) => [k, input.value.trim()])), urbisMode: mode.value };
    const c = codeActuel();
    const relais = saisie.relayUrl || AMGT4CEM_CONFIG.peLabelAnchorsRelayUrl;
    if (!relais || !c) { dire('Pour enregistrer sur le serveur : renseigner l\'adresse du relais et le code administrateur.', 'erreur'); return; }
    dire('Enregistrement sur le serveur…');
    enregistrer.disabled = true;
    try {
      await AMGT4CEM_Services.save(saisie, relais, c);
      AMGT4CEM_PeLabelAnchors.setAdminCode(c);
      majCode();
      dire('Enregistré sur le serveur. Appliqué à tous après le redéploiement du site (1 à 3 minutes) ; rechargez ensuite la page. Sur cet appareil, la valeur enregistrée est gardée en attendant.', 'ok');
    } catch (err) {
      AMGT4CEM_PeLabelAnchors.setAdminCode(''); // un code refusé ne doit pas rester en mémoire
      majCode();
      dire(err.message, 'erreur');
    } finally { enregistrer.disabled = false; }
  });

  conteneur.append(
    h('p', { class: 'rgl-note', text: 'Réglages communs à tous les agents, enregistrés sur le serveur. À modifier uniquement si l\'un de ces services externes change d\'adresse.' }),
    h('section', { class: 'rgl-bloc rgl-bloc--formulaire' }, h('h2', { class: 'rgl-bloc__titre', text: 'Services externes' }), h('p', { class: 'rgl-aide', text: 'Par défaut, le fond UrbIS s\'affiche avec les tuiles ; le WMS n\'est utilisé qu\'en repli, si les tuiles ne répondent pas. « WMS seul » affiche toujours le WMS, pour tous les agents.' }), h('label', { class: 'rgl-champ' }, h('span', { text: 'Fond UrbIS — mode d\'affichage' }), mode), ...CHAMPS.slice(0, -1).map(ligne)),
    h('section', { class: 'rgl-bloc rgl-bloc--formulaire' }, h('h2', { class: 'rgl-bloc__titre', text: 'Relais d\'enregistrement' }),
      ligne(CHAMPS[CHAMPS.length - 1]),
      h('label', { class: 'rgl-champ' }, h('span', { text: 'Code administrateur' }), code),
      h('p', { class: 'rgl-aide', text: 'Le code n\'est jamais enregistré : il n\'est gardé que le temps de cet onglet du navigateur.' })),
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
  // Points de retour et sauvegarde du réseau (src/reglages/retoursEcran.js), affichés dans ce même écran.
  const points = h('button', { type: 'button', class: 'rgl-row rgl-row--action' },
    h('span', { class: 'rgl-row__body' },
      h('span', { class: 'rgl-row__text', text: 'Points de retour' }),
      h('span', { class: 'rgl-row__aide', text: 'Revenir à un état antérieur du réseau, ou en télécharger une copie.' })),
    (() => { const c = h('span', { class: 'rgl-row__chevron', 'aria-hidden': 'true' }); c.innerHTML = window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg('chevronDroite') : '›'; return c; })());
  points.addEventListener('click', () => {
    if (!window.AMGT4CEM_RetoursEcran) return;
    window.scrollTo(0, 0);
    AMGT4CEM_RetoursEcran.monter(conteneur, { retour: () => monterPlans(conteneur) });
  });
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
    h('section', { class: 'rgl-bloc' },
      h('h2', { class: 'rgl-bloc__titre', text: 'Sauvegarde du réseau' }),
      points),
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
    // Services et relais : droit « utilisateurs » (la ligne n'apparaît pas sans lui).
    ...(AMGT4CEM_Auth.aDroit('utilisateurs', s) ? [{
      texte: 'Services et relais',
      aide: 'Adresses des services externes (UrbIS, orthophotos, géocodeur) et du relais d\'enregistrement.',
      ecran: { id: 'services', titre: 'Services et relais', monter },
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
  ],
});
})();
