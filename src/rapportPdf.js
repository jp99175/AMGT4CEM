/**
 * Rapport PDF d'une entrée envoyée : bouton (icône PDF).
 * Décisions du 02.12.2026 : le rapport est le CONSTAT seul (ni statut, ni historique) ; il y en a UN par version de la fiche, rangé
 * sur le serveur sous son nom RAP_<réf>-<type>-<LIEU>_<AAAAMMJJ>-v0-NN_FR.pdf. Le bouton télécharge ce fichier : c'est le même pour
 * tout le monde. Un appareil le fabrique (src/signalements/pdf.js) et le dépose seulement s'il n'existe pas encore : juste après un
 * envoi, ou au premier clic si ce dépôt n'a pas pu se faire.
 * Utilisé par la carte (fenêtre d'une entrée) et par Saisie (listes d'entrées).
 */
(function () {
/** Scripts nécessaires à la fabrication, chargés à la demande (la page Carte ne les charge pas d'office). */
const BESOINS = [
  { ok: () => !!window.jspdf, src: './vendor/jspdf/jspdf.umd.min.js' },
  { ok: () => typeof AMGT4CEM_CarteSignalement !== 'undefined', src: './src/carteSignalement.js' },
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

const adresse = (reference, version) => `/signalements/${encodeURIComponent(reference)}/pdf?v=${Number(version) || 1}`;

/** Nom du fichier annoncé par le serveur (X-Nom-Fichier) ; à défaut un nom provisoire. */
const nomProvisoire = (reference, version) => `RAP_${reference}_v0-${String(version).padStart(2, '0')}_FR.pdf`;

/** Fabrique le rapport sur cet appareil et le dépose sur le serveur (version actuelle de l'entrée seulement). */
async function fabriquerEtDeposer(reference, version) {
  await preparer();
  const pdf = await window.AMGT4CEM_Signalements.Pdf.rapport(reference);
  const r = await AMGT4CEM_Auth.call(adresse(reference, version), { method: 'PUT', body: pdf, raw: true, headers: { 'Content-Type': 'application/pdf' } });
  return { pdf, nom: r && r.nom };
}

/** Dépôt du rapport juste après un envoi (rien à faire s'il existe déjà). */
async function deposer(reference, version) {
  try {
    await AMGT4CEM_Auth.call(adresse(reference, version), { reponse: true });
    return; // déjà rangé sur le serveur
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  await fabriquerEtDeposer(reference, version);
}

/** Le rapport du serveur ; s'il n'existe pas encore, il est fabriqué ici puis déposé. */
async function obtenir(reference, version) {
  try {
    const r = await AMGT4CEM_Auth.call(adresse(reference, version), { reponse: true });
    return { pdf: await r.blob(), nom: r.headers.get('X-Nom-Fichier') };
  } catch (err) {
    if (err.status !== 404) throw err;
  }
  return fabriquerEtDeposer(reference, version);
}

/** `telecharger` : enregistre le fichier au lieu de l'ouvrir dans un onglet. */
async function ouvrir(reference, version, bouton, telecharger) {
  // Fenêtre ouverte tout de suite (le clic autorise l'ouverture), remplie quand le PDF est arrivé.
  const fenetre = telecharger ? null : window.open('', '_blank');
  if (bouton) bouton.disabled = true;
  try {
    const { pdf, nom } = await obtenir(reference, version);
    const url = URL.createObjectURL(new Blob([pdf], { type: 'application/pdf' }));
    if (fenetre) fenetre.location.href = url;
    else {
      const a = document.createElement('a');
      a.href = url;
      a.download = nom || nomProvisoire(reference, version);
      document.body.appendChild(a);
      a.click();
      a.remove();
    }
    setTimeout(() => URL.revokeObjectURL(url), 120000);
  } catch (err) {
    if (fenetre) fenetre.close();
    alert(`Rapport PDF indisponible : ${err.message}`);
  } finally {
    if (bouton) bouton.disabled = false;
  }
}

window.AMGT4CEM_RapportPdf = {
  ouvrir,
  deposer,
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
