/**
 * Pop-up de la carte : même largeur que la carte des listes sur téléphone (écran moins 2 × 16 px), plafonnée à 360 px sur les
 * grands écrans (voir style.css). Le cadre est centré sur le point, décalé si besoin pour garder 16 px de marge de chaque côté ;
 * la flèche reste sur le point même si elle n'est pas au centre du cadre.
 */
const AMGT4CEM_PopupLarge = L.Popup.extend({
  _updatePosition() {
    L.Popup.prototype._updatePosition.call(this);
    if (!this._map || !this._container) return;
    const marge = 16;
    const ancre = this._getAnchor ? this._getAnchor().x : 0;
    const x = this._map.latLngToContainerPoint(this._latlng).x + ancre; // abscisse du point, écran
    const largeur = this._container.offsetWidth;
    const ecran = this._map.getSize().x;
    let debut = x - largeur / 2; // cadre centré sur le point
    debut = Math.max(marge, Math.min(ecran - marge - largeur, debut));
    if (ecran - 2 * marge < largeur) debut = marge;
    this._containerLeft = debut - x;
    this._container.style.left = `${debut - x}px`;
    const tip = this._container.querySelector('.leaflet-popup-tip-container');
    if (tip) tip.style.left = `${Math.max(20, Math.min(largeur - 20, x - debut))}px`;
  },
});

/**
 * Couche « Signalements et demandes » de la carte : les entrées envoyées au serveur de dépôt, visibles par tous
 * les agents connectés. Elle remplace l'ancienne couche « Points métier » (micro-base locale, abandonnée).
 *
 * Lecture seule : les données viennent de GET /signalements (index tenu par le serveur de dépôt, voir
 * workers/depot/). Il faut une connexion (matricule + mot de passe, module src/auth/) ; sans elle la couche
 * reste vide et le menu propose de se connecter. Les entrées sans position sont comptées, pas dessinées.
 *
 * Les popups sont construites en DOM (textContent) : titre, lieu et description viennent de la saisie des agents.
 */
