/**
 * Listes « Mes entrées » de SIG4CEM : brouillons, envois en cours, dernières entrées.
 *
 *  - Draft : entrées enregistrées en local, envoi pas demandé. Cases à cocher ; « Envoyer la sélection »,
 *    « Supprimer la sélection » ; un toucher sur l'entrée la rouvre dans le formulaire.
 *  - Téléversement en cours : envoi demandé mais pas reçu (en attente ou en erreur, avec le message d'erreur).
 *    Cases à cocher ; « Relancer l'envoi », « Repasser en brouillon », « Supprimer ».
 *  - Mes dernières entrées : entrées reçues par le serveur (avec leur référence), filtrées par date d'envoi :
 *    7 jours, 1 mois ou entre deux dates. Lecture seule : modifier une entrée envoyée (révision) reste à faire.
 *
 * SIG4CEM.List.open({ kind: 'draft'|'file'|'envoye', back(), edit(entry), send(id) -> message })
 */
(function () {
/** « 2026-11-27 » → « 27.11.2026 » (affichage seulement) ; autre forme : telle quelle. */
const jjmmaaaa = (v) => { const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v || ''); return m ? `${m[3]}.${m[2]}.${m[1]}` : v; };
const SIG = (window.SIG4CEM = window.SIG4CEM || {});
const NS = (window.AMGT4CEM_Signalements = window.AMGT4CEM_Signalements || {});
const h = SIG.h;
const S = SIG.STATUT;

const TITRES = { draft: 'Draft', file: 'Téléversement en cours', envoye: 'Mes dernières entrées' };
const VIDES = {
  draft: 'Aucun brouillon en local.',
  file: "Aucun envoi en cours : tout ce qui a été demandé est arrivé sur le serveur.",
  envoye: 'Aucune entrée envoyée sur cette période.',
};

/** « 10.10.2026 » */
function fmtDay(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

/** « v0.06 du 10.10.2026 » (la référence est en tête du titre, une fois attribuée par le serveur). */
function idLine(entry) {
  const v = `v0.${String(entry.version || 1).padStart(2, '0')}`;
  const day = fmtDay(entry.modifieLe || entry.envoyeLe || entry.creeLe);
  return [v, day ? `du ${day}` : ''].filter(Boolean).join(' ');
}

// Vignettes : carré de la photo de couverture (sans annotations, avec son pivotement, son recadrage et le cadrage choisi pour la
// vignette, src/photosVue.js), calculé une fois par session puis gardé en mémoire.
const vignettes = new Map();
async function vignetteDe(entry) {
  const pieces = entry.pieces || [];
  const meta = pieces.find((m) => m.id === entry.couverture) || pieces[0];
  if (!meta) return null;
  const record = await AMGT4CEM_Annotate.Store.get(meta.id);
  if (!record) return null;
  const cle = `${meta.id}|${JSON.stringify(record.mep || null)}|${entry.couvertureCadrage}`;
  if (vignettes.has(cle)) return vignettes.get(cle);
  const url = await AMGT4CEM_PhotosVue.carree(record.blob, record.mep || null, entry.couvertureCadrage, 128);
  vignettes.set(cle, url);
  return url;
}

// Entrée envoyée dont les photos ne sont plus sur cet appareil : photo de couverture lue sur le serveur (même route que le pop-up de la carte).
async function vignetteServeur(entry) {
  if (!entry.reference || !AMGT4CEM_Auth.session()) return null;
  return AMGT4CEM_PhotosVue.couvertureServeur(entry.reference, entry.version, 128).catch(() => null);
}

SIG.vignetteServeur = vignetteServeur; // aussi utilisée par la liste « Toutes les entrées » (all.js)

/** Statuts de traitement des entrées, lus sur le serveur (index) et gardés 20 s : référence -> { statut, motif, le, par }. null sans connexion. */
let statutsCache = null;
async function statutsServeur() {
  if (statutsCache && Date.now() - statutsCache.t < 20000) return statutsCache.p;
  const p = (async () => {
    if (!AMGT4CEM_Auth.session()) return null;
    try {
      const r = await AMGT4CEM_Auth.call('/signalements');
      return new Map((r.signalements || []).map((e) => [e.reference, e.traitement || null]));
    } catch (err) { return null; }
  })();
  statutsCache = { t: Date.now(), p };
  return p;
}
SIG.statutsServeur = statutsServeur;

function fmtDate(iso) {
  if (!iso) return '';
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? String(iso).slice(0, 16).replace('T', ' ') : d.toLocaleString('fr-BE', { dateStyle: 'short', timeStyle: 'short' });
}

SIG.List = {
  el: null,
  kind: null,
  ctx: null,
  selected: new Set(),
  filter: { mode: '7j', from: '', to: '' },
  notice: '',
  busy: false,

  open(ctx) {
    this.ctx = ctx;
    this.kind = ctx.kind;
    this.selected = new Set();
    this.notice = ctx.notice || '';
    if (!this.el) {
      this.el = h('section', { class: 'sig4cem-screen sig4cem-screen--list sig4cem-hidden' });
      document.getElementById('sig4cem-root').append(this.el);
    }
    this.el.classList.remove('sig4cem-hidden');
    return this.render();
  },

  close() {
    if (this.el) this.el.classList.add('sig4cem-hidden');
  },

  /** Entrées de la liste courante, les plus récentes d'abord. */
  async _entries() {
    const all = await SIG.Entries.all();
    let rows;
    if (this.kind === 'draft') rows = all.filter((e) => e.statut === S.DRAFT);
    else if (this.kind === 'file') rows = all.filter((e) => e.statut === S.FILE || e.statut === S.ERREUR);
    else rows = all.filter((e) => e.statut === S.ENVOYE);
    if (this.kind === 'envoye') {
      const f = this.filter;
      const now = Date.now();
      let from = null;
      let to = null;
      if (f.mode === '7j') from = now - 7 * 864e5;
      else if (f.mode === '1m') from = now - 31 * 864e5;
      else {
        if (f.from) from = new Date(`${f.from}T00:00:00`).getTime();
        if (f.to) to = new Date(`${f.to}T23:59:59`).getTime();
      }
      rows = rows.filter((e) => {
        const t = new Date(e.envoyeLe || e.creeLe).getTime();
        return (from === null || t >= from) && (to === null || t <= to);
      });
    }
    const stamp = (e) => (e.envoyeLe || e.creeLe || '');
    return rows.sort((a, b) => stamp(b).localeCompare(stamp(a)));
  },

  /** Rouvre la fiche de consultation d'une entrée de la liste affichée (retour après « Annuler les modifications »). */
  ouvrirFiche(reference) {
    const f = this._fiches && this._fiches.get(reference);
    if (f) f();
  },

  async render() {
    this._fiches = new Map();
    let rows = await this._entries();
    // « Mes dernières entrées » : une entrée envoyée absente de la liste du serveur y a été supprimée ; elle passe dans la
    // corbeille (décision du 02.12.2026). Sans connexion ou sans réponse du serveur, on ne sait pas : rien ne bouge.
    let corbeille = [];
    if (this.kind === 'envoye') {
      const m = await Promise.race([statutsServeur(), new Promise((ok) => setTimeout(() => ok(null), 5000))]);
      if (m) {
        // Toute la corbeille, quelle que soit la période choisie ; la liste n'en garde aucune.
        corbeille = (await SIG.Entries.all()).filter((e) => e.statut === S.ENVOYE && e.reference && !m.has(e.reference));
        rows = rows.filter((e) => !(e.reference && !m.has(e.reference)));
      }
    }
    const ids = new Set(rows.map((r) => r.id));
    for (const id of Array.from(this.selected)) if (!ids.has(id)) this.selected.delete(id);
    const selectable = this.kind !== 'envoye';
    const el = this.el;
    el.textContent = '';

    // Bandeau de la charte : « Saisie › Mes dernières entrées (12) » ; « Saisie » ramène au menu.
    el.append(SIG.bandeau(`${TITRES[this.kind]} (${rows.length})`));
    if (this.notice) el.append(h('p', { class: 'sig4cem-notice', text: this.notice }));

    if (this.kind === 'envoye') el.append(this._filterBar());

    if (selectable && rows.length) el.append(this._toolbar(rows));
    if (!rows.length) el.append(h('p', { class: 'sig4cem-note', text: VIDES[this.kind] }));
    const list = h('ul', { class: 'sig4cem-list' });
    for (const entry of rows) list.append(this._row(entry, selectable));
    el.append(list);
    if (corbeille.length) el.append(this._corbeille(corbeille));
    if (this.kind === 'envoye') {
      el.append(h('p', { class: 'sig4cem-note', text: "Une entrée déjà envoyée ne se modifie pas ici : les révisions d'une entrée envoyée restent à faire." }));
    }
  },

  _filterBar() {
    const f = this.filter;
    const mode = h('select', { 'aria-label': 'Période' },
      new Option('7 derniers jours', '7j'), new Option('1 mois', '1m'), new Option('Entre deux dates', 'periode'));
    mode.value = f.mode;
    const from = h('input', { type: 'date', 'aria-label': 'Du', value: f.from });
    const to = h('input', { type: 'date', 'aria-label': 'Au', value: f.to });
    const dates = h('span', { class: `sig4cem-filter__dates${f.mode === 'periode' ? '' : ' sig4cem-hidden'}` }, 'du ', from, ' au ', to);
    mode.addEventListener('change', () => { f.mode = mode.value; this.render(); });
    from.addEventListener('change', () => { f.from = from.value; this.render(); });
    to.addEventListener('change', () => { f.to = to.value; this.render(); });
    return h('div', { class: 'sig4cem-filter' }, mode, dates);
  },

  _toolbar(rows) {
    const all = h('input', { type: 'checkbox', id: 'sig4cem-list-all', 'aria-label': 'Tout sélectionner' });
    all.checked = rows.length > 0 && rows.every((r) => this.selected.has(r.id));
    all.addEventListener('change', () => {
      if (all.checked) rows.forEach((r) => this.selected.add(r.id)); else this.selected.clear();
      this.render();
    });
    const n = this.selected.size;
    const btn = (text, onClick, primary) => {
      const b = h('button', { type: 'button', class: `sig4cem-btn sig4cem-btn--small${primary ? ' sig4cem-btn--primary' : ''}` });
      b.textContent = text;
      if (text.startsWith('🗑 ')) b.innerHTML = `<span class="annotate-ic annotate-ic--poubelle" aria-hidden="true"></span> ${text.slice(3)}`; // icône poubelle à la place de l'émoji
      b.disabled = n === 0 || this.busy;
      b.addEventListener('click', onClick);
      return b;
    };
    const actions = this.kind === 'draft'
      ? [btn('⬆ Envoyer la sélection', () => this._send(), true), btn('🗑 Supprimer', () => this._delete())]
      : [btn("↻ Relancer l'envoi", () => this._send(), true), btn('↩ Repasser en brouillon', () => this._toDraft()), btn('🗑 Supprimer', () => this._delete())];
    return h('div', { class: 'sig4cem-list__toolbar' },
      h('label', { class: 'sig4cem-check' }, all, ` Tout (${n} sélectionnée${n > 1 ? 's' : ''})`),
      h('div', { class: 'sig4cem-list__actions' }, ...actions));
  },

  _row(entry, selectable, supprimee) {
    const photos = (entry.pieces || []).length;
    const envoyee = entry.statut === S.ENVOYE && !!entry.reference;
    // Entrée envoyée : le statut de traitement (lu sur le serveur) remplace le nombre de photos.
    const meta = [entry.titre ? ((NS.Depot.type(entry.type) || {}).fr || entry.label) : '', jjmmaaaa(entry.dateObservation), entry.lieu, !envoyee && photos ? `${photos} photo${photos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
    const status = entry.statut === S.ERREUR
      ? h('span', { class: 'sig4cem-row__status sig4cem-row__status--erreur', text: `Envoi en erreur : ${entry.erreur || 'cause inconnue'}` })
      : entry.statut === S.FILE
        ? h('span', { class: 'sig4cem-row__status', text: "Envoi demandé, en attente" })
        : null;
    const ident = h('span', { class: `sig4cem-row__status${entry.statut === S.ENVOYE ? ' sig4cem-row__status--ok' : ''}`, text: idLine(entry) });
    const title = entry.titre || entry.label || 'Entrée'; // anciennes entrées : pas de titre, le type et le domaine en tiennent lieu
    // 2e ligne : NATURE – DOMAINE TECHNIQUE, en gras et majuscules (le domaine manque pour certains types).
    const D0 = NS.Depot;
    const typeDef = D0.type(entry.type);
    const natureFr = (typeDef && typeDef.fr) || (D0.nature(entry.nature) || {}).fr; // type (Avarie, Constat…), à défaut la nature
    const domaineFr = entry.domaine ? (D0.domaine(entry.domaine) || {}).fr : '';
    const nd = natureFr ? `(${natureFr.toLocaleUpperCase('fr-BE')}${domaineFr ? ` – ${domaineFr}` : ''})` : (domaineFr ? `(${domaineFr})` : '');
    const titleEl = h('strong', { class: 'sig4cem-row__title', text: entry.reference ? `${entry.reference} : ${title}` : title });
    const vign = h('div', { class: `sig4cem-row__vign${(entry.pieces || []).length ? '' : ' sig4cem-row__vign--vide'}`, text: (entry.pieces || []).length ? '' : 'sans photo' });
    if ((entry.pieces || []).length) {
      vignetteDe(entry).then((url) => url || vignetteServeur(entry)).then((url) => { if (url) { vign.style.backgroundImage = `url(${url})`; } }).catch((err) => console.warn('[SIG4CEM] Vignette non calculée :', err));
    }
    const metaEl = h('span', { class: 'sig4cem-row__meta', text: meta });
    if (envoyee && !supprimee) {
      statutsServeur().then((m) => {
        const tr = m && m.get(entry.reference);
        const code = (tr && tr.statut) || 'NOUVEAU';
        const fr = ((NS.Depot.vocab && NS.Depot.vocab.statuts || []).find((x) => x.code === code) || {}).fr;
        if (m && fr) metaEl.textContent = [meta, fr].filter(Boolean).join(' · ');
        entry._statutTraitement = code;
      }).catch(() => {});
    }
    const rest = h('div', { class: 'sig4cem-row__rest' },
      nd ? h('span', { class: 'sig4cem-row__nd', text: nd }) : null,
      metaEl, ident, status,
      supprimee ? h('span', { class: 'sig4cem-row__supprimee', text: 'Supprimée du serveur' }) : null);
    const body = h('div', { class: 'sig4cem-row__body' }, titleEl, rest);
    const li = h('li', { class: `sig4cem-listrow${supprimee ? ' sig4cem-listrow--supprimee' : ''}` });
    if (selectable) {
      const cb = h('input', { type: 'checkbox', 'aria-label': `Sélectionner ${title}` });
      cb.checked = this.selected.has(entry.id);
      cb.addEventListener('change', () => {
        if (cb.checked) this.selected.add(entry.id); else this.selected.delete(entry.id);
        this.render();
      });
      const open = h('button', { type: 'button', class: 'sig4cem-listrow__open', title: 'Ouvrir pour modifier' }, body);
      open.addEventListener('click', () => this.ctx.edit(entry));
      li.append(cb, vign, open);
    } else {
      // Entrée envoyée : un toucher ouvre la fiche complète (src/ficheConsultation.js), par-dessus la liste.
      // Sans réseau, la fiche montre ce que cet appareil a gardé de l'entrée (résumé et photos).
      const ouvrir = h('button', { type: 'button', class: 'sig4cem-listrow__fiche', 'aria-label': `Ouvrir la fiche ${entry.reference || title}` }, vign, body);
      ouvrir.insertAdjacentHTML('beforeend', `<span class="sig4cem-listrow__chevron" aria-hidden="true">${AMGT4CEM_Icones.svg('chevronDroite', { taille: 22, trait: 1.4 })}</span>`);
      const ouvrirFiche = () => {
        if (!entry.reference) return;
        AMGT4CEM_FicheConsultation.ouvrir({
          reference: entry.reference,
          resume: { ...entry, _statutTraitement: entry._statutTraitement },
          local: () => SIG.Entries.get(entry.id),
          supprimee: !!supprimee,
          modifier: !supprimee && this.ctx.revise ? { onClick: () => AMGT4CEM_FicheConsultation.fermer(() => this.ctx.revise(entry.reference)) } : null,
          // Bandeau de la fiche : « Saisie › Mes dernières entrées › 2026-0002 ».
          fil: { onglet: 'signal', racine: { nom: 'Saisie', aller: () => AMGT4CEM_FicheConsultation.fermer(() => this.ctx.back()) },
            chemin: [{ nom: TITRES[this.kind], aller: () => AMGT4CEM_FicheConsultation.fermer() }] },
          onStatut: async () => { statutsCache = null; await this.render(); },
          onSupprime: async () => { await SIG.Entries.remove(entry.id); await this.render(); },
        });
      };
      ouvrir.addEventListener('click', ouvrirFiche);
      if (entry.reference && !supprimee) this._fiches.set(entry.reference, ouvrirFiche);
      li.append(ouvrir);
    }
    return li;
  },

  /** Cadre « Corbeille (n) », replié : entrées supprimées du serveur, grisées ; « Vider la corbeille » efface leurs copies locales. */
  _corbeille(entrees) {
    const corps = h('div', { class: 'amgt-cadre__deploye', hidden: '' });
    const liste = h('ul', { class: 'sig4cem-list sig4cem-list--corbeille' });
    for (const e of entrees) liste.append(this._row(e, false, true));
    const vider = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-corbeille__vider', text: 'Vider la corbeille' });
    vider.addEventListener('click', async () => {
      const n = entrees.length;
      if (!confirm(`Effacer de cet appareil ${n > 1 ? `les ${n} entrées supprimées du serveur` : "l'entrée supprimée du serveur"} et leurs photos ? Le serveur n'est pas touché.`)) return;
      for (const e of entrees) await SIG.Entries.remove(e.id);
      this.notice = `Corbeille vidée (${n} entrée${n > 1 ? 's' : ''}).`;
      await this.render();
    });
    corps.append(liste, vider);
    const tete = h('button', { type: 'button', class: 'amgt-cadre__titre amgt-cadre__titre--bouton', 'aria-expanded': 'false' });
    tete.innerHTML = '<span class="amgt-cadre__ic" aria-hidden="true"><span class="annotate-ic annotate-ic--poubelle sig4cem-corbeille__ic"></span></span>';
    const chev = h('span', { class: 'amgt-cadre__chevron', 'aria-hidden': 'true' });
    chev.innerHTML = AMGT4CEM_Icones.svg('chevronDroite');
    tete.append(h('span', { class: 'amgt-cadre__nom', text: `Corbeille (${entrees.length})` }), chev);
    tete.addEventListener('click', () => {
      const ouvert = corps.hidden;
      corps.hidden = !ouvert;
      tete.setAttribute('aria-expanded', String(ouvert));
    });
    return h('section', { class: 'amgt-cadre amgt-cadre--deployable sig4cem-corbeille' }, tete, corps);
  },

  async _toDraft() {
    for (const id of this.selected) await SIG.Entries.update(id, { statut: S.DRAFT, erreur: null, lotOuvert: false });
    this.notice = `${this.selected.size} entrée(s) repassée(s) en brouillon.`;
    this.selected.clear();
    await this.render();
  },

  async _delete() {
    const n = this.selected.size;
    if (!confirm(`Supprimer ${n} entrée(s) et leurs photos de cet appareil ? Cette suppression est définitive.`)) return;
    for (const id of this.selected) await SIG.Entries.remove(id);
    this.notice = `${n} entrée(s) supprimée(s).`;
    this.selected.clear();
    await this.render();
  },

  /** Envoie la sélection, une entrée à la fois, et affiche le résultat. */
  async _send() {
    const ids = Array.from(this.selected);
    this.busy = true;
    let ok = 0;
    const errors = [];
    for (const [i, id] of ids.entries()) {
      this.notice = `Envoi ${i + 1}/${ids.length}…`;
      await this.render();
      await SIG.Entries.update(id, { statut: S.FILE, lotOuvert: true });
      const message = await this.ctx.send(id);
      const after = await SIG.Entries.get(id);
      if (after && after.statut === S.ENVOYE) ok += 1; else errors.push(message);
    }
    this.busy = false;
    this.selected.clear();
    this.notice = `${ok} entrée(s) envoyée(s) sur ${ids.length}.${errors.length ? ` ${errors[0]}` : ''}`;
    await this.render();
  },
};
})();
