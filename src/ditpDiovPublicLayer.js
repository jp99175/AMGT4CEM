/**
 * Couche « DITP-DIOV » PUBLIQUE : stations et tunnels affichés à une personne NON connectée.
 *
 * Source : service WFS de la Région (Bruxelles Mobilité, MobiGIS), couche `bm_public_transport:Metro`, en Lambert 72.
 * L'adresse et le nom de la couche sont dans config/fonds-de-plan/services.json (clé `metro`), lus par
 * src/services.js dans AMGT4CEM_CONFIG.ditpDiovPublic.
 *
 * Deux sources au choix, par appareil (essai du 09/12/2026, réglage dans Réglages > Services et relais) :
 *  - « mobigis » (défaut) : couche Metro de MobiGIS, extrait des types MS et MT d'UrbIS ;
 *  - « urbis » : les mêmes types lus directement dans UrbIS Vector (couche StreetSurfaces, TYPE MS ou MT), puis MobiGIS, puis la copie.
 *
 * « Région d'abord, copie de secours ensuite » : le navigateur interroge d'abord la Région ; si elle refuse (CORS),
 * ne répond pas dans le délai ou renvoie un contenu inutilisable, la copie de secours du dépôt
 * (config/secours/region-metro.json, export d'origine de la même couche) est lue à la place. La carte s'affiche dans les
 * deux cas ; la source utilisée est écrite dans la console (« [AMGT4CEM] Couche DITP-DIOV publique : ... »).
 *
 * Seuls les attributs de la Région sont disponibles (name_fr, name_nl, type MS station / MT tunnel). Les contours
 * sont ceux de la Région (géoréférencement imparfait connu) : la couche corrigée (shapefile + référentiel) reste
 * réservée aux comptes connectés (src/network.js). Ni planches ni repères ici.
 *
 * Même forme de résultat que AMGT4CEM_Network.load() : { layersByType, bounds, searchIndex }.
 */
