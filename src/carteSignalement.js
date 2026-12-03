/**
 * Image de localisation d'un signalement, COMMUNE à la fiche (src/ficheConsultation.js) et au rapport PDF (src/signalements/pdf.js)
 * (décision du 03.12.2026 : exactement la même image et les mêmes mentions des deux côtés).
 *
 *  - cadre : 1800 × 700 px (rapport 180 × 70 mm), niveau 13 de la grille Lambert 72 (≈ 0,136 m par pixel, ≈ 245 × 95 m), centré sur le point ;
 *  - fond UrbIS (tuiles, sinon image WMS), tracés DITP-DIOV par-dessus, épingle au centre, échelle 50 m, légende, ligne de source ;
 *  - les tracés sont ici transformés en chemins SVG (dans le repère du cadre) ; la fiche les pose en SVG, le PDF les peint sur le canevas
 *    avec Path2D : même chaîne de caractères des deux côtés ;
 *  - les quatre genres sont TOUJOURS tracés, quelle que soit la sélection de l'appareil : un rapport doit être identique partout.
 * Les zones non intégrées au shapefile (« Zones à intégrer ») ne sont pas tracées.
 */
const AMGT4CEM_CarteSignalement = {
  L: 1800,
  H: 700,
  Z: 13,
  /** Ordre de dessin : tunnels dessous, puis dépôts, stations, ouvrages atypiques. */
  GENRES: ['tunnel', 'depot', 'station', 'ouvrage_atypique'],
  SOURCE: 'Extrait du fond de plan UrbIS (© CIRB), Lambert 72. Repère : position du signalement.',
  SOURCE_SANS_TRACES: 'Extrait du fond de plan UrbIS (© CIRB), Lambert 72. Repère : position du signalement. Tracés DITP-DIOV non disponibles.',
  /** Épingle (même dessin que le pointeur de la recherche d'adresses), pointe en (8, 22). */
  EPINGLE: 'M8 22 L1.94 11.5 A7 7 0 1 1 14.06 11.5 Z M12 8 A4 4 0 1 0 4 8 A4 4 0 1 0 12 8 Z',
  PETROLE: '#0b5c75',
  /** Épaisseur du trait des tracés, en pixels du cadre (≈ 0,4 mm sur le PDF). */
  TRAIT: 4,

  res() {
    return AMGT4CEM_LambertGrid.resolution(this.Z);
  },

  /** Libellé et couleur d'un genre (vocabulaire du référentiel, sinon style par défaut de ditpDiovLayer.js). */
  libelle(genre) { return AMGT4CEM_DitpDiovGenres.libelle(genre); },
  couleur(genre) { return AMGT4CEM_DitpDiovGenres.couleur(genre); },

  /**
   * Tracés DITP-DIOV dans le cadre centré sur (x, y) (Lambert 72).
   * @returns {Promise<{formes: {d, couleur, opacite, trait, surface}[], genres: string[]}>} rejette si le référentiel ne se lit pas.
   */
  async traces(x, y) {
    const features = await AMGT4CEM_Referentiel.load();
    const res = this.res();
    const x0 = x - (this.L / 2) * res, y1 = y + (this.H / 2) * res;
    const x1 = x0 + this.L * res, y0 = y1 - this.H * res;
    const formes = [];
    const vus = new Set();
    for (const genre of this.GENRES) {
      const item = AMGT4CEM_DitpDiovGenres.LISTE.find((g) => g.genre === genre);
      const style = (item && AMGT4CEM_DITP_DIOV_TYPES[item.type]) || {};
      const couleur = this.couleur(genre);
      for (const f of features) {
        if (!f.geometry || !f.properties || f.properties.genre !== genre) continue;
        const g = f.geometry;
        const surfaces = g.type === 'Polygon' ? [g.coordinates] : g.type === 'MultiPolygon' ? g.coordinates : null;
        const lignes = g.type === 'LineString' ? [g.coordinates] : g.type === 'MultiLineString' ? g.coordinates : null;
        const anneaux = surfaces ? surfaces.flat() : (lignes || []);
        let d = '';
        for (const pts of anneaux) {
          let ax = Infinity, bx = -Infinity, ay = Infinity, by = -Infinity;
          for (const q of pts) { if (q[0] < ax) ax = q[0]; if (q[0] > bx) bx = q[0]; if (q[1] < ay) ay = q[1]; if (q[1] > by) by = q[1]; }
          if (bx < x0 || ax > x1 || by < y0 || ay > y1) continue; // hors du cadre
          d += pts.map((q, i) => `${i ? 'L' : 'M'}${((q[0] - x0) / res).toFixed(1)} ${((y1 - q[1]) / res).toFixed(1)}`).join('') + (surfaces ? 'Z' : '');
        }
        if (!d) continue;
        formes.push({ d, couleur, opacite: style.fillOpacity != null ? style.fillOpacity : 0.3, trait: this.TRAIT, surface: !!surfaces });
        vus.add(genre);
      }
    }
    return { formes, genres: this.GENRES.filter((g) => vus.has(g)) };
  },
};