const AMGT4CEM_SignalementsLayer = {
  _map: null,
  _group: null,
  _opacityFactor: 1,
  _amiante: [],
  _vocab: null,
  _statusEl: null,
  _data: [], // entrées du serveur (toutes), filtrées à l'affichage par type
  _hidden: new Set(), // types masqués sur cet appareil (tout est affiché par défaut)
  _storeKey: 'amgt4cem.signalements-types.v1',

  init(map) {
    this._map = map;
    this._group = L.layerGroup().addTo(map);
    this._statusEl = document.getElementById('amgt-signalements-status');
    try { this._hidden = new Set(JSON.parse(localStorage.getItem(this._storeKey) || '[]')); } catch (err) { this._hidden = new Set(); }
    document.getElementById('amgt-signalements-picker-close').addEventListener('click', () => this.closePicker());
    this._options = AMGT4CEM_CONFIG.depot || {};
    AMGT4CEM_Auth.init(this._options);
    map.on('zoomend', () => this._updateAmianteIcons());
    this.refresh();
    return this._group;
  },

  /**
   * Recherche (src/searchTool.js) : entrées positionnées dont la référence, le titre ou le lieu contient le texte.
   * @param {string} needle texte déjà normalisé ; @param {Function} normalize même normalisation que la recherche
   */
  search(needle, normalize) {
    const results = [];
    for (const s of this._data) {
      if (s.x == null || s.y == null) continue;
      const label = [s.reference, s.titre].filter(Boolean).join(' – ') || 'Entrée';
      if (!normalize([s.reference, s.titre, s.lieu].filter(Boolean).join(' ')).includes(needle)) continue;
      results.push({ kind: 'point', label, latlng: AMGT4CEM_CRS.lambertToLatLng([s.x, s.y]) });
      if (results.length >= 8) break;
    }
    return results;
  },

  setOpacity(factor) {
    this._opacityFactor = factor;
    this._group.eachLayer((m) => m.setOpacity(factor));
  },

  /** Vocabulaire public (libellés des types et domaines), chargé une fois. */
  async _vocabulary() {
    if (this._vocab) return this._vocab;
    try {
      const r = await fetch('./data/signalements/vocabulaire.json', { cache: 'no-cache' });
      this._vocab = await r.json();
    } catch (err) {
      this._vocab = { types: [], natures: [] };
    }
    return this._vocab;
  },

  _status(text, action) {
    const el = this._statusEl;
    if (!el) return;
    el.textContent = text ? `${text} ` : '';
    if (action) {
      const a = document.createElement('a');
      a.href = '#';
      a.textContent = action.label;
      a.addEventListener('click', (e) => { e.preventDefault(); action.run(); });
      el.appendChild(a);
    }
  },

  /** Demande la connexion si besoin, puis recharge. Appelée à l'activation de la case du menu. */
  async connectAndRefresh() {
    if (!AMGT4CEM_Auth.configured()) { this._status('Aucun serveur de dépôt configuré.'); return; }
    if (!AMGT4CEM_Auth.session()) {
      await AMGT4CEM_Auth.ensure({ message: 'Connectez-vous pour voir les signalements et demandes sur la carte.' });
    }
    await this.refresh();
  },

  async refresh() {
    if (!AMGT4CEM_Auth.configured()) { this._data = []; this._draw(); this._status('Aucun serveur de dépôt configuré.'); return; }
    if (!AMGT4CEM_Auth.session()) {
      this._data = [];
      this._draw();
      this._status('Connexion requise.', { label: '(se connecter)', run: () => this.connectAndRefresh() });
      return;
    }
    try {
      this._data = (await AMGT4CEM_Auth.call('/signalements')).signalements || [];
    } catch (err) {
      console.error('[AMGT4CEM] Signalements illisibles :', err);
      this._data = [];
      this._draw();
      if (err.status === 401) this._status('Connexion requise.', { label: '(se connecter)', run: () => this.connectAndRefresh() });
      else this._status(`Lecture impossible : ${err.message}`, { label: '(réessayer)', run: () => this.refresh() });
      return;
    }
    this._status('');
    await this._draw();
  },

  /** Lien « Voir sur la carte » d'une fiche (?page=carto&voir=AAAA-NNNN) : centre la carte sur l'entrée et ouvre son cadre, une seule fois. */
  _montrerDemandee() {
    if (this._voirFait) return;
    const ref = AMGT4CEM_Router.params && AMGT4CEM_Router.params.get('voir');
    const marker = ref && this._markers && this._markers[ref];
    if (!marker) return;
    this._voirFait = true;
    this._map.setView(marker.getLatLng(), 12);
    marker.openPopup();
  },

  /** Dessine les entrées positionnées dont le type n'est pas masqué. */
  async _draw() {
    this._group.clearLayers();
    this._amiante = [];
    this._markers = {};
    const vocab = await this._vocabulary();
    for (const s of this._data) {
      if (s.x == null || s.y == null || this._hidden.has(s.type)) continue;
      this._addMarker(s, vocab);
    }
    this._updateAmianteIcons();
    this._montrerDemandee();
  },

  // ---------------------------------------------------------------- sélection des types affichés

  /** Types proposés : ceux du vocabulaire encore actifs, plus les anciens types dont des entrées existent. */
  async _pickerTypes() {
    const vocab = await this._vocabulary();
    const presents = new Set(this._data.map((s) => s.type));
    return (vocab.types || []).filter((t) => !t.obsolete || presents.has(t.code));
  },

  async openPicker() {
    this._renderPicker();
    document.getElementById('amgt-signalements-picker').classList.remove('amgt-hidden');
  },

  closePicker() {
    document.getElementById('amgt-signalements-picker').classList.add('amgt-hidden');
  },

  _setHidden(codes, hide) {
    for (const c of codes) { if (hide) this._hidden.add(c); else this._hidden.delete(c); }
    try { localStorage.setItem(this._storeKey, JSON.stringify([...this._hidden])); } catch (err) { /* stockage indisponible : choix valable pour la session */ }
    this._draw();
    this._renderPicker();
  },

  async _renderPicker() {
    const content = document.getElementById('amgt-signalements-picker-content');
    const types = await this._pickerTypes();
    const codes = types.map((t) => t.code);
    content.textContent = '';
    const all = document.createElement('label');
    all.className = 'amgt-checkbox-row amgt-topo-global-toggle';
    const cb = document.createElement('input');
    cb.type = 'checkbox';
    const shown = codes.filter((c) => !this._hidden.has(c)).length;
    cb.checked = shown === codes.length;
    cb.indeterminate = shown > 0 && shown < codes.length;
    cb.addEventListener('change', () => this._setHidden(codes, !cb.checked));
    all.append(cb, document.createTextNode(' Tout (dé)sélectionner'));
    content.append(all);
    for (const t of types) {
      const row = document.createElement('label');
      row.className = 'amgt-checkbox-row';
      const c = document.createElement('input');
      c.type = 'checkbox';
      c.checked = !this._hidden.has(t.code);
      c.addEventListener('change', () => this._setHidden([t.code], !c.checked));
      const n = this._data.filter((s) => s.type === t.code).length;
      row.append(c, document.createTextNode(` ${t.fr}${t.obsolete ? ' (ancien type)' : ''}${n ? ` (${n})` : ''}`));
      content.append(row);
    }
  },

  /** Échelle 1:N à partir de laquelle le pictogramme amiante remplace le losange (config.js : depot.amiantePictoEchelleMin). */
  _pictoEchelleMin() {
    const n = Number(this._options.amiantePictoEchelleMin);
    return Number.isFinite(n) && n > 0 ? n : 2500;
  },

  _updateAmianteIcons() {
    if (!this._map) return;
    const picto = AMGT4CEM_LambertGrid.auMoinsDetaillee(this._map, this._pictoEchelleMin());
    for (const a of this._amiante) a.marker.setIcon(picto ? a.picto : a.small);
  },

  _addMarker(s, vocab) {
    const amiante = s.type === 'APPLICATION_AMIANTE';
    const small = L.divIcon({
      className: `amgt-sig-marker${amiante ? ' amgt-sig-marker--amiante' : ''}`,
      html: '<div class="amgt-sig-marker__dot"></div>',
      iconSize: [16, 16],
      iconAnchor: [8, 8],
    });
    const marker = L.marker(AMGT4CEM_CRS.lambertToLatLng([s.x, s.y]), { icon: small, opacity: this._opacityFactor });
    marker.bindPopup(new AMGT4CEM_PopupLarge({ className: 'amgt-sig-popup-wrap' }).setContent(this._popup(s, vocab)));
    if (s.nbPieces) marker.on('popupopen', () => this._chargerVignette(s, marker.getPopup().getElement()));
    marker.addTo(this._group);
    this._markers[s.reference] = marker;
    if (amiante) {
      const picto = L.divIcon({
        className: 'amgt-sig-marker amgt-sig-marker--picto',
        html: '<img src="./src/signal/img/amiante.svg" alt="Amiante" width="17" height="36" draggable="false">',
        iconSize: [17, 36],
        iconAnchor: [8, 18],
      });
      this._amiante.push({ marker, small, picto });
    }
  },

  /** Vignette de couverture : téléchargée à l'ouverture du pop-up seulement ; sans réseau, le pop-up reste sans vignette. */
  async _chargerVignette(s, el) {
    const zone = el && el.querySelector('.amgt-sig-popup__vign');
    if (!zone || zone.firstChild) return;
    this._vignettes = this._vignettes || new Map();
    const cle = `${s.reference}@${s.version || 1}`;
    try {
      if (!this._vignettes.has(cle)) {
        this._vignettes.set(cle, AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(s.reference)}/couverture?v=${s.version || 1}`, { blob: true }).then((b) => URL.createObjectURL(b)));
      }
      const url = await this._vignettes.get(cle);
      const img = document.createElement('img');
      img.alt = 'Photo de couverture';
      img.src = url;
      zone.append(img);
    } catch (err) {
      this._vignettes.delete(cle);
      zone.remove();
    }
  },

  _popup(s, vocab) {
    const p = (text, cls) => { const e = document.createElement('p'); if (cls) e.className = cls; e.textContent = text; return e; };
    const day = (iso) => {
      const d = new Date(iso);
      if (!iso || Number.isNaN(d.getTime())) return '';
      const z = (n) => String(n).padStart(2, '0');
      return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}`;
    };
    const type = (vocab.types || []).find((t) => t.code === s.type);
    const nature = (vocab.natures || []).find((n) => n.code === (s.nature || (type && type.nature)));
    const box = document.createElement('div');
    box.className = 'amgt-popup amgt-sig-popup';
    // Même cadre que dans les listes (sans le triangle) : « référence : titre », « (NATURE – domaine) », « date · n photos »,
    // « version du jour [rédacteur] » ; la photo est à gauche, le texte à droite.
    const cadre = document.createElement('div');
    cadre.className = 'amgt-sig-popup__cadre';
    const titre = document.createElement('strong');
    titre.className = 'amgt-sig-popup__titre';
    titre.setAttribute('role', 'button');
    titre.tabIndex = 0;
    titre.setAttribute('aria-expanded', 'false');
    const fleche = document.createElement('span');
    fleche.className = 'amgt-sig-popup__fleche';
    fleche.textContent = '▶';
    titre.append(fleche, `${s.reference ? `${s.reference} : ` : ''}${s.titre || (type && type.fr) || 'Entrée'}`);
    if (s.nbPieces) {
      const vign = document.createElement('div');
      vign.className = 'amgt-sig-popup__vign';
      cadre.append(vign);
    }
    cadre.append(titre);
    const domaine = s.domaine ? ((vocab.domaines || []).find((d) => d.code === s.domaine) || {}).fr || s.domaine : '';
    const natureTexte = ((type && type.fr) || (nature && nature.fr) || '').toLocaleUpperCase('fr-BE'); // le type (Avarie, Constat…), à défaut la nature
    const nd = natureTexte ? `(${natureTexte}${domaine ? ` – ${domaine}` : ''})` : (domaine ? `(${domaine})` : '');
    if (nd) cadre.append(p(nd, 'amgt-sig-popup__kind'));
    const codeStatut = (s.traitement && s.traitement.statut) || 'NOUVEAU';
    const statutFr = ((vocab.statuts || []).find((x) => x.code === codeStatut) || {}).fr || '';
    const meta = [s.dateObservation, s.lieu, statutFr].filter(Boolean).join(' · ');
    if (meta) cadre.append(p(meta, 'amgt-sig-popup__meta'));
    const quand = day(s.modifieLe || s.recuLe);
    const ident = [`v0.${String(s.version || 1).padStart(2, '0')}`, quand ? `du ${quand}` : '', s.redacteurTri ? `[${s.redacteurTri}]` : ''].filter(Boolean).join(' ');
    cadre.append(p(ident, 'amgt-sig-popup__ref'));
    box.append(cadre);
    // Barre d'actions (module partagé avec les listes) : cachée, elle apparaît quand on déploie le cadre avec la flèche ▶.
    const actions = AMGT4CEM_BarreActions.creer({
      reference: s.reference,
      version: s.version,
      titre: s.titre,
      redacteur: s.redacteur,
      statut: codeStatut,
      onStatut: async () => { this._map.closePopup(); await this.refresh(); const m = this._markers && this._markers[s.reference]; if (m) m.openPopup(); },
      modifier: { href: AMGT4CEM_Router.url('signal', { edit: s.reference }) },
      onMenu: () => { if (this._map && this._map._popup) this._map._popup.update(); },
      onSupprime: async () => { this._map.closePopup(); await this.refresh(); },
    });
    actions.hidden = true;
    box.append(actions);
    const basculer = () => {
      actions.hidden = !actions.hidden;
      fleche.textContent = actions.hidden ? '▶' : '▼';
      titre.setAttribute('aria-expanded', String(!actions.hidden));
      if (this._map && this._map._popup) this._map._popup.update();
    };
    titre.addEventListener('click', basculer);
    titre.addEventListener('keydown', (ev) => { if (ev.key === 'Enter' || ev.key === ' ') { ev.preventDefault(); basculer(); } });
    return box;
  },
};
