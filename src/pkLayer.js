/**
 * Couche « PK validés » (ex- « Points kilométriques (PK) ») des Plans patrimoine (rubrique Autres), entrée `pk: true` du catalogue.
 *
 * Source : prive/geometries/json/pk.json dans R2, lu par le serveur de dépôt (GET /geometries/pk, compte connecté).
 * Contenu : le plan AutoCAD plan_tunnel-draft-test.dxf (parois « Beton », voies « rail », textes de PK « Cumulée »),
 * déplacé à l'origine, recalé tronçon par tronçon sur nos stations en Lambert 72 puis ajusté sur le contour public du métro
 * de la Région (décisions du 11/12/2026, claude/controle-pk.md). Format proche de lieux.json : { version, crs, lieux: { id: { nom, calage, objets, textes } } }.
 *
 * Rendu : parois en trait plein, voies en trait fin plus clair, dans la couleur choisie au sélecteur. Les PK ne
 * s'affichent qu'à partir d'un pas lisible (5, 10, 25, 50, 100, 250 ou 500 m selon le zoom, environ 45 px entre deux
 * textes), dans la vue seulement ; les autres textes du plan (voies, quais) à partir du pas de 25 m.
 *
 *   AMGT4CEM_PkLayer.buildSubGroup(color, opacity)   L.LayerGroup prêt à ajouter (voir patrimoineLayer.js)
 */
