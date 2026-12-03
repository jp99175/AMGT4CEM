/**
 * Fiche de consultation d'une entrée « Signalement / demande » (lecture seule), commune à la carte et aux listes.
 *
 * Spécification : claude/refonte-fiche-consultation.md (projet AMGT4CEM). Décisions du 30.11.2026 :
 *  - téléphone (< 900 px) : plein écran au-dessus de la vue d'origine, barre de navigation masquée ;
 *    grand écran : panneau à droite (420 à 520 px), la carte reste visible ;
 *  - la vue d'origine n'est jamais touchée (carte, couches, filtres, pop-up, position de la liste) : la fiche se pose
 *    par-dessus. La touche « retour » du téléphone ferme la fiche (une entrée d'historique est ajoutée à l'ouverture) ;
 *  - pas de photo de couverture dans l'en-tête ; agrandissement des photos = celui d'avant (un toucher l'élargit) ;
 *  - pas de copie hors ligne des fiches : sans réseau, on montre ce qu'on a (résumé de la liste ou du pop-up, et
 *    l'entrée de cet appareil si elle y est) ;
 *  - mini-carte = une image du fond UrbIS (WMS, Lambert 72) centrée sur le point, sans seconde carte Leaflet ;
 *  - la consultation n'écrit rien : seules les actions de la barre (Modifier, PDF, ⋮) agissent, comme avant.
 *
 * AMGT4CEM_FicheConsultation.ouvrir({
 *   reference,            // AAAA-NNNN
 *   resume,               // ligne de l'index du serveur, ou entrée de cet appareil : affichée tout de suite
 *   local,                // facultatif : async () => entrée de cet appareil (photos locales), pour l'affichage sans réseau
 *   modifier,             // { href } ou { onClick } (barre d'actions) ; absent = pas de bouton Modifier
 *   voirSurCarte,         // facultatif : () => void ; défaut = ouvrir la carte sur l'entrée (?page=carto&voir=…)
 *   onStatut, onSupprime, // appelées après un changement de statut / une suppression (la vue d'origine se met à jour)
 * })
 * AMGT4CEM_FicheConsultation.fermer()
 */
