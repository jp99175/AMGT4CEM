/**
 * « Toutes les entrées » de SIG4CEM : les entrées actives du système (index du serveur de dépôt), lecture seule,
 * visibles par tous les agents connectés. Une rubrique par formulaire (pour l'instant : Signalement/demande).
 *
 * SIG4CEM.All.count() -> nombre d'entrées (null si hors connexion) ; SIG4CEM.All.open({ back() })
 */
(function () {
const SIG = (window.SIG4CEM = window.SIG4CEM || {});
const NS = (window.AMGT4CEM_Signalements = window.AMGT4CEM_Signalements || {});
const h = SIG.h;

function fmtDay(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const p = (n) => String(n).padStart(2, '0');
  return `${p(d.getDate())}.${p(d.getMonth() + 1)}.${d.getFullYear()}`;
}

SIG.All = {
  el: null,
  rows: [],

  /** Récupère l'index auprès du serveur ; null sans connexion ou en cas d'échec. */
  async fetch() {
    if (!AMGT4CEM_Auth.configured() || !AMGT4CEM_Auth.session()) return null;
    try {
      this.rows = (await AMGT4CEM_Auth.call('/signalements')).signalements || [];
      return this.rows;
    } catch (err) {
      console.warn('[SIG4CEM] Toutes les entrées : lecture impossible :', err);
      return null;
    }
  },

  /** Le rédacteur de l'entrée et les administrateurs peuvent la supprimer (le serveur le vérifie aussi). */
  canDelete(redacteur) {
    const s = AMGT4CEM_Auth.session();
    return !!s && (AMGT4CEM_Auth.aDroit('utilisateurs', s) || (!!redacteur && s.utilisateur.matricule === redacteur));
  },

  /** Icône corbeille alignée à droite du cadre ; `onDone()` après une suppression réussie. */
  trashButton(reference, titre, onDone) {
    const b = h('button', { type: 'button', class: 'sig4cem-trash', title: 'Supprimer cette entrée', 'aria-label': 'Supprimer cette entrée' });
    b.innerHTML = '<span class="annotate-ic annotate-ic--poubelle" aria-hidden="true"></span>';
    b.addEventListener('click', async () => {
      if (!confirm(`Supprimer l'entrée ${reference} « ${titre} » du système ? Elle disparaît de la carte et des listes de tous les agents.`)) return;
      b.disabled = true;
      try {
        await AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/supprimer`, { method: 'POST', body: {} });
        await onDone();
      } catch (err) {
        alert(`Suppression impossible : ${err.message}`);
        b.disabled = false;
      }
    });
    return b;
  },

  async count() {
    const rows = await this.fetch();
    return rows ? rows.length : null;
  },

  async open(ctx) {
    if (!this.el) {
      this.el = h('section', { class: 'sig4cem-screen sig4cem-screen--list sig4cem-hidden' });
      document.getElementById('sig4cem-root').append(this.el);
    }
    this.el.classList.remove('sig4cem-hidden');
    this.el.textContent = '';
    this.el.append(h('p', { class: 'sig4cem-note', text: 'Chargement…' }));
    const rows = await this.fetch();
    const back = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--small', text: '← Menu' });
    back.addEventListener('click', () => ctx.back());
    this.el.textContent = '';
    this.el.append(h('div', { class: 'sig4cem-list__top' }, back, h('h2', { text: `Signalement/demande${rows ? ` (${rows.length})` : ''}` })));
    if (!rows) {
      this.el.append(h('p', { class: 'sig4cem-note', text: 'Lecture impossible : connexion requise ou serveur injoignable.' }));
      return;
    }
    if (!rows.length) this.el.append(h('p', { class: 'sig4cem-note', text: 'Aucune entrée dans le système.' }));
    const list = h('ul', { class: 'sig4cem-list' });
    const stamp = (e) => e.modifieLe || e.recuLe || '';
    for (const e of [...rows].sort((a, b) => stamp(b).localeCompare(stamp(a)))) list.append(this._row(e, ctx));
    this.el.append(list);
  },

  close() {
    if (this.el) this.el.classList.add('sig4cem-hidden');
  },

  _row(e, ctx) {
    const D = NS.Depot;
    const typeDef = D.type(e.type);
    const natureFr = (typeDef && typeDef.fr) || (D.nature(e.nature) || {}).fr; // type (Avarie, Constat…), à défaut la nature
    const domaineFr = e.domaine ? (D.domaine(e.domaine) || {}).fr : '';
    const nd = natureFr ? `(${natureFr.toLocaleUpperCase('fr-BE')}${domaineFr ? ` – ${domaineFr}` : ''})` : (domaineFr ? `(${domaineFr})` : '');
    const day = fmtDay(e.modifieLe || e.recuLe);
    const ident = [`v0.${String(e.version || 1).padStart(2, '0')}`, day ? `du ${day}` : '', e.redacteurTri ? `[${e.redacteurTri}]` : ''].filter(Boolean).join(' ');
    const title = e.titre || (typeDef && typeDef.fr) || 'Entrée';
    const codeStatut = (e.traitement && e.traitement.statut) || 'NOUVEAU';
    const statutFr = ((D.vocab && D.vocab.statuts || []).find((x) => x.code === codeStatut) || {}).fr || '';
    const meta = [e.dateObservation, e.lieu, statutFr, e.x == null ? 'sans position' : ''].filter(Boolean).join(' · ');
    const dl = h('dl', { class: 'sig4cem-dl' });
    const add = (k, v) => { if (v) dl.append(h('dt', { text: k }), h('dd', { text: v })); };
    add('Description', e.description);
    add('Rédacteur', e.redacteurNom || e.redacteur);
    add('Contributeurs', (e.contributeursNoms || []).filter((n) => n !== (e.redacteurNom || e.redacteur)).join(', '));
    const rest = h('div', { class: 'sig4cem-row__rest' },
      nd ? h('span', { class: 'sig4cem-row__nd', text: nd }) : null,
      h('span', { class: 'sig4cem-row__meta', text: meta }),
      h('span', { class: 'sig4cem-row__status sig4cem-row__status--ok', text: ident }));
    // Barre d'actions identique à celle du pop-up de la carte : Modifier | PDF | ⋮ (suppression).
    const actions = AMGT4CEM_BarreActions.creer({
      reference: e.reference, version: e.version, titre: title, redacteur: e.redacteur, statut: codeStatut,
      onStatut: () => this.open(ctx),
      modifier: { onClick: () => ctx.revise(e.reference) },
      onSupprime: () => this.open(ctx),
    });
    const vign = h('div', { class: `sig4cem-row__vign${e.nbPieces ? '' : ' sig4cem-row__vign--vide'}`, text: e.nbPieces ? '' : 'sans photo' });
    if (e.nbPieces && SIG.vignetteServeur) SIG.vignetteServeur(e).then((url) => { if (url) vign.style.backgroundImage = `url(${url})`; }).catch(() => {});
    const details = h('details', { class: 'sig4cem-listrow__details' }, h('summary', {}, vign, h('strong', { class: 'sig4cem-row__title', text: e.reference ? `${e.reference} : ${title}` : title }), rest), actions);
    // À l'ouverture : la fiche complète lue sur le serveur ; sans réseau, le résumé de l'index.
    let charge = false;
    details.addEventListener('toggle', async () => {
      if (!details.open || charge) return;
      charge = true;
      try {
        details.insertBefore(await SIG.Fiche.afficher(e.reference), actions);
      } catch (err) {
        console.warn('[SIG4CEM] Fiche non lue :', err);
        details.insertBefore(dl, actions);
        charge = false;
      }
    });
    return h('li', { class: 'sig4cem-listrow' }, details);
  },
};
})();