const AMGT4CEM_DitpDiovPublicLayer = {
  /** Types de la Région -> genre (clé de recherche et de style, comme ditpDiovLayer.js). */
  _GENRE_BY_TYPE: { MS: 'station', MT: 'tunnel' },

  SOURCE_KEY: 'amgt4cem.metroPublic.source.v1',
  /** Clé de session (l'onglet) de la dernière lecture : Réglages est une autre page, il la relit de là. */
  LECTURE_KEY: 'amgt4cem.metroPublic.lecture.v1',
  /** Dernière lecture de cette session : { source: 'urbis' | 'region' | 'secours', nombre, raisons: [...] } ; null si aucune. */
  derniereLecture() {
    try { return JSON.parse(sessionStorage.getItem(this.LECTURE_KEY) || 'null'); } catch (e) { return null; }
  },
  _noterLecture(lecture) {
    try { sessionStorage.setItem(this.LECTURE_KEY, JSON.stringify(lecture)); } catch (e) { /* stockage indisponible */ }
  },

  /** Source choisie sur cet appareil : 'urbis' (UrbIS direct, essai) ou 'mobigis' (défaut). */
  source() {
    try { return localStorage.getItem(this.SOURCE_KEY) === 'urbis' ? 'urbis' : 'mobigis'; } catch (e) { return 'mobigis'; }
  },
  definirSource(valeur) {
    try {
      if (valeur === 'urbis') localStorage.setItem(this.SOURCE_KEY, 'urbis'); else localStorage.removeItem(this.SOURCE_KEY);
    } catch (e) { /* stockage indisponible : le défaut reste */ }
  },

  /**
   * Lit les polygones (Région, sinon copie de secours) et construit les couches Stations et Tunnels, ajoutées à la carte.
   * Rejette seulement si la Région ET la copie de secours sont inutilisables.
   * @param {L.Map} map
   * @returns {Promise<{layersByType: Object.<string, L.LayerGroup>, bounds: L.LatLngBounds, searchIndex: object[], source: string}>}
   */
  async load(map) {
    const { features, source } = await this._readFeatures();
    const { layersByType, bounds, searchIndex } = this._build(features);
    AMGT4CEM_DitpDiovGenres.appliquer(map, layersByType); // Stations et Tunnels selon la sélection des genres (src/ditpDiovGenres.js)
    return { layersByType, bounds, searchIndex, source };
  },

  async _readFeatures() {
    const cfg = AMGT4CEM_CONFIG.ditpDiovPublic || {};
    const raisons = [];
    // Ordre des essais : UrbIS direct d'abord si l'appareil l'a choisi, puis MobiGIS, puis la copie du dépôt.
    if (this.source() === 'urbis') {
      try {
        const features = await this.lireUrbis(cfg);
        console.info(`[AMGT4CEM] Couche Transport public - Métro : source UrbIS direct, ${features.length} objets.`);
        this._noterLecture({ source: 'urbis', nombre: features.length, raisons });
        return { features, source: 'urbis' };
      } catch (err) {
        raisons.push(`UrbIS direct : ${this._raison(err)}`);
      }
    }
    if (cfg.wfsUrl && cfg.couche) {
      try {
        const features = await this._fetchFeatures(this._regionUrl(cfg), cfg.delaiMs);
        console.info(`[AMGT4CEM] Couche DITP-DIOV publique : source Région (WFS), ${features.length} objets.`);
        this._noterLecture({ source: 'region', nombre: features.length, raisons });
        return { features, source: 'region' };
      } catch (err) {
        raisons.push(`MobiGIS : ${this._raison(err)}`);
      }
    } else {
      raisons.push('MobiGIS : adresse non configurée (config/fonds-de-plan/services.json, clé « metro »)');
    }
    const features = await this._fetchFeatures(cfg.secoursUrl, cfg.delaiMs);
    console.info(`[AMGT4CEM] Couche DITP-DIOV publique : source copie de secours du dépôt, ${features.length} objets (${raisons.join(' ; ')}).`);
    this._noterLecture({ source: 'secours', nombre: features.length, raisons });
    return { features, source: 'secours' };
  },

  /** TypeError = refus du navigateur (CORS) ou réseau coupé : le navigateur ne distingue pas les deux. */
  _raison(err) {
    return err instanceof TypeError ? 'refusée ou injoignable (CORS ou réseau)' : String(err.message || err);
  },

  /** Lit les stations et tunnels dans UrbIS Vector (surfaces de rue, TYPE MS ou MT), au format de la couche MobiGIS. */
  async lireUrbis(cfg) {
    cfg = cfg || AMGT4CEM_CONFIG.ditpDiovPublic || {};
    if (!cfg.urbisUrl || !cfg.urbisCouche) throw new Error('adresse non configurée (config/fonds-de-plan/services.json, clé « urbis-vector »)');
    const params = new URLSearchParams({
      service: 'WFS',
      version: '2.0.0',
      request: 'GetFeature',
      typeNames: cfg.urbisCouche,
      outputFormat: 'application/json',
      srsName: AMGT4CEM_CONFIG.businessCRS.epsg,
      CQL_FILTER: "TYPE IN ('MS','MT')",
    });
    return this._fetchFeatures(`${cfg.urbisUrl}?${params.toString()}`, cfg.delaiMs, (f) => this._depuisUrbis(f));
  },

  /** Objet UrbIS (TYPE, STRNAMEFRE, STRNAMEDUT) -> objets au format MobiGIS (type, name_fr, name_nl) ; un multipolygone devient plusieurs objets. */
  _depuisUrbis(feature) {
    const p = (feature && feature.properties) || {};
    const g = feature && feature.geometry;
    if (!g) return [];
    const polygones = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
    return polygones.map((coordinates) => ({
      type: 'Feature',
      geometry: { type: 'Polygon', coordinates },
      properties: { type: p.TYPE, name_fr: p.STRNAMEFRE, name_nl: p.STRNAMEDUT },
    }));
  },

  _regionUrl({ wfsUrl, couche }) {
    const params = new URLSearchParams({
      service: 'WFS',
      version: '1.1.0',
      request: 'GetFeature',
      typeName: couche,
      outputFormat: 'json',
      srsName: AMGT4CEM_CONFIG.businessCRS.epsg,
    });
    return `${wfsUrl}?${params.toString()}`;
  },

  /** Lit une FeatureCollection de polygones (stations/tunnels) ; lève une Error si elle est vide ou inutilisable. */
  async _fetchFeatures(url, delaiMs, normaliser) {
    if (!url) throw new Error('adresse manquante');
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), delaiMs || 8000);
    try {
      const response = await fetch(url, { signal: controller.signal });
      if (!response.ok) throw new Error(`HTTP ${response.status}`);
      const geojson = await response.json();
      const brutes = normaliser ? (geojson.features || []).flatMap(normaliser) : (geojson.features || []);
      const features = brutes.filter((f) => this._usable(f));
      if (!features.length) throw new Error('aucun polygone exploitable dans la réponse');
      return features;
    } catch (err) {
      if (err.name === 'AbortError') throw new Error(`pas de réponse en ${(delaiMs || 8000) / 1000} s`);
      throw err;
    } finally {
      clearTimeout(timer);
    }
  },

  _usable(feature) {
    const p = feature && feature.properties;
    const g = feature && feature.geometry;
    return !!(p && this._GENRE_BY_TYPE[p.type] && g && g.type === 'Polygon' && g.coordinates && g.coordinates[0] && g.coordinates[0].length > 2);
  },

  /** Retire le préfixe du nom de la Région (« Station », « Station STIB », « Tunnel STIB », « Tunnel MIVB », « Tunnel STIB/MIVB »). */
  _cleanName(name) {
    return String(name || '').replace(/^\s*(Station|Tunnel)(\s+(STIB|MIVB)(\s*\/\s*(STIB|MIVB))?)?\s+/i, '').trim();
  },

  _build(features) {
    const layersByType = { MS: L.layerGroup(), MT: L.layerGroup() };
    const bounds = L.latLngBounds([]);
    const searchIndex = [];

    for (const feature of features) {
      const props = feature.properties;
      const type = props.type;
      const genre = this._GENRE_BY_TYPE[type];
      const style = AMGT4CEM_DITP_DIOV_TYPES[type];
      const nameFr = this._cleanName(props.name_fr);
      const nameNl = this._cleanName(props.name_nl);

      // Anneau extérieur seul (comme ditpDiovLayer.js) ; coordonnées Lambert 72.
      const latlngs = feature.geometry.coordinates[0].map(AMGT4CEM_CRS.lambertToLatLng);
      const polygon = L.polygon(latlngs, { color: style.color, weight: style.weight, fillOpacity: style.fillOpacity });

      // Même comportement de clic que ditpDiovLayer.js : l'outil « Ajouter un point » et les plugins passent avant la popup.
      polygon.bindPopup(() => this._popupHtml(nameFr, nameNl));
      polygon.off('click');
      polygon.on('click', (e) => {
        if (AMGT4CEM_AddPointTool.isActive()) {
          L.DomEvent.stopPropagation(e);
          AMGT4CEM_AddPointTool.handleMapClick(e);
        } else if (AMGT4CEM_Plugins.dispatchMapClick(e)) {
          L.DomEvent.stopPropagation(e);
        } else {
          polygon.openPopup(e.latlng);
        }
      });
      polygon.addTo(layersByType[type]);
      bounds.extend(polygon.getBounds());

      searchIndex.push({
        kind: genre,
        label: nameFr || nameNl || '(sans nom)',
        searchText: [nameFr, nameNl].filter(Boolean).join(' '),
        bounds: polygon.getBounds(),
      });
    }
    return { layersByType, bounds, searchIndex };
  },

  _popupHtml(nameFr, nameNl) {
    const esc = (v) => String(v).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
    const row = (label, value) => (value ? `<tr><th>${label}</th><td>${esc(value)}</td></tr>` : '');
    return `<div class="amgt-popup"><table>${row('Nom (FR)', nameFr)}${row('Nom (NL)', nameNl)}</table></div>`;
  },
};
