/**
 * Page « Réglages » de la nouvelle interface (home.html?page=reglages).
 *
 * Réservée aux comptes connectés : sans session, l'écran de connexion s'ouvre à l'arrivée. Les réglages sont
 * rangés en BLOCS, chacun réservé à un droit (ou à tout compte connecté) :
 *
 *   AMGT4CEM_Reglages.register({
 *     id: 'attributs',            // identifiant unique
 *     ordre: 30,                  // place dans la page (croissant)
 *     titre: 'Attributs',
 *     droit: 'attributs',         // null : tout compte connecté ; sinon utilisateurs | attributs | plans | vocabulaire
 *     lignes: (session) => [      // une ligne par réglage ou par écran
 *       { texte: '…', aide?: '…', href?: '…', onClick?: () => {} },
 *     ],
 *   });
 *
 * Un bloc sans ligne n'est pas affiché : une étape de la refonte R2 n'ajoute qu'une entrée ici, quand son écran
 * existe. Le serveur de dépôt reste seul juge des droits ; la page ne fait que masquer ce qui ne sert à rien.
 *
 * Une ligne peut aussi ouvrir un SOUS-ÉCRAN (bouton « ‹ Réglages » pour revenir) :
 *   { texte, aide?, ecran: { id, titre, persistant?, monter: (conteneur) => void | Promise } }
 * `persistant` : le conteneur est gardé d'une ouverture à l'autre (utile pour une page qui s'attache à un élément une fois).
 * `pastille: 'Plans'` (ou `['Attributs', 'Plans']` : deux pastilles séparées par « + ») affiche le droit requis à côté du nom ; `desactive: 'raison'` grise la ligne (sans action).
 * Une ligne peut enfin porter un champ de réglage de l'appareil : { texte, aide?, champ: { unite, min, max, valeur(), enregistrer(n) } }.
 *
 * Mon appareil > Affichage (20/11/2026) : durée d'affichage et décalage du pointeur de mesure, dans un sous-écran.
 * Étape 1 (27/10/2026) : « Mon appareil » (compte, version).
 * Étape 2 (27/10/2026) : délai d'affichage des mesures (appareil) ; « Utilisateurs » (page d'administration actuelle,
 * chargée à la demande dans un sous-écran ; depuis le 27/11/2026 dans la section Avancé, avec sa pastille) ; « Services et relais » (src/reglages/serveur.js).
 */
