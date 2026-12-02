/**
 * Bandeau bleu pétrole en tête des écrans (charte commune, décisions de Jph du 02.12.2026).
 *
 * - Premier écran : icône de l'onglet de la barre du bas + nom en gras (« Saisie », « Réglages »).
 * - Écrans suivants : icône, nom de l'onglet en gras, puis la chaîne des sous-menus (texte normal) séparés par « › » ;
 *   l'écran actuel est à droite et ne se touche pas.
 * - Chaque niveau se touche pour y revenir ; l'icône ramène au premier écran.
 * - Pas assez de place : les niveaux du milieu deviennent « … » (toucher = remonter d'un niveau) ; encore trop étroit :
 *   le nom de l'onglet disparaît aussi ; le nom de l'écran actuel est coupé en dernier (« … » à la fin).
 * - Les zones cliquables ne se distinguent pas visuellement, sauf au survol de la souris.
 *
 * AMGT4CEM_Bandeau.creer({ onglet: 'signal'|'reglages'|'carto', racine: { nom, aller }, chemin: [{ nom, aller }],
 *   actuel: 'Nom de l'écran' | null, droite: Element | null }) -> <header>
 */
(function () {
const el = (tag, cls, texte) => {
  const e = document.createElement(tag);
  if (cls) e.className = cls;
  if (texte != null) e.textContent = texte;
  return e;
};

/** Icône de l'onglet, comme dans la barre de navigation (masque ou dessin en trait), en blanc. */
/** Barre de navigation (src/nav/nav.js déclare AMGT4CEM_Nav au niveau global, sans propriété de window). */
const nav = () => (typeof AMGT4CEM_Nav !== 'undefined' ? AMGT4CEM_Nav : window.AMGT4CEM_Nav);

function icone(onglet) {
  const N = nav();
  const o = N && N.ONGLETS && N.ONGLETS.find((x) => x.id === onglet);
  if (!o) return `<span class="amgt-bandeau__ic-attente" data-onglet="${onglet}"></span>`; // barre de navigation pas encore chargée
  if (o.img) {
    const url = new URL(`./src/nav/${o.img}`, document.baseURI).href;
    return `<span class="amgt-bandeau__ic amgt-bandeau__ic--img" style="width:${o.w}px;height:${o.h}px;-webkit-mask-image:url('${url}');mask-image:url('${url}')" aria-hidden="true"></span>`;
  }
  const [, , w, hh] = o.vb.split(' ').map(Number);
  return `<svg class="amgt-bandeau__ic" viewBox="${o.vb}" style="width:${(w * 23 / hh).toFixed(1)}px;height:23px;stroke-width:${o.sw}" aria-hidden="true">${o.icone}</svg>`;
}

function bouton(cls, texte, titre, aller) {
  const b = el('button', `amgt-bandeau__lien ${cls}`.trim(), texte);
  b.type = 'button';
  if (titre) { b.title = titre; b.setAttribute('aria-label', titre); }
  b.addEventListener('click', () => aller());
  return b;
}

const Bandeau = {
  creer(o) {
    const chemin = o.chemin || [];
    const actuel = o.actuel || null;
    const racine = o.racine || { nom: '' };
    const premier = !chemin.length && !actuel;
    const tete = el('header', 'amgt-bandeau');
    const fil = el('nav', 'amgt-bandeau__fil');
    fil.setAttribute('aria-label', 'Vous êtes ici');

    // Icône : ramène au premier écran (sauf si l'on y est déjà).
    const ic = el(premier || !racine.aller ? 'span' : 'button', 'amgt-bandeau__lien amgt-bandeau__icone');
    ic.innerHTML = icone(o.onglet);
    // La barre de navigation (et ses icônes) se charge après certaines pages : on complète l'icône dès qu'elle est là.
    if (ic.querySelector('.amgt-bandeau__ic-attente')) {
      let essais = 0;
      const attendre = () => {
        if (nav()) { ic.innerHTML = icone(o.onglet); if (tete._ajuster) tete._ajuster(); return; }
        if (essais++ < 100) setTimeout(attendre, 50);
      };
      setTimeout(attendre, 0);
    }
    if (!premier && racine.aller) {
      ic.type = 'button';
      ic.title = `Retour à ${racine.nom}`;
      ic.setAttribute('aria-label', `Retour à ${racine.nom}`);
      ic.addEventListener('click', () => racine.aller());
    }
    fil.append(ic);

    const sep = () => el('span', 'amgt-bandeau__sep', '›');
    // Nom de l'onglet (gras) : texte au premier écran, lien ensuite.
    const nomRacine = premier || !racine.aller ? el('span', 'amgt-bandeau__racine', racine.nom) : bouton('amgt-bandeau__racine', racine.nom, null, racine.aller);
    if (premier) nomRacine.setAttribute('aria-current', 'page');
    const groupeRacine = el('span', 'amgt-bandeau__groupe');
    groupeRacine.append(nomRacine);
    fil.append(groupeRacine);

    // Niveaux intermédiaires, puis « … » (remonter d'un niveau) qui les remplace quand la place manque.
    const milieux = chemin.map((c) => {
      const g = el('span', 'amgt-bandeau__groupe');
      g.append(sep(), bouton('', c.nom, null, c.aller));
      fil.append(g);
      return g;
    });
    const parent = chemin.length ? chemin[chemin.length - 1] : racine;
    const points = el('span', 'amgt-bandeau__groupe amgt-bandeau__groupe--points');
    points.append(sep(), bouton('amgt-bandeau__points', '…', parent.nom ? `Remonter d'un niveau (${parent.nom})` : "Remonter d'un niveau", () => parent.aller && parent.aller()));
    points.hidden = true;
    if (!premier) groupeRacine.after(points); // les « … » se placent juste après la racine

    let cur = null;
    if (actuel) {
      const g = el('span', 'amgt-bandeau__groupe amgt-bandeau__groupe--actuel');
      cur = el('span', 'amgt-bandeau__actuel', actuel);
      cur.setAttribute('aria-current', 'page');
      cur.title = actuel;
      g.append(sep(), cur);
      fil.append(g);
    }
    tete.append(fil);
    if (o.droite) tete.append(o.droite);

    // Repli selon la place : on essaie du plus complet au plus court.
    const ajuster = () => {
      if (!tete.isConnected || premier) return;
      const deborde = () => fil.scrollWidth > fil.clientWidth + 1;
      fil.classList.add('amgt-bandeau__fil--mesure'); // l'écran actuel ne rétrécit pas pendant la mesure
      milieux.forEach((g) => { g.hidden = false; });
      points.hidden = true;
      groupeRacine.hidden = false;
      if (deborde() && milieux.length) { milieux.forEach((g) => { g.hidden = true; }); points.hidden = false; }
      if (deborde()) { groupeRacine.hidden = true; points.hidden = false; }
      // Sans le nom de l'onglet : « icône … › écran », pas de chevron entre l'icône et les points.
      points.classList.toggle('amgt-bandeau__groupe--seul', groupeRacine.hidden);
      fil.classList.remove('amgt-bandeau__fil--mesure'); // dernier recours : le nom de l'écran actuel est coupé
    };
    if (typeof ResizeObserver !== 'undefined') new ResizeObserver(() => ajuster()).observe(tete);
    else window.addEventListener('resize', ajuster);
    requestAnimationFrame(ajuster);
    tete._ajuster = ajuster;
    return tete;
  },

  icone,
};

window.AMGT4CEM_Bandeau = Bandeau;
})();