const AMGT4CEM_PkLayer = {
  ROUTE: '/geometries/pk',
  PAS: [5, 10, 25, 50, 100, 250, 500, 1000],
  ECART_PX: 45, // écart minimal voulu entre deux textes de PK à l'écran
  MAX_TEXTES: 400, // au-delà, on prend le pas suivant
  _donnees: null,

  async _charger() {
    if (this._donnees) return this._donnees;
    if (typeof AMGT4CEM_Auth === 'undefined' || !AMGT4CEM_Auth.session || !AMGT4CEM_Auth.session()) throw new Error('Connexion requise.');
    let j;
    try {
      j = await AMGT4CEM_Auth.call(`${this.ROUTE}?t=${Date.now()}`);
    } catch (err) {
      if (err.status === 404) {
        AMGT4CEM_PatrimoineLayer._bandeau('Points kilométriques (PK) : le fichier pk.json n\'est pas encore dans R2 (Réglages > Administration temporaire > Envoi des points kilométriques).');
      }
      throw err;
    }
    const traits = [];
    const textes = [];
    for (const l of Object.values(j.lieux || {})) {
      if (l.etat !== 'validé') continue; // la couche ne montre que les blocs validés (les autres se calent dans « Dessiner une zone »)
      for (const o of l.objets || []) traits.push({ couche: o.couche, lignes: o.lignes, nom: l.nom, calage: l.calage || {} });
      for (const t of l.textes || []) {
        const n = /^\d+$/.test(t.texte) ? Number(t.texte) : null;
        textes.push({ ...t, pk: n, nom: l.nom });
      }
    }
    this._donnees = { traits, textes, source: j.source || {}, exclus: j.exclus || [] };
    if (!traits.length) AMGT4CEM_PatrimoineLayer._bandeau('PK validés : aucun bloc n\'est encore validé (Dessiner une zone, liste « Blocs de rail (PK) »).');
    return this._donnees;
  },

  /** Oublie les données lues : la prochaine construction de la couche relit pk.json (après une validation de bloc). */
  recharger() {
    this._donnees = null;
    if (typeof AMGT4CEM_PatrimoineLayer !== 'undefined' && AMGT4CEM_PatrimoineLayer.rechargerPk) AMGT4CEM_PatrimoineLayer.rechargerPk();
  },

  async buildSubGroup(color, opacity) {
    const d = await this._charger();
    const group = L.layerGroup();
    const rendu = L.canvas({ padding: 0.3 });
    for (const t of d.traits) {
      const rail = t.couche === 'rail';
      const lignes = t.lignes.map((li) => li.map((p) => AMGT4CEM_CRS.lambertToLatLng(p)));
      const trait = L.polyline(lignes, { renderer: rendu, color, weight: rail ? 1 : 1.6, opacity: (rail ? 0.6 : 1) * opacity, amgtOpacite: rail ? 0.6 : 1, interactive: true });
      trait.bindPopup(() => this._fiche(t));
      group.addLayer(trait);
    }
    group.addLayer(new (this._CoucheTextes())(d.textes, color));
    return group;
  },

  /** Fenêtre d'information d'un trait : tronçon et manière dont il a été calé. */
  _fiche(t) {
    const div = document.createElement('div');
    div.className = 'amgt-popup';
    const table = document.createElement('table');
    const ligne = (a, b) => {
      if (b === null || b === undefined || b === '') return;
      const tr = document.createElement('tr');
      const th = document.createElement('th'); th.textContent = a;
      const td = document.createElement('td'); td.textContent = b;
      tr.append(th, td); table.append(tr);
    };
    ligne('Plan', 'PK validés');
    ligne('Tronçon', t.nom);
    ligne('Calque', t.couche === 'rail' ? 'Voies (rail)' : 'Parois (Beton)');
    ligne('Calage', t.calage.methode);
    if (t.calage.longueur_plan_m) ligne('Entre stations', `${t.calage.longueur_plan_m} m sur le plan, ${t.calage.longueur_nos_stations_m} m chez nous`);
    const aj = t.calage.ajustement;
    if (aj && aj.ecart_median_m !== null && aj.ecart_median_m !== undefined) ligne('Écart au contour du métro', `${String(aj.ecart_median_m).replace('.', ',')} m en médiane (90 % sous ${String(aj.ecart_90_m).replace('.', ',')} m)`);
    div.append(table);
    return div;
  },

  /** Couche Leaflet des textes : redessinée à chaque déplacement ou zoom, limitée à la vue et au pas lisible. */
  _CoucheTextes() {
    if (this._classe) return this._classe;
    const module = this;
    this._classe = L.Layer.extend({
      initialize(textes, color) { this._textes = textes; this._color = color; this._marques = L.layerGroup(); },
      onAdd(map) {
        this._map = map;
        this._marques.addTo(map);
        map.on('moveend zoomend', this._redessiner, this);
        this._redessiner();
      },
      onRemove(map) {
        map.off('moveend zoomend', this._redessiner, this);
        map.removeLayer(this._marques);
        this._marques.clearLayers();
      },
      _redessiner() {
        const map = this._map;
        if (!map) return;
        this._marques.clearLayers();
        const taille = map.getSize();
        // Mètres par pixel au centre de la vue (mesure en Lambert 72, valable quelle que soit la projection de la carte).
        const a = AMGT4CEM_CRS.latLngToLambert(map.containerPointToLatLng([0, taille.y / 2]));
        const b = AMGT4CEM_CRS.latLngToLambert(map.containerPointToLatLng([taille.x, taille.y / 2]));
        const mpx = Math.hypot(b.x - a.x, b.y - a.y) / Math.max(1, taille.x);
        const c = map.getBounds().pad(0.1);
        const sw = AMGT4CEM_CRS.latLngToLambert(c.getSouthWest());
        const ne = AMGT4CEM_CRS.latLngToLambert(c.getNorthEast());
        const dans = (t) => t.x >= Math.min(sw.x, ne.x) && t.x <= Math.max(sw.x, ne.x) && t.y >= Math.min(sw.y, ne.y) && t.y <= Math.max(sw.y, ne.y);
        const visibles = this._textes.filter(dans);
        let i = module.PAS.findIndex((p) => p / mpx >= module.ECART_PX);
        if (i < 0) return; // vue trop large : aucun texte
        let choisis;
        for (; i < module.PAS.length; i += 1) {
          const pas = module.PAS[i];
          choisis = visibles.filter((t) => (t.pk !== null ? t.pk % pas === 0 : pas <= 25));
          if (choisis.length <= module.MAX_TEXTES) break;
        }
        if (!choisis || choisis.length > module.MAX_TEXTES) return;
        const opacite = AMGT4CEM_PatrimoineLayer._opacityFactor;
        for (const t of choisis) {
          // Angle du plan (sens trigonométrique) ramené à l'écran (sens horaire), texte jamais à l'envers.
          let angle = -(t.angle || 0);
          while (angle <= -90) angle += 180;
          while (angle > 90) angle -= 180;
          const span = document.createElement('span');
          span.className = `amgt-pk-label__text${t.pk === null ? ' amgt-pk-label__text--note' : ''}`;
          span.style.color = this._color;
          span.style.transform = `translate(-50%, -50%) rotate(${angle.toFixed(1)}deg)`;
          span.textContent = t.texte;
          this._marques.addLayer(L.marker(AMGT4CEM_CRS.lambertToLatLng([t.x, t.y]), {
            icon: L.divIcon({ className: 'amgt-pk-label', html: span, iconSize: [0, 0] }),
            interactive: false,
            keyboard: false,
            opacity: opacite,
          }));
        }
      },
    });
    return this._classe;
  },
};