(function () {
const ICO = (nom, taille) => AMGT4CEM_Icones.svg(nom, taille ? { taille } : undefined);
const GRAND_ECRAN = '(min-width: 900px)';
const pad = (n) => String(n).padStart(2, '0');

/** JJ.MM.AAAA, depuis « AAAA-MM-JJ » (sans fuseau) ou un horodatage ISO ; '' si illisible. */
function jour(v) {
  if (!v) return '';
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  if (m) return `${m[3]}.${m[2]}.${m[1]}`;
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${pad(d.getDate())}.${pad(d.getMonth() + 1)}.${d.getFullYear()}`;
}
function jourHeure(v) {
  const d = new Date(v);
  return Number.isNaN(d.getTime()) ? '' : `${jour(v)} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
}
const versionTexte = (v) => `v0.${pad(Number(v) || 1)}`;

function el(tag, cls, texte) {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texte != null && texte !== '') e.textContent = texte;
  return e;
}

/** Couleur de la pastille de statut (le libellé reste toujours écrit : la couleur n'est qu'un repère). */
const TEINTES = {
  NOUVEAU: 'bleu', A_OBJECTIVER: 'petrole', EN_ANALYSE: 'violet', EN_ATTENTE: 'ambre',
  EN_SURVEILLANCE: 'orange', EN_TRAITEMENT: 'vert', CLOTURE: 'gris', FUSIONNE: 'gris',
};

const Fiche = {
  _el: null,
  _ctx: null,
  _jeton: 0,

  ouvrir(ctx) {
    if (!ctx || !ctx.reference) return;
    const remplace = !!this._el;
    if (this._el) { this._ensuite = null; this._retirer(); }
    this._ctx = ctx;
    this._retourFocus = document.activeElement;
    this._construireCadre();
    // Touche « retour » du téléphone : une entrée d'historique (même adresse) que popstate retire en fermant.
    const etat = { amgtFiche: ctx.reference };
    if (remplace && history.state && history.state.amgtFiche) history.replaceState(etat, '');
    else history.pushState(etat, '');
    this._charger();
  },

  /** Ferme la fiche (bouton, Échap) : on repasse par l'historique si l'entrée de la fiche est la courante. */
  fermer(ensuite) {
    if (!this._el) { if (ensuite) ensuite(); return; }
    this._ensuite = ensuite || null; // action à faire une fois la fiche refermée (ex. ouvrir le formulaire)
    if (history.state && history.state.amgtFiche) history.back(); // popstate → _retirer()
    else this._retirer();
  },

  _retirer() {
    if (!this._el) return;
    this._jeton += 1; // les chargements en cours n'écrivent plus nulle part
    for (const u of this._urls || []) URL.revokeObjectURL(u);
    this._urls = [];
    this._el.remove();
    this._el = null;
    document.documentElement.classList.remove('amgt-fc-ouverte');
    const f = this._retourFocus;
    this._retourFocus = null;
    if (f && document.contains(f) && typeof f.focus === 'function') { try { f.focus({ preventScroll: true }); } catch (err) { /* sans importance */ } }
    const ensuite = this._ensuite;
    this._ensuite = null;
    if (ensuite) ensuite();
  },

  _url(blob) {
    const u = URL.createObjectURL(blob);
    (this._urls = this._urls || []).push(u);
    return u;
  },

  _construireCadre() {
    const racine = el('div', 'amgt-fc');
    racine.setAttribute('role', 'dialog');
    racine.setAttribute('aria-label', `Fiche ${this._ctx.reference}`);
    // Bandeau de la charte (src/bandeau.js) : « Carte › 2026-0002 », ou « Saisie › Mes dernières entrées › 2026-0002 » depuis
    // une liste (ctx.fil). Le niveau au-dessus ferme la fiche. Sur grand écran (panneau à droite), une croix ferme aussi.
    const fermer = el('button', 'amgt-fc__retour');
    fermer.type = 'button';
    fermer.title = 'Fermer la fiche';
    fermer.setAttribute('aria-label', 'Fermer la fiche');
    fermer.innerHTML = `<span class="amgt-fc__retour-pc">${ICO('fermer')}</span>`;
    fermer.addEventListener('click', () => this.fermer());
    const fil = this._ctx.fil || { onglet: 'carto', racine: { nom: 'Carte', aller: () => this.fermer() } };
    const tete = window.AMGT4CEM_Bandeau
      ? AMGT4CEM_Bandeau.creer({ onglet: fil.onglet, racine: fil.racine, chemin: fil.chemin || [], actuel: this._ctx.reference, droite: fermer })
      : el('header');
    tete.classList.add('amgt-fc__bandeau');
    this._corps = el('div', 'amgt-fc__corps');
    this._pied = el('footer', 'amgt-fc__actions');
    racine.append(tete, this._corps, this._pied);
    racine.addEventListener('pointerdown', (ev) => {
      const menu = this._pied.querySelector('.amgt-sig-menu');
      if (menu && !this._pied.contains(ev.target)) menu.hidden = true;
    });
    racine.addEventListener('keydown', (ev) => { if (ev.key === 'Escape') { ev.stopPropagation(); this.fermer(); } });
    document.body.append(racine);
    document.documentElement.classList.add('amgt-fc-ouverte');
    this._el = racine;
    racine.tabIndex = -1; // reçoit le focus (clavier, lecteur d'écran) sans cadre visible
    racine.focus({ preventScroll: true });
  },

  /** Affiche le résumé tout de suite, puis la fiche complète du serveur ; sans réseau, l'entrée de cet appareil. */
  async _charger() {
    const ctx = this._ctx;
    const jeton = ++this._jeton;
    const vocab = await AMGT4CEM_BarreActions.vocabulaire().catch(() => ({}));
    if (jeton !== this._jeton) return;
    this._vocab = vocab;
    const resume = ctx.resume ? this._depuisResume(ctx.resume) : { reference: ctx.reference };
    this._afficher(resume, { chargement: true });
    const connecte = typeof AMGT4CEM_Auth !== 'undefined' && AMGT4CEM_Auth.session();
    if (connecte && !ctx.supprimee) {
      try {
        const appel = (suite, blob) => AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(ctx.reference)}/${suite}`, blob ? { blob: true } : undefined);
        const [f, journal] = await Promise.all([
          appel('fiche'),
          appel('journal').then((r) => r.evenements || []).catch(() => null),
        ]);
        if (jeton !== this._jeton) return;
        this._afficher(this._depuisServeur(f, journal, resume, appel), {});
        return;
      } catch (err) {
        console.warn('[AMGT4CEM] Fiche non lue sur le serveur :', err);
        if (jeton !== this._jeton) return;
      }
    }
    let local = null;
    if (ctx.local) { try { local = await ctx.local(); } catch (err) { console.warn('[AMGT4CEM] Entrée locale illisible :', err); } }
    if (jeton !== this._jeton) return;
    const d = local ? { ...resume, ...this._depuisResume(local), statut: resume.statut, photos: this._photosLocales(local), complet: true } : resume;
    // Entrée supprimée du serveur (corbeille de « Mes dernières entrées ») : seule la copie de l'appareil reste.
    const avis = ctx.supprimee ? 'Entrée supprimée du serveur : contenu gardé sur cet appareil.'
      : (local ? 'Sans connexion : contenu enregistré sur cet appareil.' : 'Fiche complète indisponible : connexion requise.');
    this._afficher(d, { avis });
  },

  // ------------------------------------------------------------------ données (une seule forme pour l'affichage)

  _depuisResume(s) {
    const tr = s.traitement || {};
    return {
      reference: s.reference || this._ctx.reference,
      titre: s.titre || '',
      type: s.type, nature: s.nature, domaine: s.domaine,
      statut: tr.statut || s._statutTraitement || null,
      dateObservation: s.dateObservation || '',
      description: s.description || '',
      lieu: s.lieu || '',
      x: s.x != null ? s.x : (s.localisation && s.localisation.x),
      y: s.y != null ? s.y : (s.localisation && s.localisation.y),
      demandeur: s.demandeur || (s.provenance && s.provenance.demandeur) || '',
      referenceDemandeur: s.referenceDemandeur || (s.provenance && s.provenance.referenceDemandeur) || '',
      redacteur: s.redacteurNom || '',
      redacteurTri: s.redacteurTri || '',
      creeLe: s.creeLe || '',
      version: s.version || 1,
      modifieLe: s.modifieLe || s.recuLe || s.envoyeLe || '',
      recuLe: s.recuLe || '',
      contributeurs: s.contributeursNoms || [],
      nbPhotos: s.nbPieces != null ? s.nbPieces : (Array.isArray(s.pieces) ? s.pieces.length : null),
      photos: null,
      journal: null,
    };
  },

  _depuisServeur(f, journal, resume, appel) {
    const p = f.provenance || {};
    const pieces = Array.isArray(f.pieces) ? f.pieces : [];
    const dernier = journal && journal.length ? journal[journal.length - 1] : null;
    const charger = (nom) => () => appel(`photo?nom=${encodeURIComponent(nom)}`, true).then((b) => this._url(b));
    // Photo du serveur = l'originale : on lui applique sa mise en page (rotation, cadre), comme dans le formulaire et le PDF.
    const chargerVue = (nom, mep) => () => appel(`photo?nom=${encodeURIComponent(nom)}`, true)
      .then(async (b) => this._url(mep && window.AMGT4CEM_PhotosVue ? await AMGT4CEM_PhotosVue.vue(b, mep, 1200) : b));
    return {
      ...resume,
      titre: f.titre || resume.titre,
      type: f.type || resume.type, nature: f.nature || resume.nature, domaine: f.domaine || resume.domaine,
      statut: dernier ? dernier.vers : (resume.statut || 'NOUVEAU'),
      motif: dernier && dernier.vers === 'CLOTURE' ? dernier.motif : null,
      dateObservation: f.dateObservation || resume.dateObservation,
      description: f.description || '',
      lieu: f.lieu || '',
      x: f.localisation ? f.localisation.x : null,
      y: f.localisation ? f.localisation.y : null,
      demandeur: p.demandeur || '',
      referenceDemandeur: p.referenceDemandeur || '',
      redacteur: f.redacteurNom || f.redacteur || '',
      redacteurTri: f.redacteurTri || resume.redacteurTri,
      creeLe: f.creeLe || '',
      version: f.version || resume.version,
      modifieLe: f.modifieLe || resume.modifieLe,
      contributeurs: f.contributeursNoms || [],
      nbPhotos: pieces.length,
      photos: pieces.map((piece) => ({
        commentaire: piece.commentaire || '',
        photo: piece.nom ? chargerVue(piece.nom, piece.mep || null) : null,
        calque: piece.annotations && piece.annotations.nom ? charger(piece.annotations.nom) : null,
      })),
      journal: journal || null,
      complet: true,
    };
  },

  /** Photos d'une entrée de cet appareil (magasin des photos de la saisie) ; null si ce magasin n'est pas chargé. */
  _photosLocales(entree) {
    const A = window.AMGT4CEM_Annotate;
    if (!A || !A.Store || !Array.isArray(entree.pieces)) return null;
    return entree.pieces.map((meta) => {
      const rec = () => A.Store.get(meta.id);
      return {
        commentaire: meta.commentaire || '',
        photo: () => rec().then(async (r) => (r ? this._url(r.mep && A.vue ? await A.vue(r.blob, r.mep, 1200) : r.blob) : null)),
        calque: () => rec().then((r) => (r && r.annot ? this._url(r.annot) : null)),
      };
    });
  },

  _libelle(liste, code) {
    return ((this._vocab && this._vocab[liste]) || []).find((x) => x.code === code) || {};
  },

  // ------------------------------------------------------------------ affichage

  _afficher(d, opt) {
    this._d = d;
    const corps = this._corps;
    const defile = corps.scrollTop;
    corps.textContent = '';
    corps.append(this._entete(d));
    if (opt.avis) corps.append(el('p', 'amgt-fc__avis', opt.avis));
    if (opt.chargement) corps.append(el('p', 'amgt-fc__avis amgt-fc__avis--doux', 'Chargement de la fiche…'));
    for (const r of this.RUBRIQUES) {
      const bloc = r.call(this, d, opt);
      if (bloc) corps.append(bloc);
    }
    corps.append(el('p', 'amgt-fc__pied-ref', `${d.reference} · ${versionTexte(d.version)}`));
    corps.scrollTop = defile;
    this._barre(d);
  },

  /** Ordre des rubriques sous l'en-tête. « Documents associés » viendra s'insérer ici (plans patrimoine, documents d'exécution…). */
  get RUBRIQUES() {
    return [this._photos, this._description, this._localisation, this._origine, this._historique, this._tracabilite];
  },

  _rubrique(icone, titre, cls) {
    const s = el('section', `amgt-fc__rubrique${cls ? ` ${cls}` : ''}`);
    const t = el('h3', 'amgt-fc__titre');
    t.innerHTML = `<span class="amgt-fc__ic">${ICO(icone)}</span>`;
    t.append(el('span', '', titre));
    s.append(t);
    return s;
  },

  /** Rubrique dépliable, repliée par défaut ; une ligne de résumé reste visible repliée. */
  _depliable(icone, titre, resume, contenu) {
    const d = el('details', 'amgt-fc__rubrique amgt-fc__depliable');
    const s = el('summary', 'amgt-fc__sommaire');
    const t = el('span', 'amgt-fc__titre');
    t.innerHTML = `<span class="amgt-fc__ic">${ICO(icone)}</span>`;
    t.append(el('span', '', titre));
    const fleche = el('span', 'amgt-fc__fleche');
    fleche.innerHTML = ICO('replier', 20);
    t.append(fleche);
    s.append(t);
    if (resume) s.append(el('span', 'amgt-fc__resume', resume));
    d.append(s, contenu);
    return d;
  },

  _entete(d) {
    const typeDef = this._libelle('types', d.type);
    const natureFr = typeDef.fr || this._libelle('natures', d.nature || typeDef.nature).fr || '';
    const domaineFr = d.domaine ? (this._libelle('domaines', d.domaine).fr || d.domaine) : '';
    const s = el('section', 'amgt-fc__entete');
    s.append(el('p', 'amgt-fc__ref', `Signalement / demande · ${d.reference}`)); // la catégorie quitte le bandeau (chaîne des menus)
    s.append(el('h1', 'amgt-fc__nom', d.titre || natureFr || 'Entrée'));
    const nd = [natureFr, domaineFr].filter(Boolean).join(' – ');
    if (nd) s.append(el('p', 'amgt-fc__type', nd));
    const ligne = el('div', 'amgt-fc__etat');
    if (d.statut) {
      const st = this._libelle('statuts', d.statut);
      const motif = d.motif ? this._libelle('motifsCloture', d.motif).fr || d.motif : '';
      const pastille = el('span', `amgt-fc__statut amgt-fc__statut--${TEINTES[d.statut] || 'gris'}`, (st.fr || d.statut) + (motif ? ` (${motif})` : ''));
      ligne.append(pastille);
    }
    const obs = el('span', 'amgt-fc__obs');
    obs.innerHTML = ICO('calendrier', 18);
    obs.append(el('span', '', d.dateObservation ? `Observé le ${jour(d.dateObservation)}` : "Date d'observation non renseignée"));
    ligne.append(obs);
    s.append(ligne);
    return s;
  },

  _photos(d) {
    const n = d.photos ? d.photos.length : d.nbPhotos;
    if (n === 0) {
      const s = this._rubrique('photo', 'Photos (0)', 'amgt-fc__rubrique--vide');
      s.querySelector('.amgt-fc__titre').append(el('span', 'amgt-fc__absent', 'aucune'));
      return s;
    }
    const s = this._rubrique('photo', n == null ? 'Photos' : `Photos (${n})`);
    if (!d.photos) {
      if (!n) return null;
      s.append(el('p', 'amgt-fc__absent', 'Visibles avec une connexion.'));
      return s;
    }
    const grille = el('div', 'amgt-fc__galerie');
    d.photos.forEach((p, i) => grille.append(this._photo(p, i)));
    s.append(grille);
    return s;
  },

  /** Une photo, présentée comme dans le formulaire de modification (décision du 01.12.2026) : photo ENTIÈRE de 110 px de large
   *  à gauche (calque d'annotations par-dessus), « Photo 01 » et commentaire à droite ; un toucher l'élargit ou la réduit. */
  _photo(p, i) {
    const carte = el('figure', 'amgt-fc__photo');
    const cadre = el('button', 'amgt-fc__photo-cadre');
    cadre.type = 'button';
    cadre.setAttribute('aria-label', `Photo ${i + 1} : agrandir ou réduire`);
    cadre.setAttribute('aria-pressed', 'false');
    const img = el('img');
    img.alt = `Photo ${i + 1}`;
    img.decoding = 'async';
    cadre.append(img);
    carte.append(cadre);
    const texte = el('figcaption', 'amgt-fc__photo-texte');
    texte.append(el('strong', 'amgt-fc__photo-num', `Photo ${String(i + 1).padStart(2, '0')}`));
    if (p.commentaire) texte.append(el('span', 'amgt-fc__photo-comm', p.commentaire));
    carte.append(texte);
    if (p.photo) p.photo().then((u) => { if (u) img.src = u; else carte.classList.add('amgt-fc__photo--perdue'); }).catch(() => carte.classList.add('amgt-fc__photo--perdue'));
    if (p.calque) {
      const calque = el('img', 'amgt-fc__calque');
      calque.alt = '';
      cadre.append(calque);
      p.calque().then((u) => { if (u) calque.src = u; }).catch(() => calque.remove());
    }
    cadre.addEventListener('click', () => {
      const grand = carte.classList.toggle('amgt-fc__photo--grande');
      cadre.setAttribute('aria-pressed', String(grand));
      if (grand) carte.scrollIntoView({ block: 'nearest', behavior: 'smooth' });
    });
    return carte;
  },

  _description(d) {
    if (!d.description && !d.complet) return null; // inconnue (fiche non lue) : ne pas la dire « non renseignée »
    const s = this._rubrique('texte', 'Description');
    s.append(d.description ? el('p', 'amgt-fc__texte', d.description) : el('p', 'amgt-fc__absent', 'Non renseignée'));
    return s;
  },

  _localisation(d) {
    const s = this._rubrique('repere', 'Localisation');
    if (d.lieu) s.append(el('p', 'amgt-fc__lieu', d.lieu));
    else if (d.complet) s.append(el('p', 'amgt-fc__absent', 'Lieu non renseigné'));
    if (d.x == null || d.y == null) {
      s.append(el('p', 'amgt-fc__absent', 'Pas de position sur la carte'));
      return s;
    }
    const ligne = el('div', 'amgt-fc__loc');
    const vue = el('button', 'amgt-fc__minicarte');
    vue.type = 'button';
    vue.setAttribute('aria-label', 'Voir sur la carte');
    vue.insertAdjacentHTML('beforeend', `<svg class="amgt-fc__punaise" viewBox="0 0 16 22" width="24" height="33" aria-hidden="true"><path d="${AMGT4CEM_CarteSignalement.EPINGLE}" fill="#fff" fill-rule="evenodd" stroke="${AMGT4CEM_CarteSignalement.PETROLE}" stroke-width="1.4" stroke-linejoin="round"/></svg>`);
    const echelle = el('span', 'amgt-fc__echelle');
    echelle.append(el('span', 'amgt-fc__echelle-trait'), el('span', '', '50 m'));
    vue.append(echelle);
    // Sous l'image : légende des genres tracés et ligne de source (mêmes mentions que le rapport PDF).
    const meta = el('div', 'amgt-fc__meta');
    meta.append(el('p', 'amgt-fc__legende'), el('p', 'amgt-fc__source', AMGT4CEM_CarteSignalement.SOURCE));
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => this._cadrer(vue)).observe(vue);
    vue.addEventListener('click', () => this._voir());
    ligne.append(vue, meta);
    this._miniCarte(vue, d.x, d.y).catch((err) => { console.warn('[AMGT4CEM] Mini-carte non affichée :', err); vue.remove(); meta.remove(); });
    this._tracesDitpDiov(vue, meta, d.x, d.y).catch((err) => console.warn('[AMGT4CEM] Tracés DITP-DIOV non affichés :', err));
    const lien = el('button', 'amgt-fc__lien');
    lien.type = 'button';
    lien.append(el('span', '', 'Voir sur la carte'));
    lien.insertAdjacentHTML('beforeend', ICO('chevronDroite', 18));
    lien.addEventListener('click', () => this._voir());
    ligne.append(lien);
    s.append(ligne);
    return s;
  },

  /**
   * Mini-carte : extrait du fond UrbIS gris centré sur le point, fait des MÊMES tuiles que la grande carte (WMTS, grille
   * Lambert 72, niveau 13 ≈ 0,136 m par pixel, comme le rapport PDF), lues d'abord sur l'appareil si elles y sont
   * gardées (carte hors ligne). Si les tuiles ne répondent pas, ou en mode « WMS seul », une image WMS unique les remplace.
   * Rien ne s'affiche si aucune image ne charge (l'élément est retiré, « Voir sur la carte » reste).
   */
  async _miniCarte(vue, x, y) {
    // AMGT4CEM_CONFIG, AMGT4CEM_Services et AMGT4CEM_LambertGrid sont des « const » globales (config.js…) : elles ne sont
    // PAS des propriétés de window, d'où typeof plutôt que window.X.
    const C = typeof AMGT4CEM_CONFIG !== 'undefined' ? AMGT4CEM_CONFIG : null;
    if (!C) throw new Error('configuration absente');
    if (!(C.basemaps && C.basemaps.urbis) && typeof AMGT4CEM_Services !== 'undefined') {
      await AMGT4CEM_Services.load(); // page Saisie : les services ne sont chargés qu'à l'ouverture de la carte de choix
    }
    const u = C.basemaps && C.basemaps.urbis;
    const G = typeof AMGT4CEM_LambertGrid !== 'undefined' ? AMGT4CEM_LambertGrid : null;
    if (!u || !G) throw new Error('fond UrbIS non configuré');
    // Même cadre que le rapport PDF (src/carteSignalement.js) : 1800 × 700 px, niveau 13, ramené à la largeur du cadre par --k.
    const L_ = AMGT4CEM_CarteSignalement.L, H_ = AMGT4CEM_CarteSignalement.H;
    const z = AMGT4CEM_CarteSignalement.Z;
    const res = G.resolution(z);
    const t = u.tuiles;
    const toile = el('div', 'amgt-fc__minicarte-toile');
    vue.prepend(toile);
    const wms = () => {
      if (!u.url || !u.layers) return Promise.reject(new Error('WMS UrbIS non configuré'));
      const dx = (L_ / 2) * res, dy = (H_ / 2) * res;
      const q = new URLSearchParams({
        SERVICE: 'WMS', VERSION: '1.3.0', REQUEST: 'GetMap', LAYERS: u.layers, STYLES: '',
        CRS: 'EPSG:31370', BBOX: [x - dx, y - dy, x + dx, y + dy].map((v) => Math.round(v)).join(','),
        WIDTH: String(L_), HEIGHT: String(H_), FORMAT: u.format || 'image/png',
      });
      return this._image(toile, `${u.url}${u.url.includes('?') ? '&' : '?'}${q}`, 0, 0, L_, H_);
    };
    if (!t || t.type !== 'wmts-kvp' || !t.url) return wms();
    // Position du point dans la grille des tuiles (origine en haut à gauche, lignes vers le bas).
    const px = (x - G.GRILLE.origine[0]) / res;
    const py = (G.GRILLE.origine[1] - y) / res;
    const T = G.GRILLE.taille;
    const x0 = px - L_ / 2, y0 = py - H_ / 2;
    const sep = t.url.includes('?') ? '&' : '?';
    const urlTuile = (col, row) => `${t.url}${sep}service=WMTS&request=GetTile&version=1.0.0&layer=${encodeURIComponent(t.layer)}&style=`
      + `&tilematrixset=${encodeURIComponent(t.tileMatrixSet)}&tilematrix=${encodeURIComponent(t.tileMatrixSet)}:${z}`
      + `&tilerow=${row}&tilecol=${col}&format=${encodeURIComponent(t.format || 'image/png')}`;
    const HL = typeof AMGT4CEM_HorsLigne !== 'undefined' ? AMGT4CEM_HorsLigne : null;
    const taches = [];
    for (let row = Math.floor(y0 / T); row <= Math.floor((y0 + H_) / T); row++) {
      for (let col = Math.floor(x0 / T); col <= Math.floor((x0 + L_) / T); col++) {
        const gauche = col * T - x0, haut = row * T - y0;
        taches.push((async () => {
          const blob = HL && HL.possede(z, col, row) ? await HL.lire(z, col, row) : null;
          if (blob) return this._image(toile, this._url(blob), gauche, haut, T, T).catch(() => this._image(toile, urlTuile(col, row), gauche, haut, T, T));
          return this._image(toile, urlTuile(col, row), gauche, haut, T, T);
        })());
      }
    }
    try {
      await Promise.all(taches);
    } catch (err) {
      toile.textContent = '';
      return wms();
    }
  },

  /**
   * Tracés DITP-DIOV, échelle, légende et source de la mini-carte : mêmes éléments et mêmes données que le rapport PDF
   * (src/carteSignalement.js). Les quatre genres sont toujours tracés. Si les données du réseau ne se lisent pas, la source le dit.
   */
  async _tracesDitpDiov(vue, meta, x, y) {
    const C = AMGT4CEM_CarteSignalement;
    let t = null;
    try { t = await C.traces(x, y); } catch (err) { console.warn('[AMGT4CEM] Tracés DITP-DIOV non lus :', err); }
    if (!vue.isConnected) return;
    meta.querySelector('.amgt-fc__source').textContent = t ? C.SOURCE : C.SOURCE_SANS_TRACES;
    if (!t) return;
    const NS = 'http://www.w3.org/2000/svg';
    const svg = document.createElementNS(NS, 'svg');
    svg.setAttribute('width', C.L); svg.setAttribute('height', C.H);
    for (const f of t.formes) {
      const path = document.createElementNS(NS, 'path');
      path.setAttribute('d', f.d);
      path.setAttribute('fill', f.surface ? f.couleur : 'none');
      path.setAttribute('fill-opacity', String(f.opacite));
      path.setAttribute('fill-rule', 'evenodd');
      path.setAttribute('stroke', f.couleur);
      path.setAttribute('stroke-width', String(f.trait));
      path.setAttribute('stroke-linejoin', 'round');
      svg.append(path);
    }
    const traces = el('div', 'amgt-fc__minicarte-toile amgt-fc__traces');
    traces.append(svg);
    vue.append(traces);
    this._cadrer(vue);
    const legende = meta.querySelector('.amgt-fc__legende');
    for (const genre of t.genres) {
      const item = el('span', 'amgt-fc__legende-item');
      const pastille = el('span', 'amgt-fc__legende-pastille');
      pastille.style.background = C.couleur(genre);
      item.append(pastille, document.createTextNode(C.libelle(genre)));
      legende.append(item);
    }
  },

  /** Ajuste la toile (1800 px de large) à la largeur du cadre, et l'échelle graphique « 50 m » à la même échelle. */
  _cadrer(vue) {
    const C = AMGT4CEM_CarteSignalement;
    const k = (vue.clientWidth || 1) / C.L;
    vue.style.setProperty('--k', String(k));
    const barre = vue.querySelector('.amgt-fc__echelle-trait');
    if (barre) barre.style.width = `${Math.round((50 / C.res()) * k)}px`;
  },

  /** Place une image dans la mini-carte ; la promesse est tenue au chargement, rejetée en cas d'erreur. */
  _image(toile, src, gauche, haut, l, h) {
    return new Promise((ok, ko) => {
      const img = el('img');
      img.alt = '';
      img.style.cssText = `left:${gauche}px;top:${haut}px;width:${l}px;height:${h}px`;
      img.onload = () => ok();
      img.onerror = () => { img.remove(); ko(new Error(`image non chargée : ${src.slice(0, 120)}`)); };
      img.src = src;
      toile.append(img);
    });
  },

  _voir() {
    const ctx = this._ctx;
    if (ctx.voirSurCarte) {
      // Téléphone : la carte est sous la fiche, on la referme. Grand écran : la carte est déjà visible à gauche.
      if (window.matchMedia(GRAND_ECRAN).matches) ctx.voirSurCarte();
      else this.fermer(ctx.voirSurCarte);
    } else {
      location.href = AMGT4CEM_Router.url('carto', { voir: ctx.reference });
    }
  },

  _origine(d) {
    if (!d.complet && !d.demandeur && !d.referenceDemandeur) return null;
    const dl = el('dl', 'amgt-fc__dl');
    const ajout = (k, v) => dl.append(el('dt', '', k), v ? el('dd', '', v) : el('dd', 'amgt-fc__absent', 'Non renseigné'));
    ajout('Demandeur', d.demandeur);
    ajout('Référence chez le demandeur', d.referenceDemandeur);
    const resume = [d.demandeur, d.referenceDemandeur].filter(Boolean).join(' · ') || 'Non renseignée';
    return this._depliable('personnes', 'Origine de la demande', resume, dl);
  },

  _historique(d) {
    if (!d.journal) {
      if (!d.complet) return null; // résumé seul : l'historique n'est pas connu
      return this._depliable('horloge', 'Historique', 'Historique indisponible', el('p', 'amgt-fc__absent', 'Historique non lu sur le serveur.'));
    }
    const evs = d.journal;
    const statutFr = (c) => this._libelle('statuts', c).fr || c || '';
    const nature = (ev) => (ev.type === 'STATUT' || ev.vers ? 'Changement de statut' : (ev.type || 'Événement'));
    const qui = (ev) => [ev.auteurNom || ev.auteur, ev.auteurTri ? `[${ev.auteurTri}]` : ''].filter(Boolean).join(' ');
    const liste = el('ol', 'amgt-fc__chrono');
    for (const ev of [...evs].reverse()) { // le plus récent en haut
      const li = el('li', 'amgt-fc__evt');
      li.append(el('p', 'amgt-fc__evt-quand', [jourHeure(ev.date), qui(ev)].filter(Boolean).join(' · ')));
      li.append(el('p', 'amgt-fc__evt-quoi', nature(ev)));
      if (ev.de || ev.vers) {
        const motif = ev.motif ? ` (${this._libelle('motifsCloture', ev.motif).fr || ev.motif})` : '';
        li.append(el('p', 'amgt-fc__evt-statut', `${statutFr(ev.de)} → ${statutFr(ev.vers)}${motif}`));
      }
      if (ev.commentaire) li.append(el('p', 'amgt-fc__evt-com', `« ${ev.commentaire} »`));
      liste.append(li);
    }
    if (!evs.length) liste.append(el('li', 'amgt-fc__absent', 'Aucun événement enregistré.'));
    const dernier = evs[evs.length - 1];
    const resume = dernier ? `Dernier : ${jour(dernier.date)} · ${statutFr(dernier.de)} → ${statutFr(dernier.vers)}` : 'Aucun événement';
    return this._depliable('horloge', `Historique (${evs.length})`, resume, liste);
  },

  _tracabilite(d) {
    const dl = el('dl', 'amgt-fc__dl');
    const ajout = (k, v) => { if (v) dl.append(el('dt', '', k), el('dd', '', v)); };
    const redac = [d.redacteur, d.redacteurTri ? `[${d.redacteurTri}]` : ''].filter(Boolean).join(' ');
    ajout('Rédacteur', redac);
    ajout('Créée le', jour(d.creeLe));
    ajout('Version', versionTexte(d.version));
    ajout('Date de version', jour(d.modifieLe));
    ajout('Reçue par le serveur le', jour(d.recuLe));
    ajout('Contributeurs', (d.contributeurs || []).join(', '));
    const resume = [versionTexte(d.version), d.modifieLe ? `du ${jour(d.modifieLe)}` : '', d.redacteurTri ? `[${d.redacteurTri}]` : ''].filter(Boolean).join(' ');
    return this._depliable('tracabilite', 'Traçabilité', resume, dl);
  },

  /** Barre du bas : Modifier · PDF · ⋮, la barre d'actions des listes et de la carte (src/barreActions.js). */
  _barre(d) {
    if (this._ctx && this._ctx.supprimee) return; // entrée supprimée du serveur : ni Modifier, ni PDF, ni ⋮
    const ctx = this._ctx;
    this._pied.textContent = '';
    const barre = AMGT4CEM_BarreActions.creer({
      reference: d.reference,
      version: d.version,
      titre: d.titre,
      redacteur: ctx.resume && ctx.resume.redacteur,
      statut: () => (this._d && this._d.statut) || 'NOUVEAU',
      modifier: ctx.modifier || null,
      onStatut: async () => { if (ctx.onStatut) await ctx.onStatut(); if (this._el && this._ctx === ctx) this._charger(); },
      onSupprime: async () => { this.fermer(ctx.onSupprime || null); },
    });
    if (ctx.modifier) { const m = barre.querySelector('.amgt-sig-barre__cell'); if (m) m.classList.add('amgt-fc__principal'); } // Modifier = action principale
    const menu = barre.querySelector('.amgt-sig-menu');
    if (menu) {
      // Le menu ⋮ se ferme dès qu'on touche ailleurs ou qu'on choisit une action.
      menu.addEventListener('click', () => { menu.hidden = true; });
    }
    this._pied.append(barre);
  },
};

window.addEventListener('popstate', () => {
  if (Fiche._el && !(history.state && history.state.amgtFiche)) Fiche._retirer();
});

window.AMGT4CEM_FicheConsultation = Fiche;
})();
