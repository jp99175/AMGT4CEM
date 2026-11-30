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

// Vignettes : petite image de la photo de couverture (sans annotations, avec son pivotement et son recadrage), calculée une fois par
// session puis gardée en mémoire (la liste peut être longue : on ne charge jamais les photos en taille réelle dans la liste).
const vignettes = new Map();
async function vignetteDe(entry) {
  const pieces = entry.pieces || [];
  const meta = pieces.find((m) => m.id === entry.couverture) || pieces[0];
  if (!meta) return null;
  const record = await AMGT4CEM_Annotate.Store.get(meta.id);
  if (!record) return null;
  const cle = `${meta.id}|${JSON.stringify(record.mep || null)}`;
  if (vignettes.has(cle)) return vignettes.get(cle);
  const base = record.mep && AMGT4CEM_Annotate.vue ? await AMGT4CEM_Annotate.vue(record.blob, record.mep, 160) : record.blob;
  const bmp = await createImageBitmap(base);
  const k = Math.min(1, 128 / Math.max(bmp.width, bmp.height));
  const c = document.createElement('canvas');
  c.width = Math.max(1, Math.round(bmp.width * k));
  c.height = Math.max(1, Math.round(bmp.height * k));
  c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
  if (bmp.close) bmp.close();
  const url = c.toDataURL('image/jpeg', 0.8);
  vignettes.set(cle, url);
  return url;
}

// Entrée envoyée dont les photos ne sont plus sur cet appareil : photo de couverture lue sur le serveur (même route que le pop-up de la carte).
const vignettesServeur = new Map();
async function vignetteServeur(entry) {
  if (!entry.reference || !AMGT4CEM_Auth.session()) return null;
  const cle = `${entry.reference}@${entry.version || 1}`;
  if (!vignettesServeur.has(cle)) {
    vignettesServeur.set(cle, AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(entry.reference)}/couverture?v=${entry.version || 1}`, { blob: true })
      .then((b) => URL.createObjectURL(b)).catch(() => { vignettesServeur.delete(cle); return null; }));
  }
  return vignettesServeur.get(cle);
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

  async render() {
    const rows = await this._entries();
    const ids = new Set(rows.map((r) => r.id));
    for (const id of Array.from(this.selected)) if (!ids.has(id)) this.selected.delete(id);
    const selectable = this.kind !== 'envoye';
    const el = this.el;
    el.textContent = '';

    const back = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--small', text: '← Menu' });
    back.addEventListener('click', () => this.ctx.back());
    el.append(h('div', { class: 'sig4cem-list__top' }, back, h('h2', { text: `${TITRES[this.kind]} (${rows.length})` })));
    if (this.notice) el.append(h('p', { class: 'sig4cem-notice', text: this.notice }));

    if (this.kind === 'envoye') el.append(this._filterBar());

    if (selectable && rows.length) el.append(this._toolbar(rows));
    if (!rows.length) el.append(h('p', { class: 'sig4cem-note', text: VIDES[this.kind] }));
    const list = h('ul', { class: 'sig4cem-list' });
    for (const entry of rows) list.append(this._row(entry, selectable));
    el.append(list);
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

  _row(entry, selectable) {
    const photos = (entry.pieces || []).length;
    const envoyee = entry.statut === S.ENVOYE && !!entry.reference;
    // Entrée envoyée : le statut de traitement (lu sur le serveur) remplace le nombre de photos.
    const meta = [entry.titre ? ((NS.Depot.type(entry.type) || {}).fr || entry.label) : '', entry.dateObservation, entry.lieu, !envoyee && photos ? `${photos} photo${photos > 1 ? 's' : ''}` : ''].filter(Boolean).join(' · ');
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
    if (envoyee) {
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
      metaEl, ident, status);
    const body = h('div', { class: 'sig4cem-row__body' }, titleEl, rest);
    const li = h('li', { class: 'sig4cem-listrow' });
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
      // Entrée envoyée : le titre est sur la ligne du triangle, le reste en dessous.
      const details = h('details', { class: 'sig4cem-listrow__details' }, h('summary', {}, vign, titleEl, rest));
      const dl = h('dl', { class: 'sig4cem-dl' });
      const add = (k, v) => { if (v) dl.append(h('dt', { text: k }), h('dd', { text: v })); };
      const D = NS.Depot;
      add('Envoyée le', fmtDate(entry.envoyeLe));
      add('Demandeur', entry.demandeur);
      add('Référence du demandeur', entry.referenceDemandeur);
      add('Description', entry.description);
      add('Rédacteur', entry.redacteur);
      add('Contributeurs', (entry.contributeurs || []).join(', '));
      details.append(dl);
      // Barre d'actions identique à celle du pop-up de la carte : Modifier | PDF | ⋮ (suppression du système puis de cet appareil).
      const actions = entry.reference ? AMGT4CEM_BarreActions.creer({
        reference: entry.reference, version: entry.version, titre: entry.titre || entry.label || 'Entrée', redacteur: entry.redacteur,
        statut: () => entry._statutTraitement, onStatut: async () => { statutsCache = null; await this.render(); },
        modifier: this.ctx.revise ? { onClick: () => this.ctx.revise(entry.reference) } : null,
        onSupprime: async () => { await SIG.Entries.remove(entry.id); await this.render(); },
      }) : null;
      // Photos et commentaires : chargés à la première ouverture.
      const gallery = h('div', { class: 'sig4cem-gallery' });
      details.append(gallery);
      let loaded = false;
      details.addEventListener('toggle', async () => {
        if (!details.open || loaded) return;
        loaded = true;
        // Fiche complète lue sur le serveur ; sans réseau : résumé et photos de cet appareil.
        if (entry.reference && AMGT4CEM_Auth.session()) {
          try {
            const fiche = await SIG.Fiche.afficher(entry.reference);
            dl.remove();
            gallery.remove();
            details.insertBefore(fiche, actions);
            return;
          } catch (err) { console.warn('[SIG4CEM] Fiche non lue, affichage local :', err); }
        }
        if (!(entry.pieces || []).length) return;
        for (const [i, meta] of entry.pieces.entries()) {
          try {
            const rec = await AMGT4CEM_Annotate.Store.get(meta.id);
            if (!rec) continue;
            const vueBlob = rec.mep && AMGT4CEM_Annotate && AMGT4CEM_Annotate.vue ? await AMGT4CEM_Annotate.vue(rec.blob, rec.mep, 400) : rec.blob;
            const thumb = h('span', { class: 'sig4cem-photo' }, h('img', { src: URL.createObjectURL(vueBlob), alt: `Photo ${i + 1}` }));
            if (rec.annot) thumb.append(h('img', { class: 'sig4cem-photo__overlay', src: URL.createObjectURL(rec.annot), alt: '' }));
            gallery.append(h('div', { class: 'sig4cem-photo-card' }, thumb,
              h('div', { class: 'sig4cem-photo-card__side' }, h('p', { class: 'sig4cem-photo__text', text: meta.commentaire || '' }))));
          } catch (err) { console.warn('[SIG4CEM] Photo non affichée :', err); }
        }
      });
      if (actions) details.append(actions);
      li.append(details);
    }
    return li;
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
