/**
 * Source des données du réseau : le dépôt (fichiers publiés avec le site) ou R2 (serveur de dépôt, workers/depot/geometries.js).
 *
 * Lot A de l'écriture du shapefile (18/11/2026). Un interrupteur commun à tous (droit « plans », Réglages > Plans >
 * « Stockage des données ») décide de la source. Par défaut, et pour toute personne non connectée : le dépôt, comme avant.
 * Avec la source R2, ce module lit R2 pour les fichiers qu'il connaît (shapefile des polygones, attributs, zones, compteur P).
 *
 * Copie sur l'appareil (04/12/2026) : chaque lecture réussie dans R2 est gardée sur l'appareil. Si le serveur ne répond pas
 * (réseau, panne, quota), c'est cette copie qui est affichée, avec un bandeau et le bouton « Réessayer » ; sans copie, repli
 * sur le dépôt, avec le bandeau aussi. Un refus (compte, droit) ou un fichier absent de R2 : dépôt, comme avant.
 * La copie est effacée à la déconnexion. Les cinq fichiers du shapefile viennent toujours ensemble d'une même origine.
 *
 *   AMGT4CEM_Stockage.fetch(url, init)   comme fetch(), source-aware
 *   AMGT4CEM_Stockage.lireJson(url)      lecture JSON sans cache, source-aware
 *   AMGT4CEM_Stockage.source()           'depot' | 'r2' (dernière valeur connue du serveur, gardée sur l'appareil)
 *   AMGT4CEM_Stockage.ecrireAttributs(nom, changements)   lot B : écrit des lignes d'attributs dans R2 (droit « attributs »)
 *   AMGT4CEM_Stockage.actualiser()       relit l'état du serveur (source, versions) ; renvoie l'état ou null
 *
 * Étiquettes et repères des plans : pour un compte connecté, lus dans R2 dès qu'ils y sont (indépendamment de
 * l'interrupteur), sinon dans le dépôt ; écrits dans R2 avec le droit « plans » (lireEtiquettes, ecrireEtiquettes).
 *
 * Lot B : avec la source R2, les écrans d'attributs écrivent dans R2 (ecrireAttributs) et non plus dans le dépôt par le relais.
 * L'écriture du shapefile dans R2 viendra avec le lot C.
 */
