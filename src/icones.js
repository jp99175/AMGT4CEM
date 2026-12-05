/**
 * Registre unique des icônes géométriques en trait (disquette, croix, flèche de retour, œil…).
 *
 * Chaque dessin n'existe qu'ici. Les autres fichiers appellent AMGT4CEM_Icones.svg('disquette') au lieu de recopier
 * le tracé. Réglages par défaut : viewBox 24, dessin de 23 px, trait de 0,835 (soit 0,8 px), couleur = currentColor.
 *
 * Ce registre ne contient PAS les dessins de Jph (tracés remplis) : ceux-ci restent des fichiers .svg utilisés en
 * masque CSS ; ni les gros dessins propres à un outil (mesureIcones.js, logo).
 *
 * Chargé en premier par chaque interface (config.js).
 */
window.AMGT4CEM_Icones = (function () {
  const DEFAUT = { taille: 23, trait: 0.835 };

  const TRACES = {
    disquette: '<path d="M5 3h11.5L21 7.5V19a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2z"/><path d="M7 3v5h8V3"/><path d="M7 21v-8h10v8"/>',
    ajouter: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M12 8v8M8 12h8"/>',
    aide: '<circle cx="12" cy="12" r="9.5"/><path d="M9.2 9.4a2.9 2.9 0 1 1 4.2 2.6c-.9.45-1.4 1-1.4 2v.4M12 17.6v.1"/>',
    fermer: '<rect x="4" y="4" width="16" height="16" rx="3"/><path d="M9 9l6 6M15 9l-6 6"/>',
    annuler: '<g transform="matrix(-1 0 0 1 24 0)"><path d="M20 12a8 8 0 1 1-2.6-5.9"/><path d="M20 3.5v4.5h-4.5"/></g>', // ↺
    replier: '<path d="M6 9l6 6 6-6"/>',
    deplier: '<path d="M6 15l6-6 6 6"/>',
    flecheBas: '<path d="M12 4v16M6 14l6 6 6-6"/>',
    flecheHaut: '<path d="M12 20V4M6 10l6-6 6 6"/>',
    terminer: '<path d="M4.5 12.5l5 5 10-11"/>',
    coche: '<circle cx="12" cy="12" r="9.5"/><path d="M7.5 12.5l3 3 6-6.5"/>',
    pause: '<rect x="7" y="5" width="3.6" height="14" rx="1"/><rect x="13.4" y="5" width="3.6" height="14" rx="1"/>',
    lecture: '<path d="M8 5.2l11 6.8-11 6.8z"/>',
    polygone: '<path d="M12 3.5l7.5 4.3v8.4L12 20.5l-7.5-4.3V7.8z"/>',
    oeil: '<path d="M2.5 12Q12 1.4 21.5 12Q12 22.6 2.5 12Z"/><ellipse cx="12" cy="12" rx="2.9" ry="3.4"/>', // visible
    oeilBarre: '<path d="M2.5 8Q12 18.6 21.5 8"/><path d="M5 10.5L3.6 13.3M12 13.3V16M19 10.5L20.4 13.3"/>', // masqué : œil fermé et ses cils
    // Formulaire de saisie (01.12.2026) : cadre « Identification » et boutons d'enregistrement.
    etiquette: '<path d="M3.5 4.5v6.3a1.5 1.5 0 0 0 .44 1.06l8.2 8.2a1.5 1.5 0 0 0 2.12 0l6.3-6.3a1.5 1.5 0 0 0 0-2.12l-8.2-8.2A1.5 1.5 0 0 0 11.3 3H5a1.5 1.5 0 0 0-1.5 1.5z"/><circle cx="8" cy="8" r="1.6"/>',
    enregistrerLocal: '<rect x="5" y="1.5" width="14" height="21" rx="2"/><path d="M10.5 19.5h3"/><path d="M12 5v9.5M8.5 11l3.5 3.5 3.5-3.5"/>', // tablette, flèche qui descend dedans
    envoyer: '<path d="M7.5 18.5H6.5a4.6 4.6 0 0 1-.55-9.17A6.5 6.5 0 0 1 18.4 8.1a4.3 4.3 0 0 1 .6 8.55l-1 .02"/><path d="M12.5 21.5v-9M9 16l3.5-3.5L16 16"/>', // nuage, flèche qui monte
    remplir: '<path d="M5 5h14v14H5z"/><path d="M5 10l5-5M5 15l10-10M5 19l14-14M10 19l9-9M15 19l4-4"/>',
    unir: '<circle cx="9" cy="13" r="5"/><circle cx="15" cy="13" r="5"/><path d="M19 3v5M16.5 5.5h5"/>',
    soustraire: '<circle cx="9" cy="13" r="5"/><circle cx="15" cy="13" r="5" stroke-dasharray="2 2"/><path d="M16.5 5.5h5"/>',
    modifier: '<path d="M4 18l5-8 5 5 6-9"/><circle cx="4" cy="18" r="1.7"/><circle cx="9" cy="10" r="1.7"/><circle cx="14" cy="15" r="1.7"/><circle cx="20" cy="6" r="1.7"/>',
    copier: '<rect x="9" y="9" width="11" height="11" rx="2"/><path d="M5 15H4.5A1.5 1.5 0 0 1 3 13.5V5a2 2 0 0 1 2-2h8.5A1.5 1.5 0 0 1 15 4.5V5"/>', // deux feuilles superposées
    // Fiche de consultation d'une entrée (src/ficheConsultation.js)
    chevronDroite: '<path d="M9 5l7 7-7 7"/>',
    retour: '<path d="M20 12H4M10 6l-6 6 6 6"/>',
    photo: '<rect x="3" y="5" width="18" height="14" rx="2"/><circle cx="8.5" cy="10" r="1.8"/><path d="M3 17l5-5 4 4 3-3 6 6"/>',
    texte: '<path d="M4 6h16M4 10h16M4 14h16M4 18h10"/>',
    repere: '<path d="M12 21s-6.5-6.2-6.5-11a6.5 6.5 0 0 1 13 0c0 4.8-6.5 11-6.5 11z"/><circle cx="12" cy="10" r="2.3"/>',
    personnes: '<circle cx="9" cy="8" r="3.2"/><path d="M3 19c0-3.3 2.7-6 6-6s6 2.7 6 6"/><circle cx="16.5" cy="8.5" r="2.5"/><path d="M16.5 13c2.6.3 4.5 2.7 4.5 5.5"/>',
    horloge: '<circle cx="12" cy="12" r="9"/><path d="M12 7v5l3.5 2"/>',
    tracabilite: '<path d="M6 3h9l4 4v14H6z"/><path d="M15 3v4h4"/><path d="M9 12h7M9 15.5h7M9 19h4"/>',
    calendrier: '<rect x="4" y="5" width="16" height="15" rx="2"/><path d="M4 10h16M8 3v4M16 3v4"/>',
  };

  /** Enveloppe SVG (viewBox 24, trait arrondi, currentColor) autour d'un contenu quelconque. */
  function enveloppe(contenu, opt) {
    const o = Object.assign({}, DEFAUT, opt);
    return `<svg viewBox="0 0 24 24" width="${o.taille}" height="${o.taille}" aria-hidden="true" focusable="false" fill="none" stroke="currentColor" stroke-width="${o.trait}" stroke-linecap="round" stroke-linejoin="round">${contenu}</svg>`;
  }

  /** Icône du registre par son nom. opt : { taille, trait }. */
  function svg(nom, opt) {
    if (!(nom in TRACES)) throw new Error(`Icône inconnue : ${nom}`);
    return enveloppe(TRACES[nom], opt);
  }


  return { TRACES, enveloppe, svg };
})();
