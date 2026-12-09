/**
 * Fonds de plan : UrbIS et orthophotos (ligne du temps unique alimentée par
 * deux sources : Bruciel historique 1935-1996 et Bruxelles UrbIS 2004-2024 — et Flandre — Digitaal
 * Vlaanderen, 2000-2025). Un millésime présent dans les deux sources peut
 * être affiché depuis l'une ou l'autre (choix mémorisé par année).
 *
 * Une seule couche de fond est ajoutée à la carte à la fois ; changer de fond
 * ou d'année Bruciel retire l'ancienne couche et ajoute la nouvelle.
 *
 * Chaque année Bruciel est sondée avant d'être proposée à la navigation (voir
 * checkBrucielAccessibility) : aucune tuile cassée ni message d'erreur n'est
 * jamais montré à l'utilisateur, les années inaccessibles sont simplement
 * absentes de la navigation par chevrons (voir mapMenu.js).
 *
 * Techniquement, un L.tileLayer.wms Leaflet charge ses tuiles via des balises
 * <img>, pas via fetch/XHR : les restrictions CORS n'empêchent donc pas
 * l'affichage (elles ne bloqueraient que la lecture des pixels via un canvas,
 * ce qui n'est pas fait ici). Le facteur bloquant réel possible est
 * l'accessibilité réseau du service depuis le poste client, pas le CORS.
 */