const AMGT4CEM_Stockage = {
  CLE: 'amgt4cem.stockage.source.v1',
  // Fichiers du dépôt connus de R2 : adresse relative -> route du serveur de dépôt.
  CARTE: [
    { motif: /^\.\/data\/shapefile\/polygones\.(shp|shx|dbf|prj|cpg)$/, route: (m) => `/geometries/shapefile/polygones/${m[1]}` },
    { motif: /^\.\/data\/ditp-diov\/polygones\.json$/, route: () => '/attributs/ditp-diov' },
    { motif: /^\.\/data\/plans-patrimoine\/polygones\.json$/, route: () => '/attributs/plans-patrimoine' },
    { motif: /^\.\/data\/shapefile\/identifiants\.json$/, route: () => '/geometries/identifiants' },
    { motif: /^\.\/data\/lieux\/lieux\.json$/, route: () => '/geometries/lieux' },
  ],
  _etat: null,
  CLE_ETAT: 'amgt4cem.stockage.etat.v1',
  CLE_SIGNATURE: 'amgt4cem.stockage.copie.v1',
  COPIE: 'amgt4cem-reseau-r2-v1', // nom du cache de l'appareil (indépendant de celui du service worker)
  EXT_SHP: ['shp', 'shx', 'dbf', 'prj', 'cpg'],
  DELAI: 8000, // attente maximale du serveur quand une copie existe
  lecture: { copie: null, depot: false }, // ce qui est affiché quand le serveur ne répond pas
  _jeu: null,

  _serveur() {
    if (typeof AMGT4CEM_Auth === 'undefined' || !AMGT4CEM_Auth.configured) return '';
    // Sur la carte et la Saisie, la page règle l'adresse du serveur après le chargement de ce module : on la lit nous-mêmes,
    // sans quoi la source (dépôt ou R2) n'était relue qu'à la connexion.
    if (!AMGT4CEM_Auth.configured() && typeof AMGT4CEM_CONFIG !== 'undefined' && AMGT4CEM_CONFIG.depot) AMGT4CEM_Auth.init(AMGT4CEM_CONFIG.depot);
    return AMGT4CEM_Auth.configured() ? AMGT4CEM_Auth.serverUrl : '';
  },

  _session() {
    return (typeof AMGT4CEM_Auth !== 'undefined' && AMGT4CEM_Auth.session) ? AMGT4CEM_Auth.session() : null;
  },

  /** Dernière source connue ; 'depot' sans session (visiteur) ou si rien n'est connu. */
  source() {
    if (!this._session() || !this._serveur()) return 'depot';
    try { return localStorage.getItem(this.CLE) === 'r2' ? 'r2' : 'depot'; } catch (err) { return 'depot'; }
  },

  _noter(source) {
    try { localStorage.setItem(this.CLE, source === 'r2' ? 'r2' : 'depot'); } catch (err) { /* sans mémoire locale : le dépôt reste la source */ }
  },

  /** État du serveur : source, version courante du shapefile, nombre d'objets et d'entrées, compteur P. null si injoignable. */
  async actualiser() {
    if (!this._session() || !this._serveur()) return null;
    try {
      const e = await AMGT4CEM_Auth.call('/geometries/stockage');
      this._etat = e;
      this._noter(e.source);
      try { localStorage.setItem(this.CLE_ETAT, JSON.stringify(e)); } catch (err) { /* sans mémoire locale */ }
      return e;
    } catch (err) {
      console.warn('[AMGT4CEM] État du stockage illisible :', err.message);
      // Serveur muet : on garde le dernier état connu (zones dans R2, versions) pour que les écritures restent protégées.
      if (!this._etat && this._session()) { try { this._etat = JSON.parse(localStorage.getItem(this.CLE_ETAT) || 'null'); } catch (e) { this._etat = null; } }
      return null;
    }
  },

  // ---------------------------------------------------------------- copie sur l'appareil

  async _boite() {
    try { return window.caches ? await window.caches.open(this.COPIE) : null; } catch (err) { return null; }
  },

  _cle(route) {
    return new URL(`./__copie-r2__${route}`, document.baseURI).href;
  },

  /** Copie gardée d'une route : { corps, type, etag, luLe, lot, absent } ou null. */
  async _copie(route) {
    const boite = await this._boite();
    if (!boite) return null;
    try {
      const r = await boite.match(this._cle(route));
      if (!r) return null;
      return { corps: await r.arrayBuffer(), type: r.headers.get('Content-Type'), etag: r.headers.get('ETag'), luLe: r.headers.get('X-Lu-Le'), lot: r.headers.get('X-Lot'), absent: r.headers.get('X-Absent') === '1' };
    } catch (err) { return null; }
  },

  async _garder(route, f, lot) {
    const boite = await this._boite();
    if (!boite) return;
    const entetes = { 'Content-Type': f.type || 'application/octet-stream', 'X-Lu-Le': new Date().toISOString() };
    if (f.etag) entetes.ETag = f.etag;
    if (lot) entetes['X-Lot'] = lot;
    if (f.absent) entetes['X-Absent'] = '1';
    try { await boite.put(this._cle(route), new Response(f.corps.slice(0), { headers: entetes })); } catch (err) { console.warn('[AMGT4CEM] Copie sur l\'appareil impossible :', err.message); }
  },

  async _jeter(route) {
    const boite = await this._boite();
    if (boite) { try { await boite.delete(this._cle(route)); } catch (err) { /* rien à jeter */ } }
  },

  /** Retient qu'un fichier n'est pas dans R2 : le dépôt est alors sa vraie source, même quand le serveur ne répond pas. */
  _noterAbsent(route) {
    return this._garder(route, { corps: new ArrayBuffer(0), absent: true });
  },

  /** Efface la copie de l'appareil (déconnexion). */
  async oublier() {
    this._etat = null; this._jeu = null;
    try { localStorage.removeItem(this.CLE_ETAT); localStorage.removeItem(this.CLE_SIGNATURE); } catch (err) { /* sans mémoire locale */ }
    try { if (window.caches) await window.caches.delete(this.COPIE); } catch (err) { /* rien à effacer */ }
  },

  /** Lecture directe d'une route du serveur : { ok, corps, type, etag } ou { ok: false, statut, panne }. */
  async _direct(route, delai) {
    const s = this._session();
    if (!s) return { ok: false, statut: 401, panne: false };
    const stop = delai ? new AbortController() : null;
    const minuterie = delai ? setTimeout(() => stop.abort(), delai) : 0;
    try {
      const r = await fetch(this._serveur() + route, { cache: 'no-cache', signal: stop ? stop.signal : undefined, headers: { Authorization: `Bearer ${s.jeton}` } });
      if (!r.ok) return { ok: false, statut: r.status, panne: r.status >= 500 || r.status === 429 };
      return { ok: true, corps: await r.arrayBuffer(), type: r.headers.get('Content-Type'), etag: r.headers.get('ETag') };
    } catch (err) {
      return { ok: false, statut: 0, panne: true };
    } finally { clearTimeout(minuterie); }
  },

  /** Un fichier seul : { fichier, copieDu, panne }. `fichier` null : à lire dans le dépôt. */
  async _un(route) {
    const copie = await this._copie(route);
    const d = await this._direct(route, copie ? this.DELAI : 0);
    if (d.ok) { await this._garder(route, d); return { fichier: d }; }
    if (d.panne && copie) return copie.absent ? { fichier: null, absent: true } : { fichier: copie, copieDu: copie.luLe };
    if (d.statut === 404) await this._noterAbsent(route);
    console.warn(`[AMGT4CEM] ${route} illisible dans R2 (${d.statut || 'serveur injoignable'}) : lecture du dépôt à la place.`);
    return { fichier: null, panne: d.panne, absent: d.statut === 404 };
  },

  /** Les cinq fichiers du shapefile, tous de la même origine : { fichiers: { ext: f } | null, copieDu, panne }. */
  async _chargerJeu() {
    const routes = this.EXT_SHP.map((e) => `/geometries/shapefile/polygones/${e}`);
    const copies = await Promise.all(routes.map((r) => this._copie(r)));
    const copieEntiere = copies.slice(0, 3).every((c) => c && c.lot === copies[0].lot);
    const lus = await Promise.all(routes.map((r) => this._direct(r, copieEntiere ? this.DELAI : 0)));
    const fichiers = {};
    if (lus.every((d, i) => d.ok || (i > 2 && d.statut === 404))) {
      const lot = `${Date.now()}-${Math.random().toString(36).slice(2, 8)}`;
      for (let i = 0; i < routes.length; i++) {
        if (lus[i].ok) { fichiers[this.EXT_SHP[i]] = lus[i]; await this._garder(routes[i], lus[i], lot); } else await this._jeter(routes[i]);
      }
      return { fichiers };
    }
    const panne = lus.some((d) => d.panne);
    if (panne && copieEntiere) {
      copies.forEach((c, i) => { if (c && c.lot === copies[0].lot) fichiers[this.EXT_SHP[i]] = c; });
      return { fichiers, copieDu: copies[0].luLe };
    }
    console.warn('[AMGT4CEM] Shapefile illisible dans R2 : lecture du dépôt à la place.');
    return { fichiers: null, panne };
  },

  /** Les lectures simultanées des cinq fichiers partagent le même chargement. */
  _lireJeu() {
    if (!this._jeu) {
      const p = this._chargerJeu();
      this._jeu = p;
      p.finally(() => setTimeout(() => { if (this._jeu === p) this._jeu = null; }, 3000));
    }
    return this._jeu;
  },

  _reponse(f) {
    const entetes = { 'Content-Type': f.type || 'application/octet-stream' };
    if (f.etag) entetes.ETag = f.etag;
    const r = new Response(f.corps.slice(0), { status: 200, headers: entetes });
    r.depuisR2 = true;
    return r;
  },

  /** Garde à l'avance sur l'appareil ce qui a changé dans R2, pour pouvoir l'afficher si le serveur ne répond plus. */
  async prechauffer() {
    const e = this._etat;
    if (!e || e.source !== 'r2' || !window.caches || !this._session()) return;
    const signature = JSON.stringify([e.couches, e.attributs, e.lieux, e.prochainP]);
    try { if (localStorage.getItem(this.CLE_SIGNATURE) === signature && await this._copie('/geometries/shapefile/polygones/shp')) return; } catch (err) { /* sans mémoire locale */ }
    const jeu = await this._lireJeu();
    let complet = !!jeu.fichiers && !jeu.copieDu;
    for (const route of ['/attributs/ditp-diov', '/attributs/plans-patrimoine', '/geometries/lieux', '/geometries/identifiants', '/etiquettes/reperes-planches', '/etiquettes/numeros-interstation', '/etiquettes/reperes-troncons']) {
      const d = await this._direct(route, 0);
      if (d.ok) await this._garder(route, d); else if (d.statut === 404) await this._noterAbsent(route); else complet = false;
    }
    if (complet) { try { localStorage.setItem(this.CLE_SIGNATURE, signature); } catch (err) { /* sans mémoire locale */ } }
  },

  /** Note que le serveur n'a pas répondu et affiche le bandeau. `copieDu` : date de la copie affichée ; sinon c'est le dépôt. */
  _signaler(copieDu) {
    if (copieDu) { if (!this.lecture.copie || copieDu < this.lecture.copie) this.lecture.copie = copieDu; } else this.lecture.depot = true;
    this._bandeau();
  },

  texteBandeau() {
    const { copie, depot } = this.lecture;
    if (!copie) return depot ? 'Réseau : le serveur ne répond pas. Affichage de la copie publique du site.' : '';
    const p = Object.fromEntries(new Intl.DateTimeFormat('en-GB', { timeZone: 'Europe/Brussels', day: '2-digit', month: '2-digit', hour: '2-digit', minute: '2-digit', hourCycle: 'h23' }).formatToParts(new Date(copie)).map((x) => [x.type, x.value]));
    return `Réseau : copie gardée sur cet appareil le ${p.day}/${p.month} à ${p.hour}:${p.minute}.${depot ? ' Une partie vient de la copie publique du site.' : ''}`;
  },

  _bandeau() {
    if (!document.body) return;
    let b = document.getElementById('amgt-lecture');
    if (!b) {
      b = document.createElement('div');
      b.id = 'amgt-lecture'; b.className = 'amgt-lecture'; b.setAttribute('role', 'status');
      const bouton = document.createElement('button');
      bouton.type = 'button'; bouton.textContent = 'Réessayer';
      bouton.addEventListener('click', () => location.reload());
      b.append(document.createElement('span'), bouton);
      document.body.append(b);
    }
    b.firstChild.textContent = this.texteBandeau();
  },

  /** Interrupteur de source (droit « plans »). */
  async changerSource(source) {
    const e = await AMGT4CEM_Auth.call('/geometries/source', { method: 'POST', body: { source } });
    this._etat = e;
    this._noter(e.source);
    return e;
  },

  _route(url) {
    for (const c of this.CARTE) {
      const m = c.motif.exec(url);
      if (m) return c.route(m);
    }
    return null;
  },

  /** Comme fetch(url, init), en lisant R2 quand la source est R2 ; copie de l'appareil si le serveur ne répond pas ; dépôt sinon. */
  async fetch(url, init) {
    const route = this.source() === 'r2' ? this._route(String(url).split('?')[0]) : null;
    if (route) {
      const m = /^\/geometries\/shapefile\/polygones\/([a-z]+)$/.exec(route);
      const lu = m ? await this._lireJeu() : await this._un(route);
      const fichier = m ? lu.fichiers && lu.fichiers[m[1]] : lu.fichier;
      if (fichier) {
        const r = this._reponse(fichier);
        if (lu.copieDu) { this._signaler(lu.copieDu); r.copieDu = lu.copieDu; }
        return r;
      }
      if (lu.panne) this._signaler(null);
    }
    return fetch(url, init);
  },

  /** Vrai si la source est R2 ET que les zones dessinées y ont été chargées (sinon elles restent lues et écrites dans le dépôt, par le relais). */
  lieuxDansR2() {
    return this.source() === 'r2' && !!(this._etat && this._etat.lieux);
  },

  /** Zones dessinées : { data, etag, r2 }. `etag` (version de départ pour ecrireLieux) n'existe que si la lecture vient de R2. */
  async lireLieux() {
    if (this.source() === 'r2' && !this._etat) await this.actualiser();
    const r = await this.fetch(`./data/lieux/lieux.json?t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Lecture des zones impossible (HTTP ${r.status}).`);
    return { data: await r.json(), etag: r.depuisR2 ? r.headers.get('ETag') : null, r2: !!r.depuisR2, copieDu: r.copieDu || null };
  },

  /** Écrit toutes les zones dans R2 (droit « plans ») ; `etagBase` = version lue. Refus 409 si quelqu'un a écrit entre-temps. Renvoie la nouvelle version (etag). */
  async ecrireLieux(lieux, etagBase) {
    const e = await AMGT4CEM_Auth.call('/geometries/lieux', { method: 'POST', body: { lieux, etagBase } });
    this._etat = e;
    return e.lieux && e.lieux.etag;
  },

  /** Contrôle zone par zone avant le passage ↓ (rien n'est écrit). Renvoie [{ cle, nom, ok, raison? }] dans l'ordre demandé. */
  async controler(couche, corps) {
    const r = await AMGT4CEM_Auth.call(`/geometries/shapefile/${couche}/controler`, { method: 'POST', body: corps });
    return r.resultats;
  },

  /** Lot C : applique des déplacements (zones vers shapefile, objets retirés vers les zones). `apercu: true` : contrôle seulement. */
  async appliquer(couche, corps) {
    try {
      return await AMGT4CEM_Auth.call(`/geometries/shapefile/${couche}/appliquer`, { method: 'POST', body: corps });
    } catch (err) {
      if (err.data && Array.isArray(err.data.erreurs)) err.message = `${err.message}\n${err.data.erreurs.slice(0, 8).join('\n')}`;
      throw err;
    }
  },

  /**
   * Étiquettes ou repères des plans (`nom` : 'reperes-planches', 'numeros-interstation', 'reperes-troncons') :
   * { data, etag, r2 }. R2 pour un compte connecté (ou sa copie sur l'appareil si le serveur ne répond pas) ; sinon, ou si
   * R2 n'a pas le fichier, le dépôt (`urlDepot`). `etag` (version de départ pour ecrireEtiquettes) vaut null quand la lecture vient du dépôt.
   */
  async lireEtiquettes(nom, urlDepot) {
    let absent = false; // le fichier n'est pas dans R2 : la copie publiée est alors la bonne
    if (this._session() && this._serveur()) {
      const lu = await this._un(`/etiquettes/${nom}`);
      if (lu.fichier) {
        if (lu.copieDu) this._signaler(lu.copieDu);
        return { data: JSON.parse(new TextDecoder().decode(lu.fichier.corps)), etag: lu.fichier.etag || null, r2: true };
      }
      if (lu.panne) this._signaler(null);
      absent = !!lu.absent;
    }
    const r = await fetch(urlDepot, { cache: 'no-cache' });
    if (!r.ok) throw new Error(`Lecture impossible (${urlDepot}, HTTP ${r.status}).`);
    return { data: await r.json(), etag: null, r2: false, absent };
  },

  /** Écrit des étiquettes dans R2 (droit « plans ») ; `corps` : { labels, etagBase } ou { features }. Renvoie la nouvelle version (etag). */
  async ecrireEtiquettes(nom, corps) {
    if (!this._session() || !this._serveur()) throw new Error('Enregistrement impossible : reconnectez-vous.');
    try {
      return (await AMGT4CEM_Auth.call(`/etiquettes/${nom}`, { method: 'POST', body: corps })).etag;
    } catch (err) {
      if (err.status === 404) err.message = 'Le serveur ne sait pas encore enregistrer les étiquettes (mise à jour du serveur de dépôt en attente).';
      throw err;
    }
  },

  /** Lecture JSON sans cache (comme les écrans Attributs et Intégrer au shapefile), source-aware. */
  async lireJson(url) {
    const r = await this.fetch(`${url}${url.includes('?') ? '&' : '?'}t=${Date.now()}`, { cache: 'no-store' });
    if (!r.ok) throw new Error(`Lecture impossible (${url}, HTTP ${r.status}).`);
    return r.json();
  },

  /**
   * Lot B : écrit des lignes d'attributs dans R2. `nom` : 'ditp-diov' ou 'plans-patrimoine' ; `changements` : [{ id, avant, apres }]
   * (voir AMGT4CEM_AttributsLogique.changement). Refus du serveur en cas de conflit : l'erreur porte la liste des lignes en cause.
   */
  async ecrireAttributs(nom, changements) {
    try {
      return await AMGT4CEM_Auth.call(`/attributs/${nom}/modifier`, { method: 'POST', body: { changements } });
    } catch (err) {
      if (err.status === 409 && err.data && Array.isArray(err.data.conflits)) {
        const liste = err.data.conflits.slice(0, 8).map((c) => `${c.id} : ${c.motif}.`).join('\n');
        err.message = `${err.message}\n${liste}`;
      }
      throw err;
    }
  },

  /** Supprime des entrées d'attributs sans contour dans le vrai shapefile (R2 seulement ; le serveur refuse si un contour existe encore). */
  async supprimerAttributs(nom, ids) {
    try {
      return await AMGT4CEM_Auth.call(`/attributs/${nom}/supprimer`, { method: 'POST', body: { ids } });
    } catch (err) {
      if (err.status === 409 && err.data && Array.isArray(err.data.conflits)) err.message = `${err.message}\n${err.data.conflits.slice(0, 8).map((c) => `${c.id} : ${c.motif}.`).join('\n')}`;
      throw err;
    }
  },
};
window.AMGT4CEM_Stockage = AMGT4CEM_Stockage;

// Au chargement, puis à chaque connexion ou déconnexion : on relit la source pour la prochaine lecture. Déconnexion : la copie
// de l'appareil est effacée. Quelques secondes après le chargement, on complète la copie sans gêner l'affichage.
if (typeof AMGT4CEM_Auth !== 'undefined' && AMGT4CEM_Auth.onChange) {
  AMGT4CEM_Auth.onChange(() => { if (AMGT4CEM_Auth.session()) AMGT4CEM_Stockage.actualiser(); else AMGT4CEM_Stockage.oublier(); });
}
setTimeout(async () => {
  if (!(await AMGT4CEM_Stockage.actualiser())) return;
  setTimeout(() => { AMGT4CEM_Stockage.prechauffer().catch((err) => console.warn('[AMGT4CEM] Copie sur l\'appareil :', err.message)); }, 4000);
}, 0);
