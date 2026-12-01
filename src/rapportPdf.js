/**
 * Rapport PDF d'une entrée envoyée : bouton (icône PDF).
 * Décision du 01.12.2026 : le rapport est fabriqué AU CLIC, sur l'appareil, à partir de la fiche, du journal et des photos du
 * serveur (src/signalements/pdf.js, NS.Pdf.rapport) : statut et historique sont donc à jour. Une copie figée reste jointe à
 * chaque envoi (revisions/v0.NN.pdf) ; elle sert de repli si le rapport ne peut pas être fabriqué.
 * Utilisé par la carte (fenêtre d'une entrée) et par Saisie (listes d'entrées).
 */
(function () {
/** Scripts nécessaires à la fabrication, chargés à la demande (la page Carte ne les charge pas d'office). */
const BESOINS = [
  { ok: () => !!window.jspdf, src: './vendor/jspdf/jspdf.umd.min.js' },
  { ok: () => !!(window.AMGT4CEM_Annotate && window.AMGT4CEM_Annotate.Layout), src: './src/annotate/layout.js' },
  { ok: () => !!(window.AMGT4CEM_Signalements && window.AMGT4CEM_Signalements.Pdf && window.AMGT4CEM_Signalements.Pdf.rapport), src: './src/signalements/pdf.js' },
];
const charger = (src) => new Promise((ok, ko) => {
  const s = document.createElement('script');
  s.src = src;
  s.onload = ok;
  s.onerror = () => ko(new Error(`script non chargé : ${src}`));
  document.head.append(s);
});
async function preparer() {
  for (const b of BESOINS) if (!b.ok()) await charger(b.src);
}

/** Rapport à jour fabriqué sur l'appareil ; à défaut, la copie enregistrée à l'envoi de cette version. */
async function obtenir(reference, version) {
  try {
    await preparer();
    return await window.AMGT4CEM_Signalements.Pdf.rapport(reference);
  } catch (err) {
    console.warn('[AMGT4CEM] Rapport à jour impossible, copie enregistrée à l\'envoi :', err);
    return AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/pdf?v=${Number(version) || 1}`, { blob: true });
  }
}

const nomFichier = (reference, version) => `FICH_${reference}-v0-${String(version).padStart(2, '0')}_FR.pdf`;

/** `telecharger` : enregistre le fichier au lieu de l'ouvrir dans un onglet. */
async function ouvrir(reference, version, bouton, telecharger) {
  // Fenêtre ouverte tout de suite (le clic autorise l'ouverture), remplie quand le PDF est arrivé.
  const fenetre = telecharger ? null : window.open('', '_blank');
  if (bouton) bouton.disabled = true;
  try {
    const blob = await obtenir(reference, version);
    const url = URL.createObjectURL(new Blob([blob], { type: 'application/pdf' }));
    if (fenetre) fenetre.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url;
      a.download = nomFichier(reference, version);
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (err) {
    if (fenetre) fenetre.close();
    alert(err.status === 404 ? 'Pas de rapport PDF pour cette version.' : `Rapport PDF indisponible : ${err.message}`);
  } finally {
    if (bouton) bouton.disabled = false;
  }
}

window.AMGT4CEM_RapportPdf = {
  ouvrir,
  nomFichier,
  /** Bouton à icône seule (23 px, trait fin, bleu). */
  bouton(reference, version) {
    const b = document.createElement('button');
    b.type = 'button';
    b.className = 'amgt-rapport-pdf';
    b.title = 'Rapport PDF';
    b.setAttribute('aria-label', 'Rapport PDF');
    b.innerHTML = '<span class="amgt-rapport-pdf__ic" aria-hidden="true"></span>';
    b.addEventListener('click', () => ouvrir(reference, version, b));
    return b;
  },
};
})();