const AMGT4CEM_Basemap = {
  _map: null,
  _currentLayer: null,
  _leafletCrsCache: {},
  _layersById: {},
  _entries: [],
  _accessibilityChecks: {},
  _regionRingsPromise: null,
  /** Dernière lecture du contour de la Région, gardée pour l'onglet (Réglages > Services et relais l'affiche, metroPublicEcran.js). */
  _noterContour(etat) {
    try { sessionStorage.setItem('amgt4cem.contourRegion.etat.v1', JSON.stringify(etat)); } catch (e) { /* stockage indisponible */ }
  },

  // Sources d'orthophotos, dans l'ordre d'affichage du bouton de bascule.
  // `defaultOrder` : préférence quand aucun choix n'a été mémorisé pour l'année.
  SOURCES: {
    bruciel: { column: 'bruciel', label: 'Bruciel (historique)', logo: './assets/logo-bruxelles.png', logoAlt: 'Région de Bruxelles-Capitale (Bruciel, orthophotos historiques)' },
    bruxelles: { column: 'bruxelles', variant: 'N-S', label: 'Bruxelles', logo: './assets/logo-bruxelles.png', logoAlt: 'Région de Bruxelles-Capitale' },
    'bruxelles-eo': { column: 'bruxelles', variant: 'E-O', label: 'Bruxelles E-O', logo: './assets/logo-bruxelles.png', logoAlt: 'Région de Bruxelles-Capitale (vol est-ouest)' },
    'bruxelles-nir-ns': { column: 'bruxelles', variant: 'IR N-S', label: 'Bruxelles IR N-S', logo: './assets/logo-bruxelles.png', logoAlt: 'Région de Bruxelles-Capitale (proche infrarouge, vol nord-sud)' },
    'bruxelles-nir-eo': { column: 'bruxelles', variant: 'IR E-O', label: 'Bruxelles IR E-O', logo: './assets/logo-bruxelles.png', logoAlt: 'Région de Bruxelles-Capitale (proche infrarouge, vol est-ouest)' },
    vlaanderen: { column: 'vlaanderen', label: 'Flandre', logo: './assets/logo-vlaanderen.png', logoAlt: 'Vlaanderen' },
  },
  // Colonnes de l'écran ⚙ Orthophotos : une colonne regroupe les variantes d'une même série (plusieurs lignes par case).
  COLUMNS: { bruciel: 'Bruciel (historique)', bruxelles: 'Bruxelles', vlaanderen: 'Flandre' },
  DEFAULT_SOURCE: 'bruxelles',
  _SOURCE_STORAGE_PREFIX: 'amgt-ortho-source-',

  init(map) {
    this._map = map;
    this._layersById = {};
    this._entries = this._buildEntries();
    for (const entry of this._entries) this._layersById[entry.id] = this._buildLayer(entry);
  },

  /**
   * Fusionne les séries bruxelloise (config.basemaps.bruciel) et flamande
   * (config.basemaps.flandre) en une liste d'entrées WMS homogènes. Les
   * entrées flamandes reçoivent les réglages communs du service (URL, emprise
   * de la Région) ; la clé `key` désigne le millésime affiché dans la ligne
   * du temps (l'année, ou la plage pour les compilations multi-années) : deux
   * entrées de sources différentes partageant la même `key` sont des doublons
   * entre lesquels l'utilisateur peut basculer.
   */
  _buildEntries() {
    const cfg = AMGT4CEM_CONFIG.basemaps;
    // Le crédit affiché (bas droit, contrôle d'attribution de Leaflet) suit
    // la couche affichée : organisme + millésime.
    const entries = cfg.bruciel.entries.map((e) => ({
      ...e,
      key: String(e.year),
      sortYear: e.year,
      attribution: `${e.attribution} (${e.year})`,
    }));

    const fl = cfg.flandre;
    const flBounds = fl.regionBboxLambert
      ? L.latLngBounds(
          AMGT4CEM_CRS.lambertToLatLng([fl.regionBboxLambert[0], fl.regionBboxLambert[1]]),
          AMGT4CEM_CRS.lambertToLatLng([fl.regionBboxLambert[2], fl.regionBboxLambert[3]]),
        )
      : null;
    for (const e of fl.entries) {
      const key = e.period || String(e.year);
      entries.push({
        id: `vlaanderen-${key}`,
        key,
        sortYear: e.year,
        year: e.year,
        label: `Flandre ${key}`,
        source: 'vlaanderen',
        type: 'wms',
        url: fl.url,
        layers: e.layers,
        version: '1.3.0',
        format: 'image/jpeg',
        attribution: `${fl.attribution} &ndash; orthophoto ${key}`,
        bounds: flBounds,
        clipToRegion: true,
        resolution: e.resolution || '',
      });
    }
    return entries;
  },

  /**
   * Affiche le fond UrbIS (remplace le fond courant s'il y en a un).
   */
  showUrbis() {
    this._setActiveLayer(this._buildUrbisLayer());
  },

  /**
   * Fond UrbIS : tuiles pré-calculées (WMTS, config.basemaps.urbis.tuiles) si elles sont configurées, avec repli
   * automatique sur le WMS si les premières tuiles échouent toutes (service injoignable, couche renommée...) ;
   * sinon WMS seul. Les tuiles sont demandées dans la grille Lambert 72 du service (TileMatrixSet « EPSG:31370 »), qui est
   * aussi celle de la carte (lambertGrid.js) : une tuile correspond exactement à une case de la carte, sans reprojection.
   */
  _buildUrbisLayer() {
    const cfg = AMGT4CEM_CONFIG.basemaps.urbis;
    const t = cfg.tuiles;
    if (!t || t.type !== 'wmts-kvp' || !t.url) return this._buildLayer(cfg);

    const sep = t.url.includes('?') ? '&' : '?';
    const template = `${t.url}${sep}service=WMTS&request=GetTile&version=1.0.0&layer=${encodeURIComponent(t.layer)}&style=`
      + `&tilematrixset=${encodeURIComponent(t.tileMatrixSet)}&tilematrix=${encodeURIComponent(t.tileMatrixSet)}:{z}`
      + `&tilerow={y}&tilecol={x}&format=${encodeURIComponent(t.format || 'image/png')}`;
    const layer = new this._CorsTileLayer(template, {
      attribution: cfg.attribution,
      tileSize: AMGT4CEM_LambertGrid.GRILLE.taille,
      minZoom: 0,
      maxZoom: AMGT4CEM_LambertGrid.MAX_ZOOM,
      noWrap: true,
    });

    // Repli : 3 tuiles en erreur sans qu'aucune n'ait chargé -> on remet le WMS à la place.
    let chargees = 0;
    let erreurs = 0;
    let basculé = false;
    layer.on('tileload', () => { chargees += 1; });
    layer.on('tileerror', () => {
      erreurs += 1;
      if (basculé || chargees > 0 || erreurs < 3) return;
      if (!navigator.onLine) return; // hors ligne : le WMS ne répondrait pas non plus, on garde les tuiles (gardées sur l'appareil ou vides)
      basculé = true;
      console.warn('[AMGT4CEM] Tuiles UrbIS indisponibles, repli sur le WMS.');
      if (this._currentLayer === layer) this._setActiveLayer(this._buildLayer(cfg));
    });
    return layer;
  },

  /**
   * Affiche l'orthophoto du millésime `key`, issue de la source `source`
   * (par défaut : celle mémorisée pour ce millésime, sinon la source par
   * défaut, sinon la première disponible — voir getPreferredSource).
   * Retourne la source effectivement affichée.
   */
  showOrtho(item, source) {
    const chosen = source || this.getPreferredSource(item);
    const choice = item.sources.find((s) => s.source === chosen) || item.sources[0];
    this._setActiveLayer(this._layersById[choice.entry.id]);
    return choice.source;
  },

  /** Source préférée pour ce millésime (choix mémorisé, sinon défaut). */
  getPreferredSource(item) {
    let stored = null;
    try {
      stored = localStorage.getItem(this._SOURCE_STORAGE_PREFIX + item.key);
    } catch (_) { /* stockage indisponible : on retombe sur le défaut */ }
    if (stored && item.sources.some((s) => s.source === stored)) return stored;
    if (item.sources.some((s) => s.source === this.DEFAULT_SOURCE)) return this.DEFAULT_SOURCE;
    return item.sources[0].source;
  },

  /** Mémorise, par appareil, la source choisie pour ce millésime. */
  rememberSource(item, source) {
    try {
      localStorage.setItem(this._SOURCE_STORAGE_PREFIX + item.key, source);
    } catch (_) { /* sans conséquence : le choix vaut pour la session seulement */ }
  },

  /** Code d'une entrée dans la sélection des orthophotos : « source:millésime » (ex. bruxelles:1953). */
  entryCode(entry) {
    return `${entry.source}:${entry.key}`;
  },

  /** Toutes les orthophotos configurées (accessibles ou non), pour l'écran ⚙ Orthophotos. */
  getConfiguredEntries() {
    return this._entries.slice();
  },

  /**
   * Sonde toutes les orthophotos configurées (résultat mis en cache : une seule requête par couche par session)
   * et retourne { id d'entrée: accessible ? }. Sert à l'écran ⚙ Orthophotos, qui montre ce que le service ne sert pas.
   */
  async probeAll() {
    const results = await Promise.all(this._entries.map((entry) => this._checkAccessible(entry)));
    const out = {};
    this._entries.forEach((entry, i) => { out[entry.id] = results[i]; });
    return out;
  },

  /**
   * Ligne du temps réduite aux orthophotos cochées dans ⚙ Orthophotos. Sélection vide = tout. Un millésime
   * sans aucune source cochée disparaît.
   */
  filterTimeline(timeline, selection) {
    if (!selection || Object.keys(selection).length === 0) return timeline;
    return timeline
      // Ancien code « bruxelles:<année> » des années historiques, avant leur séparation en source « bruciel ».
      .map((item) => ({ ...item, sources: item.sources.filter((s) => selection[this.entryCode(s.entry)] || (s.source === 'bruciel' && selection[`bruxelles:${s.entry.key}`])) }))
      .filter((item) => item.sources.length > 0);
  },

  /**
   * Sonde l'accessibilité de chaque entrée (une requête GetMap minimale par
   * couche, mise en cache pour la session) et retourne la ligne du temps :
   * un élément par millésime, avec les sources accessibles pour ce millésime,
   * en ordre chronologique. Les millésimes sans aucune source accessible sont
   * omis.
   * @returns {Promise<{key: string, sortYear: number, sources: {source: string, entry: object}[]}[]>}
   */
  async getAccessibleTimeline() {
    const results = await Promise.all(this._entries.map((entry) => this._checkAccessible(entry)));
    const byKey = new Map();
    this._entries.forEach((entry, i) => {
      if (!results[i]) return;
      if (!byKey.has(entry.key)) byKey.set(entry.key, { key: entry.key, sortYear: entry.sortYear, sources: [] });
      byKey.get(entry.key).sources.push({ source: entry.source, entry });
    });
    // Plage multi-années triée sur sa dernière année ; à égalité, la plage
    // (compilation) passe après l'année isolée.
    return [...byKey.values()].sort((a, b) => a.sortYear - b.sortYear || a.key.length - b.key.length);
  },

  _checkAccessible(entry) {
    if (this._accessibilityChecks[entry.id]) return this._accessibilityChecks[entry.id];

    const promise = new Promise((resolve) => {
      const [minX, minY, maxX, maxY] = AMGT4CEM_CONFIG.probeBboxLambert;
      // Les couches sans `crs` forcé (Flandre) sont sondées en Lambert 72 aussi :
      // le service le déclare, et c'est la bbox de sondage qui est en Lambert.
      const params = new URLSearchParams({
        service: 'WMS',
        request: 'GetMap',
        version: entry.version || '1.3.0',
        layers: entry.layers,
        styles: '',
        format: entry.format || 'image/png',
        transparent: 'false',
        width: '64',
        height: '64',
        crs: entry.crs || 'EPSG:31370',
        bbox: [minX, minY, maxX, maxY].join(','),
      });

      const probe = new Image();
      let settled = false;
      const finish = (accessible) => {
        if (settled) return;
        settled = true;
        resolve(accessible);
      };

      probe.onload = () => finish(true);
      probe.onerror = () => finish(false);
      // Filet de sécurité si le serveur ne répond ni par succès ni par erreur
      // réseau franche (requête qui reste en attente indéfiniment).
      setTimeout(() => finish(false), 6000);

      probe.src = `${entry.url}?${params.toString()}`;
    });

    this._accessibilityChecks[entry.id] = promise;
    return promise;
  },

  // ---- Découpe selon le contour de la Région ---------------------------------

  /**
   * Contour de la Région (anneaux en WGS84), lu une seule fois dans UrbIS Adm
   * (voir config.basemaps.flandre.regionBoundary). Résolu à `null` en cas
   * d'échec : les tuiles sont alors affichées entières, dans le rectangle
   * `bounds` seulement.
   * @returns {Promise<L.LatLng[][]|null>}
   */
  _getRegionRings() {
    if (this._regionRingsPromise) return this._regionRingsPromise;
    const { wfsUrl, version, typeName } = AMGT4CEM_CONFIG.basemaps.flandre.regionBoundary;
    const params = new URLSearchParams({
      service: 'WFS',
      version,
      request: 'GetFeature',
      typeName,
      outputFormat: 'application/json',
      srsName: AMGT4CEM_CONFIG.businessCRS.epsg,
    });
    this._regionRingsPromise = fetch(`${wfsUrl}?${params.toString()}`)
      .then((response) => {
        if (!response.ok) throw new Error(`HTTP ${response.status}`);
        return response.json();
      })
      .then((geojson) => {
        const rings = [];
        for (const feature of geojson.features || []) {
          const g = feature.geometry;
          if (!g) continue;
          const polygons = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : [];
          for (const polygon of polygons) {
            for (const ring of polygon) rings.push(ring.map((pair) => AMGT4CEM_CRS.lambertToLatLng(pair)));
          }
        }
        if (rings.length === 0) throw new Error('aucun polygone');
        this._noterContour({ ok: true, anneaux: rings.length });
        return rings;
      })
      .catch((err) => {
        console.warn('[AMGT4CEM] Contour de la Région illisible, orthophotos Flandre non découpées :', err);
        this._noterContour({ ok: false, raison: err instanceof TypeError ? 'refusé ou injoignable (CORS ou réseau)' : String(err.message || err) });
        return null;
      });
    return this._regionRingsPromise;
  },

  /**
   * Couche WMS dont chaque tuile est dessinée dans un canvas découpé selon le
   * contour de la Région (option `regionRings`, fonction renvoyant la
   * promesse des anneaux). L'image est d'abord demandée avec CORS (canvas non
   * "souillé", capture d'écran possible) ; si le serveur ne l'autorise pas,
   * elle est redemandée sans CORS (affichage correct, mais capture d'écran
   * du fond impossible).
   */
  _ClippedWmsLayer: L.TileLayer.WMS.extend({
    createTile(coords, done) {
      const size = this.getTileSize();
      const tile = document.createElement('canvas');
      tile.width = size.x;
      tile.height = size.y;
      tile.className = 'leaflet-tile';

      const draw = (img) => {
        this.options.regionRings().then((rings) => {
          const ctx = tile.getContext('2d');
          if (rings) {
            const origin = coords.scaleBy(size);
            ctx.beginPath();
            for (const ring of rings) {
              ring.forEach((latlng, i) => {
                const p = this._map.project(latlng, coords.z).subtract(origin);
                if (i === 0) ctx.moveTo(p.x, p.y);
                else ctx.lineTo(p.x, p.y);
              });
              ctx.closePath();
            }
            ctx.clip();
          }
          ctx.drawImage(img, 0, 0, size.x, size.y);
          done(null, tile);
        });
      };

      const url = this.getTileUrl(coords);
      const img = new Image();
      img.crossOrigin = 'anonymous';
      img.onload = () => draw(img);
      img.onerror = () => {
        const retry = new Image();
        retry.onload = () => draw(retry);
        retry.onerror = (e) => done(e, tile);
        retry.src = url;
      };
      img.src = url;
      return tile;
    },
  }),

  /**
   * Couche WMS dont les tuiles sont demandées avec CORS (attribut crossorigin), pour que la capture d'écran de
   * la mesure (screenshotTool.js) puisse recopier leurs pixels telles quelles, sans les redemander au réseau.
   * Si le serveur ne l'autorise pas, la tuile est redemandée une fois sans CORS : l'affichage reste correct,
   * seule la capture du fond de plan est alors impossible (voir screenshotTool.js).
   */
  _CorsWmsLayer: L.TileLayer.WMS.extend({
    options: { crossOrigin: 'anonymous' },
    /**
     * Lecture locale d'abord : une tuile gardée sur l'appareil (Réglages > Mon appareil > Carte hors ligne) est lue dans le
     * magasin ; sinon, ou si la lecture échoue, la tuile vient du réseau comme avant.
     */
    createTile(coords, done) {
      const HL = window.AMGT4CEM_HorsLigne;
      if (!HL || !HL.possede(coords.z, coords.x, coords.y)) return L.TileLayer.prototype.createTile.call(this, coords, done);
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      let url = null;
      let reseau = false;
      const surReseau = () => {
        if (reseau) return false;
        reseau = true;
        if (url) { URL.revokeObjectURL(url); url = null; }
        tile.setAttribute('crossorigin', 'anonymous');
        tile.src = this.getTileUrl(coords);
        return true;
      };
      L.DomEvent.on(tile, 'load', () => { if (url) { URL.revokeObjectURL(url); url = null; } this._tileOnLoad(done, tile); });
      L.DomEvent.on(tile, 'error', (e) => { if (!surReseau()) this._tileOnError(done, tile, e); });
      HL.lire(coords.z, coords.x, coords.y).then((blob) => {
        if (!blob) { surReseau(); return; }
        url = URL.createObjectURL(blob);
        tile.src = url;
      });
      return tile;
    },
    _tileOnError(done, tile, e) {
      if (tile.getAttribute('crossorigin') !== null && !tile._amgtSansCors) {
        tile._amgtSansCors = true;
        const src = tile.src;
        tile.removeAttribute('crossorigin');
        tile.src = src;
        return;
      }
      L.TileLayer.WMS.prototype._tileOnError.call(this, done, tile, e);
    },
  }),

  /** Couche de tuiles (WMTS) : même gestion de CORS que _CorsWmsLayer (capture d'écran de la mesure). */
  _CorsTileLayer: L.TileLayer.extend({
    options: { crossOrigin: 'anonymous' },
    /**
     * Lecture locale d'abord : une tuile gardée sur l'appareil (Réglages > Mon appareil > Carte hors ligne) est lue dans le
     * magasin ; sinon, ou si la lecture échoue, la tuile vient du réseau comme avant.
     */
    createTile(coords, done) {
      const HL = window.AMGT4CEM_HorsLigne;
      if (!HL || !HL.possede(coords.z, coords.x, coords.y)) return L.TileLayer.prototype.createTile.call(this, coords, done);
      const tile = document.createElement('img');
      tile.alt = '';
      tile.setAttribute('role', 'presentation');
      let url = null;
      let reseau = false;
      const surReseau = () => {
        if (reseau) return false;
        reseau = true;
        if (url) { URL.revokeObjectURL(url); url = null; }
        tile.setAttribute('crossorigin', 'anonymous');
        tile.src = this.getTileUrl(coords);
        return true;
      };
      L.DomEvent.on(tile, 'load', () => { if (url) { URL.revokeObjectURL(url); url = null; } this._tileOnLoad(done, tile); });
      L.DomEvent.on(tile, 'error', (e) => { if (!surReseau()) this._tileOnError(done, tile, e); });
      HL.lire(coords.z, coords.x, coords.y).then((blob) => {
        if (!blob) { surReseau(); return; }
        url = URL.createObjectURL(blob);
        tile.src = url;
      });
      return tile;
    },
    _tileOnError(done, tile, e) {
      if (tile.getAttribute('crossorigin') !== null && !tile._amgtSansCors) {
        tile._amgtSansCors = true;
        const src = tile.src;
        tile.removeAttribute('crossorigin');
        tile.src = src;
        return;
      }
      L.TileLayer.prototype._tileOnError.call(this, done, tile, e);
    },
  }),

  _setActiveLayer(layer) {
    if (this._currentLayer === layer) return;
    if (this._currentLayer) this._map.removeLayer(this._currentLayer);
    this._currentLayer = layer;
    layer.addTo(this._map);
    // Le fond de plan peut changer (UrbIS <-> orthophoto, navigation
    // Bruciel...) pendant que l'outil "Mesurer" reste actif : seuls le
    // glisser et le pincer-zoomer sont désactivés pendant ce temps, pas le
    // menu ☰ Carte. Le fond mis en cache pour la capture (screenshotTool.js)
    // doit donc être invalidé ici aussi, pas seulement à l'activation/
    // désactivation de l'outil, sous peine de capturer un fond obsolète.
    AMGT4CEM_ScreenshotTool.invalidateBackground();
  },

  _buildLayer(entry) {
    const options = {
      layers: entry.layers,
      version: entry.version || '1.3.0',
      format: entry.format || 'image/png',
      transparent: false,
      attribution: entry.attribution,
      maxZoom: AMGT4CEM_LambertGrid.MAX_ZOOM,
    };
    // La carte s'affiche en Lambert 72 (EPSG:31370, lambertGrid.js) : un service WMS qui déclare ce même système est
    // requêté tel quel. `crs` n'est forcé que pour un service qui demanderait un autre système que celui de la carte
    // (Leaflet convertit alors automatiquement).
    if (entry.crs && entry.crs !== this._map.options.crs.code) options.crs = this._resolveLeafletCrs(entry.crs);
    // Limite le chargement des tuiles à cette emprise (WGS84) : rien n'est
    // demandé au serveur ni affiché au-delà (voir config.basemaps.flandre).
    if (entry.bounds) options.bounds = entry.bounds;

    if (entry.clipToRegion) {
      options.regionRings = () => this._getRegionRings();
      return new this._ClippedWmsLayer(entry.url, options);
    }
    return new this._CorsWmsLayer(entry.url, options);
  },

  /**
   * Résout (et met en cache) un objet L.CRS Proj4Leaflet pour un code EPSG donné.
   * Suppose que ce code a déjà été enregistré via proj4.defs() (c'est le cas pour
   * EPSG:31370, fait dans crs.js au chargement).
   */
  _resolveLeafletCrs(epsgCode) {
    if (!this._leafletCrsCache[epsgCode]) {
      this._leafletCrsCache[epsgCode] = new L.Proj.CRS(epsgCode);
    }
    return this._leafletCrsCache[epsgCode];
  },
};
