/**
 * Photos vues comme l'utilisateur les a mises en page (rotation, cadre de l'éditeur : src/annotate/layout.js),
 * et vignettes carrées de couverture avec leur cadrage (décisions du 01.12.2026).
 *
 * - Les photos sont toujours montrées entières (formulaire, fiche de consultation, rapport PDF).
 * - La vignette des listes et du pop-up de la carte reste carrée ; l'utilisateur choisit la partie montrée
 *   (« cadrage » : position du carré le long du grand côté, 0 = haut ou gauche, 0,5 = centre, 1 = bas ou droite).
 *   Le cadrage est rangé dans l'entrée (`couvertureCadrage`) ; il revient au centre quand la couverture change.
 * - Photos lues sur le serveur : la route /couverture renvoie la mise en page et le cadrage dans les en-têtes
 *   X-Mep et X-Cadrage (Worker de dépôt) ; sans ces en-têtes (Worker pas encore à jour), vignette centrée sans rotation.
 */
(function () {
const A = () => window.AMGT4CEM_Annotate || {};

let _layout = null;
/** Charge src/annotate/layout.js s'il manque (la page Carte ne le charge pas d'office). */
function assurerLayout() {
  if (A().Layout) return Promise.resolve(A().Layout);
  if (!_layout) {
    _layout = new Promise((ok) => {
      const s = document.createElement('script');
      s.src = './src/annotate/layout.js';
      s.onload = () => ok(A().Layout || null);
      s.onerror = () => { _layout = null; ok(null); };
      document.head.append(s);
    });
  }
  return _layout;
}

/** Image (canvas) de la photo vue à travers sa mise en page, grand côté limité à `cote` px. */
async function canvasVue(blob, mep, cote) {
  const bmp = await createImageBitmap(blob);
  const c = document.createElement('canvas');
  const ctx = c.getContext('2d');
  const L = mep ? await assurerLayout() : null;
  if (mep && L) {
    const { u, ow, oh } = L.tailleVue(mep, bmp.width, bmp.height, cote);
    c.width = ow; c.height = oh;
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, ow, oh);
    ctx.save();
    L.appliquerMep(ctx, mep, u, bmp.width, bmp.height);
    ctx.drawImage(bmp, 0, 0, u, u * bmp.height / bmp.width);
    ctx.restore();
  } else {
    const k = Math.min(1, cote / Math.max(bmp.width, bmp.height));
    c.width = Math.max(1, Math.round(bmp.width * k));
    c.height = Math.max(1, Math.round(bmp.height * k));
    ctx.drawImage(bmp, 0, 0, c.width, c.height);
  }
  if (bmp.close) bmp.close();
  return c;
}

const versBlob = (c, q) => new Promise((ok) => c.toBlob(ok, 'image/jpeg', q || 0.88));

const borne = (v) => (typeof v === 'number' && Number.isFinite(v) ? Math.min(1, Math.max(0, v)) : 0.5);

/** Carré de côté `cote` px pris dans l'image `src` (canvas ou bitmap) à la position `cadrage`. */
function carreDe(src, cadrage, cote) {
  const w = src.width, h = src.height, s = Math.min(w, h);
  const t = borne(cadrage);
  const sx = w > h ? (w - s) * t : 0;
  const sy = h > w ? (h - s) * t : 0;
  const c = document.createElement('canvas');
  c.width = cote; c.height = cote;
  c.getContext('2d').drawImage(src, sx, sy, s, s, 0, 0, cote, cote);
  return c.toDataURL('image/jpeg', 0.82);
}

const PV = (window.AMGT4CEM_PhotosVue = {
  borne,
  assurerLayout,

  /** Photo vue à travers sa mise en page (Blob JPEG). Sans mise en page : la photo telle quelle. */
  async vue(blob, mep, cote) {
    if (!mep) return blob;
    return versBlob(await canvasVue(blob, mep, cote || 1400));
  },

  /** Vignette carrée (data URL) : photo mise en page puis carré au cadrage choisi. */
  async carree(blob, mep, cadrage, cote) {
    const c = await canvasVue(blob, mep, Math.max(320, (cote || 128) * 3));
    return carreDe(c, cadrage, cote || 128);
  },

  /** Vignette de couverture d'une entrée lue sur le serveur (une fois par session et par version). */
  _serveur: new Map(),
  couvertureServeur(reference, version, cote) {
    const cle = `${reference}@${version || 1}`;
    if (!this._serveur.has(cle)) {
      const p = AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/couverture?v=${version || 1}`, { reponse: true })
        .then(async (r) => {
          let mep = null, cadrage = 0.5;
          try { const m = r.headers.get('X-Mep'); if (m) mep = JSON.parse(decodeURIComponent(m)); } catch (err) { mep = null; }
          const c = r.headers.get('X-Cadrage');
          if (c != null && c !== '') cadrage = Number(c);
          return this.carree(await r.blob(), mep, cadrage, cote || 128);
        });
      p.catch(() => this._serveur.delete(cle));
      this._serveur.set(cle, p);
    }
    return this._serveur.get(cle);
  },

  /**
   * Fenêtre « Cadrer la vignette » : la photo entière (mise en page appliquée), un carré qu'on fait glisser le long
   * du grand côté. @returns {Promise<number|null>} le cadrage choisi, ou null si l'on annule.
   */
  async cadrer(blob, mep, cadrage) {
    const c = await canvasVue(blob, mep, 1200);
    const url = c.toDataURL('image/jpeg', 0.85);
    const w = c.width, h = c.height, s = Math.min(w, h);
    const sens = w > h ? 'x' : h > w ? 'y' : null;
    let t = borne(cadrage);
    return new Promise((fin) => {
      const fond = document.createElement('div');
      fond.className = 'amgt-cadrage';
      fond.setAttribute('role', 'dialog');
      fond.setAttribute('aria-modal', 'true');
      fond.setAttribute('aria-label', 'Cadrer la vignette');
      fond.innerHTML = `<div class="amgt-cadrage__boite">
        <p class="amgt-cadrage__titre">Cadrer la vignette</p>
        <div class="amgt-cadrage__zone"><img class="amgt-cadrage__img" alt="Photo de couverture" src="${url}">
          <div class="amgt-cadrage__voile amgt-cadrage__voile--a"></div><div class="amgt-cadrage__voile amgt-cadrage__voile--b"></div>
          <div class="amgt-cadrage__carre"></div></div>
        <p class="amgt-cadrage__aide">${sens ? 'Faites glisser le carré.' : 'Photo carrée : la vignette la montre en entier.'}</p>
        <div class="amgt-cadrage__boutons"><button type="button" class="sig4cem-btn" data-r="annuler">Annuler</button>
          <button type="button" class="sig4cem-btn sig4cem-btn--primary" data-r="valider">Valider</button></div></div>`;
      document.body.append(fond);
      const zone = fond.querySelector('.amgt-cadrage__zone');
      const img = fond.querySelector('.amgt-cadrage__img');
      const carre = fond.querySelector('.amgt-cadrage__carre');
      const va = fond.querySelector('.amgt-cadrage__voile--a');
      const vb = fond.querySelector('.amgt-cadrage__voile--b');
      const placer = () => {
        const L = img.clientWidth, H = img.clientHeight;
        const k = L / w, cote = s * k;
        const off = sens === 'x' ? (L - cote) * t : sens === 'y' ? (H - cote) * t : 0;
        Object.assign(carre.style, sens === 'x' ? { left: `${off}px`, top: '0', width: `${cote}px`, height: `${cote}px` } : { left: '0', top: `${off}px`, width: `${cote}px`, height: `${cote}px` });
        if (sens === 'x') {
          Object.assign(va.style, { left: '0', top: '0', width: `${off}px`, height: '100%' });
          Object.assign(vb.style, { left: `${off + cote}px`, top: '0', width: `${Math.max(0, L - off - cote)}px`, height: '100%' });
        } else {
          Object.assign(va.style, { left: '0', top: '0', width: '100%', height: `${off}px` });
          Object.assign(vb.style, { left: '0', top: `${off + cote}px`, width: '100%', height: `${Math.max(0, H - off - cote)}px` });
        }
      };
      img.onload = placer;
      if (img.complete) placer();
      window.addEventListener('resize', placer);
      let depart = null;
      zone.addEventListener('pointerdown', (e) => {
        if (!sens) return;
        e.preventDefault();
        zone.setPointerCapture(e.pointerId);
        depart = { p: sens === 'x' ? e.clientX : e.clientY, t };
      });
      zone.addEventListener('pointermove', (e) => {
        if (!depart) return;
        const L = img.clientWidth, H = img.clientHeight, cote = s * (L / w);
        const libre = (sens === 'x' ? L : H) - cote;
        if (libre <= 0) return;
        t = borne(depart.t + ((sens === 'x' ? e.clientX : e.clientY) - depart.p) / libre);
        placer();
      });
      const lacher = () => { depart = null; };
      zone.addEventListener('pointerup', lacher);
      zone.addEventListener('pointercancel', lacher);
      const fermer = (v) => {
        window.removeEventListener('resize', placer);
        document.removeEventListener('keydown', clavier);
        fond.remove();
        fin(v);
      };
      const clavier = (e) => {
        if (e.key === 'Escape') fermer(null);
        if (sens && ['ArrowLeft', 'ArrowRight', 'ArrowUp', 'ArrowDown'].includes(e.key)) {
          t = borne(t + (['ArrowLeft', 'ArrowUp'].includes(e.key) ? -0.05 : 0.05));
          placer();
          e.preventDefault();
        }
      };
      document.addEventListener('keydown', clavier);
      fond.querySelector('[data-r="annuler"]').addEventListener('click', () => fermer(null));
      fond.querySelector('[data-r="valider"]').addEventListener('click', () => fermer(Math.round(t * 1000) / 1000));
    });
  },
});
void PV;
})();
