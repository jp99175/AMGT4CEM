/**
 * Fiche d'une entrée envoyée (lecture seule), affichée quand on déploie une entrée dans les listes.
 * Les informations viennent du serveur (GET /signalements/AAAA-NNNN/fiche) ; les photos sont chargées une à une
 * (GET /signalements/AAAA-NNNN/photo?nom=…), avec leur calque d'annotations par-dessus.
 *
 * SIG4CEM.Fiche.afficher(reference) -> Promise<Element> (rejetée sans réseau ou si l'entrée n'existe plus)
 * Présentation : description, puis lieu / date / position / demandeur, puis rédacteur / création / contributeurs, puis photos.
 * Les lignes sans valeur ne sont pas affichées. Pas de coordonnées : un lien « Voir sur la carte » suffit.
 */
(function () {
const SIG = (window.SIG4CEM = window.SIG4CEM || {});

function jour(iso) {
  const d = new Date(iso);
  if (!iso || Number.isNaN(d.getTime())) return '';
  const z = (n) => String(n).padStart(2, '0');
  return `${z(d.getDate())}.${z(d.getMonth() + 1)}.${d.getFullYear()}`;
}

function appel(reference, suite, blob) {
  return AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/${suite}`, blob ? { blob: true } : undefined);
}

SIG.Fiche = {
  async afficher(reference) {
    const f = await appel(reference, 'fiche');
    // Historique des statuts et libellés : sans eux la fiche s'affiche quand même.
    const [journal, vocab] = await Promise.all([
      appel(reference, 'journal').then((r) => r.evenements || []).catch(() => []),
      AMGT4CEM_BarreActions.vocabulaire().catch(() => ({})),
    ]);
    return this.construire(reference, f, { journal, vocab });
  },

  construire(reference, f, extra) {
    const { journal = [], vocab = {} } = extra || {};
    const statutFr = (code) => ((vocab.statuts || []).find((s) => s.code === code) || {}).fr || code;
    const motifFr = (code) => ((vocab.motifsCloture || []).find((m) => m.code === code) || {}).fr || code;
    const h = SIG.h;
    const zone = h('div', { class: 'sig4cem-fiche' });
    const ligne = (etiquette, valeur) => {
      if (!valeur) return;
      zone.append(h('p', { class: 'sig4cem-fiche__ligne' }, h('span', { class: 'sig4cem-fiche__etiquette', text: `${etiquette} : ` }), valeur));
    };
    if (f.description) {
      zone.append(h('p', { class: 'sig4cem-fiche__etiquette', text: 'Description' }), h('p', { class: 'sig4cem-fiche__description', text: f.description }));
    }
    const dernier = journal.length ? journal[journal.length - 1] : null;
    ligne('Statut', statutFr(dernier ? dernier.vers : 'NOUVEAU') + (dernier && dernier.vers === 'CLOTURE' && dernier.motif ? ` (${motifFr(dernier.motif)})` : ''));
    ligne('Lieu', f.lieu);
    ligne('Observé le', jour(f.dateObservation));
    if (f.localisation) {
      ligne('Position', h('a', { href: AMGT4CEM_Router.url('carto', { voir: reference }), text: 'Voir sur la carte' }));
    }
    const p = f.provenance || {};
    ligne('Demandeur', [p.demandeur, p.referenceDemandeur ? `(réf. ${p.referenceDemandeur})` : ''].filter(Boolean).join(' '));
    const sep = h('hr', { class: 'sig4cem-fiche__sep' });
    zone.append(sep);
    ligne('Rédigée par', [f.redacteurNom || f.redacteur, f.redacteurTri ? `[${f.redacteurTri}]` : ''].filter(Boolean).join(' '));
    ligne('Créée le', jour(f.creeLe));
    ligne('Contributeurs', (f.contributeursNoms || []).join(', '));
    if (journal.length) {
      zone.append(h('p', { class: 'sig4cem-fiche__etiquette', text: 'Historique' }));
      for (const ev of journal) {
        const d = new Date(ev.date);
        const quand = Number.isNaN(d.getTime()) ? '' : `${jour(ev.date)} ${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        const qui = [ev.auteurNom || ev.auteur, ev.auteurTri ? `[${ev.auteurTri}]` : ''].filter(Boolean).join(' ');
        const motif = ev.motif ? ` (${motifFr(ev.motif)})` : '';
        const com = ev.commentaire ? ` « ${ev.commentaire} »` : '';
        zone.append(h('p', { class: 'sig4cem-fiche__histo', text: `${quand} · ${qui} : ${statutFr(ev.de)} → ${statutFr(ev.vers)}${motif}${com}` }));
      }
    }
    const pieces = Array.isArray(f.pieces) ? f.pieces : [];
    if (pieces.length) {
      const galerie = h('div', { class: 'sig4cem-gallery' });
      zone.append(h('p', { class: 'sig4cem-fiche__etiquette', text: pieces.length > 1 ? 'Photos' : 'Photo' }), galerie);
      for (const [i, piece] of pieces.entries()) galerie.append(this._photo(reference, piece, i));
    }
    return zone;
  },

  /** Une photo : aperçu carré (un clic l'agrandit ou la réduit), calque d'annotations par-dessus, commentaire à droite. */
  _photo(reference, piece, i) {
    const h = SIG.h;
    const img = h('img', { alt: `Photo ${i + 1}` });
    const vignette = h('span', { class: 'sig4cem-photo sig4cem-photo--lecture' }, img);
    const carte = h('div', { class: 'sig4cem-photo-card' }, vignette,
      h('div', { class: 'sig4cem-photo-card__side' }, h('p', { class: 'sig4cem-photo__text', text: piece.commentaire || '' })));
    const charger = (nom, cible) => appel(reference, `photo?nom=${encodeURIComponent(nom)}`, true)
      .then((b) => { cible.src = URL.createObjectURL(b); })
      .catch((err) => console.warn('[SIG4CEM] Photo non affichée :', err));
    if (piece.nom) charger(piece.nom, img);
    if (piece.annotations && piece.annotations.nom) {
      const calque = h('img', { class: 'sig4cem-photo__overlay', alt: '' });
      vignette.append(calque);
      charger(piece.annotations.nom, calque);
    }
    vignette.addEventListener('click', () => carte.classList.toggle('sig4cem-photo-card--grande'));
    return carte;
  },
};
})();
