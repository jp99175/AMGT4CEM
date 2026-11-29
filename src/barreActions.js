/**
 * Barre d'actions d'une entrée envoyée : Modifier | PDF | ⋮ (menu : suppression), sous un fin séparateur gris clair.
 * Utilisée par le pop-up de la carte et par les fiches déployées des listes, pour que les deux soient identiques.
 *
 * AMGT4CEM_BarreActions.creer({ reference, version, titre, redacteur, modifier, onSupprime, onMenu })
 *   modifier   : { href } (lien) ou { onClick } (fonction) ; absent = pas de bouton Modifier
 *   onSupprime : appelée après la suppression réussie sur le serveur
 *   onMenu     : appelée quand le menu ⋮ s'ouvre ou se ferme (le pop-up de la carte recalcule alors sa taille)
 * Renvoie un élément à ajouter dans la fiche. Le ⋮ n'existe que pour le rédacteur ou un gestionnaire des utilisateurs.
 */
const AMGT4CEM_BarreActions = {
  peutSupprimer(redacteur) {
    const me = typeof AMGT4CEM_Auth !== 'undefined' ? AMGT4CEM_Auth.session() : null;
    return !!me && (AMGT4CEM_Auth.aDroit('utilisateurs', me) || (!!redacteur && redacteur === me.utilisateur.matricule));
  },

  creer(o) {
    const racine = document.createElement('div');
    racine.className = 'amgt-sig-actions';
    const barre = document.createElement('div');
    barre.className = 'amgt-sig-barre';
    const cellule = (el, icone, texte) => {
      el.classList.add('amgt-sig-barre__cell');
      el.innerHTML = `<span class="amgt-ic amgt-ic--${icone}" aria-hidden="true"></span>${texte ? `<span>${texte}</span>` : ''}`;
      return el;
    };
    if (o.modifier) {
      const edit = cellule(document.createElement(o.modifier.href ? 'a' : 'button'), 'crayon', 'Modifier');
      if (o.modifier.href) edit.href = o.modifier.href;
      else { edit.type = 'button'; edit.addEventListener('click', o.modifier.onClick); }
      barre.append(edit);
    }
    if (window.AMGT4CEM_RapportPdf) {
      const pdf = cellule(document.createElement('button'), 'pdf', 'PDF');
      pdf.type = 'button';
      pdf.title = 'Télécharger le rapport PDF';
      pdf.addEventListener('click', () => AMGT4CEM_RapportPdf.ouvrir(o.reference, o.version || 1, pdf, true));
      barre.append(pdf);
    }
    racine.append(barre);
    if (this.peutSupprimer(o.redacteur)) {
      const plus = cellule(document.createElement('button'), 'points', '');
      plus.type = 'button';
      plus.classList.add('amgt-sig-barre__cell--plus');
      plus.title = "Plus d'actions";
      plus.setAttribute('aria-label', "Plus d'actions");
      barre.append(plus);
      const menu = document.createElement('div');
      menu.className = 'amgt-sig-menu';
      menu.hidden = true;
      const trash = document.createElement('button');
      trash.type = 'button';
      trash.className = 'amgt-sig-menu__item amgt-sig-menu__item--danger';
      trash.innerHTML = '<span class="amgt-ic amgt-ic--poubelle" aria-hidden="true"></span><span>Supprimer l\'entrée</span>';
      menu.append(trash);
      racine.append(menu);
      plus.addEventListener('click', () => {
        menu.hidden = !menu.hidden;
        if (o.onMenu) o.onMenu();
      });
      trash.addEventListener('click', async () => {
        if (!confirm(`Supprimer l'entrée ${o.reference} « ${o.titre || ''} » du système ? Elle disparaît de la carte et des listes de tous les agents.`)) return;
        trash.disabled = true;
        try {
          await AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(o.reference)}/supprimer`, { method: 'POST', body: {} });
          if (o.onSupprime) await o.onSupprime();
        } catch (err) {
          alert(`Suppression impossible : ${err.message}`);
          trash.disabled = false;
        }
      });
    }
    return racine;
  },
};
window.AMGT4CEM_BarreActions = AMGT4CEM_BarreActions;