(function () {
const root = document.getElementById('reglages-root');
AMGT4CEM_Auth.init(AMGT4CEM_CONFIG.depot || {});

const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

const LIBELLES_DROITS = { utilisateurs: 'utilisateurs', attributs: 'attributs', plans: 'plans', vocabulaire: 'vocabulaire' };

/** « Droits : utilisateurs, attributs » ou « Aucun droit particulier ». */
function texteDroits(s) {
  const droits = s ? AMGT4CEM_Auth.DROITS.filter((d) => AMGT4CEM_Auth.aDroit(d, s)).map((d) => LIBELLES_DROITS[d]) : [];
  return droits.length ? `Droits : ${droits.join(', ')}` : 'Aucun droit particulier';
}

/** Icône du titre de chaque bloc (registre ; « reglages » = dessin de l'onglet Réglages). En attendant les dessins de Jph. */
const ICONES_BLOCS = { appareil: 'enregistrerLocal', services: 'reglages', utilisateurs: 'personnes', 'admin-temporaire': 'horloge' };
function iconeBloc(id) {
  const nom = ICONES_BLOCS[id];
  if (!nom) return '';
  if (nom === 'reglages') return `<span class="amgt-cadre__masque" style="width:16px;height:22px;-webkit-mask-image:url('./src/nav/icone-reglages.svg');mask-image:url('./src/nav/icone-reglages.svg')"></span>`;
  return window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg(nom) : '';
}

const Reglages = {
  _blocs: [],

  register(bloc) {
    this._blocs = this._blocs.filter((b) => b.id !== bloc.id);
    this._blocs.push({ ordre: 50, droit: null, ...bloc });
    if (this._demarre) render();
  },

  /** Blocs visibles pour cette session, dans l'ordre. */
  visibles(s) {
    return this._blocs
      .filter((b) => !b.droit || AMGT4CEM_Auth.aDroit(b.droit, s))
      .sort((a, b) => a.ordre - b.ordre);
  },
};
window.AMGT4CEM_Reglages = Reglages;

// ------------------------------------------------------------------ préférences de l'appareil
/** Délai d'affichage du résultat d'une mesure (outils de mesure, étape 5). 0 = jusqu'à « Fermer ». */
const CLE_DELAI_MESURE = 'amgt4cem.mesure.delaiMs.v1';
const DELAI_MESURE_DEFAUT = 5000;
Reglages.delaiMesureMs = function () {
  try {
    const v = Number(localStorage.getItem(CLE_DELAI_MESURE));
    if (localStorage.getItem(CLE_DELAI_MESURE) !== null && Number.isFinite(v) && v >= 0) return v;
  } catch (err) { /* réglage local indisponible : valeur par défaut */ }
  return DELAI_MESURE_DEFAUT;
};
Reglages.fixerDelaiMesureMs = function (ms) {
  try { localStorage.setItem(CLE_DELAI_MESURE, String(Math.max(0, Math.round(ms)))); } catch (err) { /* valable pour la session seulement */ }
};
/** Décalage du pointeur au-dessus du doigt (chaîne d'arpenteur et compas), en pixels. 0 = aucun décalage. */
const CLE_DECALAGE_MESURE = 'amgt4cem.mesure.decalagePx.v1';
const DECALAGE_MESURE_DEFAUT = 60;
Reglages.decalageMesurePx = function () {
  try {
    const brut = localStorage.getItem(CLE_DECALAGE_MESURE);
    const v = Number(brut);
    if (brut !== null && Number.isFinite(v) && v >= 0) return v;
  } catch (err) { /* réglage local indisponible : valeur par défaut */ }
  return DECALAGE_MESURE_DEFAUT;
};
Reglages.fixerDecalageMesurePx = function (px) {
  try { localStorage.setItem(CLE_DECALAGE_MESURE, String(Math.max(0, Math.round(px)))); } catch (err) { /* valable pour la session seulement */ }
};

// ------------------------------------------------------------------ chargement à la demande
const dejaCharge = new Map();
function charger(type, url) {
  if (!dejaCharge.has(url)) {
    dejaCharge.set(url, new Promise((ok, ko) => {
      const el = document.createElement(type === 'css' ? 'link' : 'script');
      if (type === 'css') { el.rel = 'stylesheet'; el.href = url; } else el.src = url;
      el.onload = ok;
      el.onerror = () => { dejaCharge.delete(url); ko(new Error(`Chargement impossible : ${url}`)); };
      (type === 'css' ? document.head : document.body).append(el);
    }));
  }
  return dejaCharge.get(url);
}
Reglages.charger = charger;

// ------------------------------------------------------------------ changement de mot de passe
/** Sous-écran « Mot de passe » : ancien + nouveau (8 caractères au moins), par POST /auth/motdepasse. */
function monterMotDePasse(conteneur) {
  const champ = (libelle, autocomplete) => {
    const input = h('input', { type: 'password', class: 'rgl-input rgl-input--large', autocomplete, autocapitalize: 'none', spellcheck: 'false' });
    return { input, ligne: h('label', { class: 'rgl-champ' }, h('span', { text: libelle }), input) };
  };
  const ancien = champ('Mot de passe actuel', 'current-password');
  const nouveau = champ('Nouveau mot de passe (8 caractères au moins)', 'new-password');
  const confirm = champ('Nouveau mot de passe, une seconde fois', 'new-password');
  const statut = h('p', { class: 'rgl-statut', role: 'status', hidden: '' });
  const dire = (texte, genre) => {
    statut.textContent = texte;
    statut.hidden = !texte;
    statut.className = `rgl-statut${genre ? ` rgl-statut--${genre}` : ''}`;
  };
  const envoyer = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Changer le mot de passe' });
  envoyer.addEventListener('click', async () => {
    if (!ancien.input.value) { dire('Saisissez votre mot de passe actuel.', 'erreur'); return; }
    if (nouveau.input.value.length < 8) { dire('Le nouveau mot de passe doit faire 8 caractères au moins.', 'erreur'); return; }
    if (nouveau.input.value !== confirm.input.value) { dire('Les deux saisies du nouveau mot de passe ne sont pas identiques.', 'erreur'); return; }
    if (nouveau.input.value === ancien.input.value) { dire('Le nouveau mot de passe doit être différent de l\'actuel.', 'erreur'); return; }
    dire('Enregistrement…');
    envoyer.disabled = true;
    try {
      await AMGT4CEM_Auth.call('/auth/motdepasse', { method: 'POST', body: { ancien: ancien.input.value, nouveau: nouveau.input.value } });
      for (const c of [ancien, nouveau, confirm]) c.input.value = '';
      dire('Mot de passe changé. Utilisez-le à votre prochaine connexion.', 'ok');
    } catch (err) {
      dire(err.message, 'erreur');
    } finally { envoyer.disabled = false; }
  });
  conteneur.append(
    h('section', { class: 'rgl-bloc rgl-bloc--formulaire' }, ancien.ligne, nouveau.ligne, confirm.ligne),
    statut,
    h('div', { class: 'rgl-actions' }, envoyer));
}

// ------------------------------------------------------------------ Mon appareil > Affichage
const LIGNES_AFFICHAGE = [
  {
    texte: 'Durée d\'affichage d\'une mesure',
    aide: 'Le résultat d\'une mesure reste affiché ce nombre de secondes (0 : jusqu\'à ce que vous touchiez « Fermer »). Réglage propre à cet appareil.',
    champ: { unite: 's', min: 0, max: 600, valeur: () => Reglages.delaiMesureMs() / 1000, enregistrer: (n) => Reglages.fixerDelaiMesureMs(n * 1000) },
  },
  {
    texte: 'Décalage du pointeur de mesure',
    aide: 'Distance entre le doigt et le point mesuré, pour que le doigt ne le cache pas (chaîne d\'arpenteur et compas). 0 : pas de décalage. Réglage propre à cet appareil.',
    champ: { unite: 'px', min: 0, max: 200, valeur: () => Reglages.decalageMesurePx(), enregistrer: (n) => Reglages.fixerDecalageMesurePx(n) },
  },
];
const ECRAN_AFFICHAGE = {
  id: 'affichage',
  titre: 'Affichage',
  monter(conteneur) {
    conteneur.replaceChildren(h('section', { class: 'rgl-bloc' }, ...LIGNES_AFFICHAGE.map(ligneChamp)));
  },
};

/**
 * Ouverture directe d'un sous-écran depuis une autre page (roue dentée de la latte de la carte) : la carte pose
 * `amgt4cem.reglages.ouvrir` = « affichage|<heure> » avant de venir ici. Valable 2 minutes (connexion éventuelle).
 */
function ecranDemande() {
  let v = null;
  try { v = sessionStorage.getItem('amgt4cem.reglages.ouvrir'); sessionStorage.removeItem('amgt4cem.reglages.ouvrir'); } catch (e) { /* stockage indisponible */ }
  if (!v) return null;
  const [id, t] = v.split('|');
  if (!(Date.now() - Number(t) < 120000)) return null;
  return id === 'affichage' ? ECRAN_AFFICHAGE : null;
}

// ------------------------------------------------------------------ blocs
Reglages.register({
  id: 'appareil',
  ordre: 10,
  titre: 'Mon appareil',
  droit: null,
  lignes: (s) => [
    // Les droits du compte (avant : sous-titre de l'en-tête) sont l'aide de cette ligne (charte du 02.12.2026).
    { texte: `Connecté : ${AMGT4CEM_Auth.label(s)}`, aide: texteDroits(s) },
    {
      texte: 'Cartes hors ligne',
      aide: 'Garder sur cet appareil le fond de plan autour des tunnels et des stations choisis, pour consulter la carte sans réseau.',
      ecran: {
        id: 'horsligne',
        titre: 'Cartes hors ligne',
        persistant: true,
        async monter(conteneur) {
          if (conteneur.firstChild) { if (conteneur.__rafraichir) conteneur.__rafraichir(); return; }
          conteneur.append(h('p', { class: 'rgl-note', text: 'Chargement…' }));
          await charger('css', './src/horsLigne/horsLigne.css');
          for (const src of ['./vendor/proj4/proj4.js', './src/shpLoader.js', './src/tuilesLambert.js', './src/horsLigne/magasin.js', './src/horsLigne/ecran.js']) await charger('script', src);
          conteneur.replaceChildren();
          AMGT4CEM_EcranHorsLigne.monter(conteneur);
        },
      },
    },
    {
      texte: 'Affichage',
      aide: 'Durée d\'affichage d\'une mesure, décalage du pointeur de mesure.',
      ecran: ECRAN_AFFICHAGE,
    },
    { texte: 'Mot de passe', aide: 'Changer le mot de passe de votre compte.', ecran: { id: 'motdepasse', titre: 'Mot de passe', monter: monterMotDePasse } },
  ],
});

// Écran des intervenants (liste, fiche, droits, sécurité) : ouvert depuis « Avancé > Utilisateurs » (serveur.js).
Reglages.ECRAN_UTILISATEURS = {
  id: 'utilisateurs',
  titre: 'Utilisateurs',
  persistant: true,
  async monter(conteneur) {
    // La page d'administration actuelle s'attache à un élément #admin-root : on la charge une seule fois.
    if (!conteneur.firstChild) {
      const zone = h('div', { id: 'admin-root' });
      conteneur.append(zone);
      await charger('css', './src/admin/admin.css');
      await charger('script', './src/admin/admin.js');
    }
  },
};

// Outils d'administration de la phase d'essai (sans rapport avec la gestion des comptes) : à retirer à la mise en service.
Reglages.register({
  id: 'admin-temporaire',
  ordre: 95,
  titre: 'Administration temporaire',
  droit: 'utilisateurs',
  lignes: () => [
    ...(window.AMGT4CEM_SauvegardesEcran ? [{
      texte: 'Nettoyage des versions',
      aide: 'Règle de conservation des anciennes versions (attributs, zones, shapefile) et nettoyage immédiat.',
      ecran: window.AMGT4CEM_SauvegardesEcran,
    }] : []),
    ...(window.AMGT4CEM_RemiseAZeroEcran ? [{
      texte: 'Remise à zéro des fiches',
      aide: 'Phase d\'essai : effacer les fiches du serveur et des appareils, repartir de 2026-0001.',
      ecran: window.AMGT4CEM_RemiseAZeroEcran,
    }] : []),
    ...(window.AMGT4CEM_ArborescenceEcran ? [{
      texte: 'Arborescence du stockage',
      aide: 'Tout ce que contient le stockage R2, dossier par dossier (lecture seule).',
      ecran: window.AMGT4CEM_ArborescenceEcran,
    }] : []),
    // Fonction temporaire (08/12/2026) : envoie une fois les repères de planches du dépôt dans R2, puis se retire (src/reglages/reperesPlanchesEcran.js).
    ...(window.AMGT4CEM_ReperesPlanchesEcran && !AMGT4CEM_ReperesPlanchesEcran.estRetiree() ? [{
      texte: 'Reprise des repères de planches',
      pastille: 'Plans',
      aide: 'Envoyer une fois dans R2 les repères de planches que seul le dépôt possède. Fonction temporaire.',
      ...(AMGT4CEM_Auth.aDroit('plans') ? { ecran: window.AMGT4CEM_ReperesPlanchesEcran } : { desactive: 'Réservé aux comptes disposant du droit « plans ».' }),
    }] : []),
    // Fonction temporaire (11/12/2026) : dépose dans R2 le plan des points kilométriques (pk.json), puis se retire (src/reglages/pkEnvoiEcran.js).
    ...(window.AMGT4CEM_PkEnvoiEcran && !AMGT4CEM_PkEnvoiEcran.estRetiree() ? [{
      texte: 'Envoi des points kilométriques',
      pastille: 'Plans',
      aide: 'Déposer dans R2 le fichier pk.json (blocs de rail de la couche « PK validés »). Fonction temporaire.',
      ...(AMGT4CEM_Auth.aDroit('plans') ? { ecran: window.AMGT4CEM_PkEnvoiEcran } : { desactive: 'Réservé aux comptes disposant du droit « plans ».' }),
    }] : []),
  ],
});

// ------------------------------------------------------------------ rendu
function ligneChamp(l) {
  const c = l.champ;
  const input = h('input', { type: 'number', inputmode: 'decimal', min: String(c.min), max: String(c.max), step: '1', class: 'rgl-input', 'aria-label': l.texte });
  input.value = String(c.valeur());
  input.addEventListener('change', () => {
    const n = Number(input.value);
    if (!Number.isFinite(n) || n < c.min || n > c.max) { input.value = String(c.valeur()); return; }
    c.enregistrer(n);
  });
  return h('label', { class: 'rgl-row' }, corpsLigne(l), h('span', { class: 'rgl-row__champ' }, input, h('span', { class: 'rgl-row__unite', text: c.unite || '' })));
}

/** Une pastille par droit ; avec plusieurs droits (liste), un « + » entre elles : il les faut tous. */
function pastilles(p) {
  const liste = Array.isArray(p) ? p : [p];
  const out = [];
  liste.forEach((t, i) => {
    if (i) out.push(h('span', { class: 'rgl-pastille-plus', 'aria-label': 'et', text: '+' }));
    out.push(h('span', { class: 'rgl-pastille', text: t }));
  });
  return out;
}

function corpsLigne(l) {
  // `pastille` : droit requis, affiché à côté du nom (même teinte que les droits de la page Utilisateurs).
  const nom = l.pastille
    ? h('span', { class: 'rgl-row__text rgl-row__text--pastille' }, h('span', { text: l.texte }), ...pastilles(l.pastille))
    : h('span', { class: 'rgl-row__text', text: l.texte });
  return h('span', { class: 'rgl-row__body' }, nom, l.aide ? h('span', { class: 'rgl-row__aide', text: l.aide }) : null);
}

function chevron() {
  const c = h('span', { class: 'rgl-row__chevron', 'aria-hidden': 'true' });
  c.innerHTML = window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg('chevronDroite') : '›';
  return c;
}

function ligne(l) {
  if (l.champ) return ligneChamp(l);
  const corps = corpsLigne(l);
  if (l.desactive) {
    // Partie du menu réservée à un droit que le compte n'a pas : grisée, sans action.
    return h('div', { class: 'rgl-row rgl-row--off', 'aria-disabled': 'true', title: l.desactive }, corps, chevron());
  }
  if (l.href || l.onClick || l.ecran) {
    const el = h(l.href ? 'a' : 'button', l.href ? { class: 'rgl-row rgl-row--action', href: l.href } : { class: 'rgl-row rgl-row--action', type: 'button' },
      corps, chevron());
    if (l.onClick) el.addEventListener('click', l.onClick);
    if (l.ecran) el.addEventListener('click', () => ouvrir(l.ecran));
    return el;
  }
  return h('div', { class: 'rgl-row' }, corps);
}

function bloc(b, s) {
  const lignes = b.lignes(s) || [];
  if (!lignes.length) return null;
  // Cadre de la charte : titre gras avec icône bleu pétrole.
  const titre = h('h2', { class: 'rgl-bloc__titre' });
  titre.innerHTML = `<span class="amgt-cadre__ic" aria-hidden="true">${iconeBloc(b.id)}</span>`;
  titre.append(h('span', { text: b.titre }));
  return h('section', { class: 'rgl-bloc', 'aria-label': b.titre }, titre, ...lignes.map(ligne));
}

// La page a deux vues : la liste des blocs (`principal`) et un sous-écran (`sous`) à la fois.
const principal = h('div', { class: 'rgl-principal' });
const sous = h('div', { class: 'rgl-sous', hidden: '' });
root.append(principal, sous);
const conteneurs = new Map(); // sous-écrans persistants
let ecranOuvert = null;

/** Bandeau de la charte (src/bandeau.js) : « Réglages » au premier écran, « Réglages › écran » ensuite. */
function bandeau(ecran, droite) {
  return AMGT4CEM_Bandeau.creer({
    onglet: 'reglages',
    racine: { nom: 'Réglages', aller: () => quitterEcran() },
    actuel: ecran ? ecran.titre : null,
    droite: droite || null,
  });
}

/** Quitter le sous-écran (bandeau, touche « retour ») : confirmation si des modifications ne sont pas enregistrées. */
function quitterEcran() {
  if (!ecranOuvert) return true;
  if (typeof ecranOuvert.modifs === 'function' && ecranOuvert.modifs() && !window.confirm('Quitter cet écran ? Les modifications non enregistrées seront perdues.')) return false;
  fermer();
  return true;
}

// Touche « retour » du téléphone (geste de retour de l'iPad) : un sous-écran a son entrée d'historique ; retour = premier écran.
window.addEventListener('popstate', () => {
  if (!ecranOuvert || (history.state && history.state.amgtReglages)) return;
  if (niveau3) { // troisième niveau : retour au sous-écran, qui garde son entrée d'historique
    history.pushState({ amgtReglages: ecranOuvert.id }, '');
    niveau3.retour();
    return;
  }
  if (!quitterEcran()) history.pushState({ amgtReglages: ecranOuvert.id }, ''); // on reste sur l'écran
});

async function ouvrir(ecran) {
  if (!(history.state && history.state.amgtReglages)) history.pushState({ amgtReglages: ecran.id }, '');
  else history.replaceState({ amgtReglages: ecran.id }, '');
  ecranOuvert = ecran;
  let conteneur = ecran.persistant ? conteneurs.get(ecran.id) : null;
  if (!conteneur) {
    conteneur = h('div', { class: `rgl-ecran rgl-ecran--${ecran.id}` });
    if (ecran.persistant) conteneurs.set(ecran.id, conteneur);
  }
  sous.replaceChildren(bandeau(ecran), conteneur);
  principal.hidden = true;
  sous.hidden = false;
  window.scrollTo(0, 0);
  try { await ecran.monter(conteneur); } catch (err) { conteneur.append(h('p', { class: 'rgl-note', text: err.message })); }
}

function fermer() {
  ecranOuvert = null;
  niveau3 = null;
  if (history.state && history.state.amgtReglages) history.back(); // l'entrée d'historique du sous-écran disparaît
  sous.hidden = true;
  sous.replaceChildren();
  principal.hidden = false;
  window.scrollTo(0, 0);
}
/** Clic sur l'onglet Réglages du bandeau : retour à la liste principale (avec confirmation si des modifications ne sont pas enregistrées). */
window.AMGT4CEM_PageRacine = () => {
  if (ecranOuvert) quitterEcran();
  else window.scrollTo({ top: 0, behavior: 'smooth' });
};
Reglages.ouvrir = ouvrir;
Reglages.fermer = fermer;
/**
 * Troisième niveau dans un sous-écran (ex. « Réglages › Adaptations de plans › Intégrer au shapefile ») : le bandeau montre
 * la chaîne ; `retour()` ramène au sous-écran (et doit appeler `Reglages.chaine(null)`). `null` : bandeau du sous-écran.
 */
let niveau3 = null; // troisième niveau en cours (Reglages.chaine)
Reglages.chaine = (niveau) => {
  niveau3 = niveau || null;
  if (!ecranOuvert || !sous.firstChild) return;
  const ecran = ecranOuvert;
  const nouveau = niveau
    ? AMGT4CEM_Bandeau.creer({ onglet: 'reglages', racine: { nom: 'Réglages', aller: () => quitterEcran() }, chemin: [{ nom: ecran.titre, aller: niveau.retour }], actuel: niveau.nom })
    : bandeau(ecran);
  sous.firstChild.replaceWith(nouveau);
};


function render() {
  const s = AMGT4CEM_Auth.session();
  if (!s && ecranOuvert) fermer(); // déconnexion : retour à la page principale
  if (ecranOuvert) return; // ne pas défaire un sous-écran en cours de saisie
  principal.textContent = '';
  principal.append(bandeau(null)); // « Réglages » (l'icône de compte est remplacée par la ligne d'identité en bas de page)

  if (!s) {
    const b = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Se connecter' });
    b.addEventListener('click', demander);
    const titre = h('h2', { class: 'rgl-bloc__titre' });
    titre.innerHTML = `<span class="amgt-cadre__ic" aria-hidden="true">${window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg('personnes') : ''}</span>`;
    titre.append(h('span', { text: 'Connexion' }));
    principal.append(h('section', { class: 'rgl-bloc' }, titre,
      h('div', { class: 'rgl-bloc__corps' }, h('p', { class: 'rgl-note', text: 'Les réglages sont réservés aux agents identifiés.' }), b)),
      ligneIdentite(null));
    return;
  }
  for (const b of Reglages.visibles(s)) {
    const el = bloc(b, s);
    if (el) principal.append(el);
  }
  principal.append(ligneIdentite(s));
  const demande = ecranDemande();
  if (demande) ouvrir(demande);
}

/** Bas de page, comme dans Saisie : « Connecté : Prénom Nom (matricule) · Se déconnecter » ou « Non connecté · Se connecter ». */
function ligneIdentite(s) {
  const btn = h('button', { type: 'button', class: 'rgl-lien', text: s ? 'Se déconnecter' : 'Se connecter' });
  btn.addEventListener('click', async () => {
    if (s) { AMGT4CEM_Auth.logout(); render(); } else await demander();
  });
  return h('footer', { class: 'rgl-pied' }, h('p', { class: 'rgl-identite' }, s ? `Connecté : ${AMGT4CEM_Auth.label(s)} · ` : 'Non connecté · ', btn));
}

async function demander() {
  await AMGT4CEM_Auth.ensure({ message: 'Connectez-vous pour accéder aux réglages.' });
  render();
}

AMGT4CEM_Auth.onChange(render);
document.addEventListener('visibilitychange', () => { if (!document.hidden) render(); });
Reglages._demarre = true;
render();
if (!AMGT4CEM_Auth.session()) demander();
// Droits relus auprès du serveur à l'ouverture : la liste s'affiche tout de suite avec les droits de la session, puis se
// redessine seule (via onChange) si un droit a changé depuis la connexion.
AMGT4CEM_Auth.rafraichirDroits();
AMGT4CEM_Auth.surveillerExpiration();
})();
