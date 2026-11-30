/**
 * Barre d'actions d'une entrée envoyée : Modifier | PDF | ⋮ (menu : suppression), sous un fin séparateur gris clair.
 * Utilisée par le pop-up de la carte et par les fiches déployées des listes, pour que les deux soient identiques.
 *
 * AMGT4CEM_BarreActions.creer({ reference, version, titre, redacteur, statut, modifier, onSupprime, onStatut, onMenu })
 *   modifier   : { href } (lien) ou { onClick } (fonction) ; absent = pas de bouton Modifier
 *   onSupprime : appelée après la suppression réussie sur le serveur
 *   statut     : code du statut de traitement actuel, ou fonction qui le donne (défaut NOUVEAU) ; onStatut : appelée après un changement de statut réussi
 *   onMenu     : appelée quand le menu ⋮ s'ouvre ou se ferme (le pop-up de la carte recalcule alors sa taille)
 * Renvoie un élément à ajouter dans la fiche. Le ⋮ existe pour tout agent connecté (« Changer le statut ») ; « Supprimer l'entrée »
 * n'y figure que pour le rédacteur ou un gestionnaire des utilisateurs.
 */
const AMGT4CEM_BarreActions = {
  connecte() {
    return typeof AMGT4CEM_Auth !== 'undefined' && !!AMGT4CEM_Auth.session();
  },

  _vocab: null,
  async vocabulaire() {
    if (!this._vocab) {
      try { this._vocab = await (await fetch('./data/signalements/vocabulaire.json')).json(); } catch (err) { this._vocab = {}; }
    }
    return this._vocab;
  },

  /**
   * Fenêtre « Changer le statut » : liste des statuts, motif si clôture, commentaire (obligatoire pour clôturer ou rouvrir
   * le motif seulement pour clôturer). Appelle le serveur ; @returns {Promise<boolean>} vrai si le statut a changé.
   */
  async changerStatut(reference, actuel) {
    const vocab = await this.vocabulaire();
    const statuts = (vocab.statuts || []).filter((s) => !s.masque);
    const courant = actuel || 'NOUVEAU';
    return new Promise((resolve) => {
      const el = (tag, cls, texte) => { const e = document.createElement(tag); if (cls) e.className = cls; if (texte) e.textContent = texte; return e; };
      const fond = el('div', 'amgt-dlg');
      const boite = el('div', 'amgt-dlg__boite');
      boite.append(el('h3', 'amgt-dlg__titre', `Changer le statut · ${reference}`));
      const liste = el('div', 'amgt-dlg__liste');
      let choisi = courant;
      const motif = el('select', 'amgt-dlg__champ');
      for (const m of vocab.motifsCloture || []) { const o = el('option', '', m.fr); o.value = m.code; motif.append(o); }
      const blocMotif = el('label', 'amgt-dlg__ligne', 'Motif de clôture : ');
      blocMotif.append(motif);
      const commentaire = el('textarea', 'amgt-dlg__champ');
      commentaire.rows = 3;
      const blocCom = el('label', 'amgt-dlg__ligne', 'Commentaire : ');
      blocCom.append(commentaire);
      const erreur = el('p', 'amgt-dlg__erreur');
      const maj = () => {
        blocMotif.hidden = choisi !== 'CLOTURE';
        blocCom.firstChild.textContent = courant === 'CLOTURE' && choisi !== 'CLOTURE' ? 'Commentaire (obligatoire pour rouvrir) : ' : 'Commentaire (facultatif) : ';
      };
      for (const s of statuts) {
        const ligne = el('label', 'amgt-dlg__radio');
        const r = document.createElement('input');
        r.type = 'radio'; r.name = 'amgt-statut'; r.value = s.code; r.checked = s.code === courant;
        r.addEventListener('change', () => { choisi = s.code; maj(); });
        ligne.append(r, document.createTextNode(` ${s.fr}`));
        liste.append(ligne);
      }
      const annuler = el('button', 'amgt-dlg__btn', 'Annuler');
      annuler.type = 'button';
      const ok = el('button', 'amgt-dlg__btn amgt-dlg__btn--ok', 'Enregistrer');
      ok.type = 'button';
      const fermer = (v) => { fond.remove(); resolve(v); };
      annuler.addEventListener('click', () => fermer(false));
      fond.addEventListener('click', (ev) => { if (ev.target === fond) fermer(false); });
      ok.addEventListener('click', async () => {
        erreur.textContent = '';
        if (choisi === courant) { erreur.textContent = 'Choisissez un autre statut.'; return; }
        if (courant === 'CLOTURE' && !commentaire.value.trim()) { erreur.textContent = 'Un commentaire est obligatoire pour rouvrir une entrée clôturée.'; return; }
        ok.disabled = true;
        try {
          await AMGT4CEM_Auth.call(`/signalements/${encodeURIComponent(reference)}/statut`, {
            method: 'POST',
            body: { statut: choisi, ...(choisi === 'CLOTURE' ? { motif: motif.value } : {}), commentaire: commentaire.value.trim() },
          });
          fermer(true);
        } catch (err) {
          erreur.textContent = `Changement impossible : ${err.message}`;
          ok.disabled = false;
        }
      });
      const boutons = el('div', 'amgt-dlg__boutons');
      boutons.append(annuler, ok);
      boite.append(liste, blocMotif, blocCom, erreur, boutons);
      fond.append(boite);
      maj();
      document.body.append(fond);
    });
  },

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
    if (this.connecte()) {
      const plus = cellule(document.createElement('button'), 'points', '');
      plus.type = 'button';
      plus.classList.add('amgt-sig-barre__cell--plus');
      plus.title = "Plus d'actions";
      plus.setAttribute('aria-label', "Plus d'actions");
      barre.append(plus);
      const menu = document.createElement('div');
      menu.className = 'amgt-sig-menu';
      menu.hidden = true;
      const item = (icone, texte, danger) => {
        const b = document.createElement('button');
        b.type = 'button';
        b.className = `amgt-sig-menu__item${danger ? ' amgt-sig-menu__item--danger' : ''}`;
        b.innerHTML = `<span class="amgt-ic amgt-ic--${icone}" aria-hidden="true"></span><span>${texte}</span>`;
        menu.append(b);
        return b;
      };
      const statut = item('statut', 'Changer le statut');
      statut.addEventListener('click', async () => {
        if (await this.changerStatut(o.reference, typeof o.statut === 'function' ? o.statut() : o.statut) && o.onStatut) await o.onStatut();
      });
      if (this.peutSupprimer(o.redacteur)) {
        const trash = item('poubelle', "Supprimer l'entrée", true);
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
      racine.append(menu);
      plus.addEventListener('click', () => {
        menu.hidden = !menu.hidden;
        if (o.onMenu) o.onMenu();
      });
    }
    return racine;
  },
};
window.AMGT4CEM_BarreActions = AMGT4CEM_BarreActions;
