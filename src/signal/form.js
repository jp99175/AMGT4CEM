/**
 * Formulaire de saisie d'une entrée (signalement ou demande), dans SIG4CEM.
 *
 * Mêmes champs et même vocabulaire que le plugin `signalements` (data/signalements/vocabulaire.json via
 * src/signalements/depot.js) : type > domaine technique, date d'observation, localisation précisée,
 * demandeur et sa référence, description, photos. La position vient du choix sur la carte (mapPicker.js).
 * Les photos sont réduites et rangées dans IndexedDB dès leur ajout (src/annotate/store.js),
 * sous l'identifiant de l'entrée : annuler les supprime.
 *
 * Deux boutons d'enregistrement : « Enregistrer en local » (brouillon) et « Enregistrer et envoyer »
 * (envoi demandé). Le formulaire ne fait que rendre les données ; l'enregistrement est celui de signal.js.
 *
 * SIG4CEM.Form.open({ entryId, position, onSave(data, { send }), onChangePosition(), onCancel() })
 */
(function () {
const SIG = (window.SIG4CEM = window.SIG4CEM || {});
const NS = (window.AMGT4CEM_Signalements = window.AMGT4CEM_Signalements || {});
const h = SIG.h;

SIG.Form = {
  el: null,
  f: {},
  entryId: null,
  position: null,
  photos: [],
  editing: null, // entrée rouverte depuis une liste (null : nouvelle entrée)
  retirees: new Set(), // photos grisées (retirées) : supprimées seulement à l'enregistrement, local ou envoi
  annuler: async () => true, // remplacé à l'ouverture du formulaire (voir open)

  /** Cadre titré (icône du registre + titre), comme les rubriques de la fiche de consultation. */
  _cadre(icone, titre, ...contenu) {
    const t = h('h3', { class: 'sig4cem-cadre__titre' });
    t.innerHTML = `<span class="sig4cem-cadre__ic" aria-hidden="true">${window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg(icone) : ''}</span>`;
    t.append(typeof titre === 'string' ? h('span', { text: titre }) : titre);
    return h('section', { class: 'sig4cem-cadre' }, t, ...contenu);
  },

  _row(label, control, id) {
    return h('div', { class: 'sig4cem-row' }, h('label', { for: id, text: label }), control);
  },

  _build() {
    if (this.el) return;
    const f = this.f;
    const D = NS.Depot;
    // Champ de localisation : un clic ouvre la carte pour pointer le lieu (facultatif, fortement conseillé).
    f.pos = h('input', { type: 'text', id: 'sig4cem-f-pos', readonly: '', class: 'sig4cem-form__pos', autocomplete: 'off' });
    f.clearPos = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--small', title: 'Retirer la position', 'aria-label': 'Retirer la position', text: '✕' });
    f.type = h('select', { id: 'sig4cem-f-type' });
    f.domaineLabel = h('label', { for: 'sig4cem-f-domaine', text: 'Domaine technique' });
    f.domaine = h('select', { id: 'sig4cem-f-domaine' });
    f.domaineRow = h('div', { class: 'sig4cem-row' }, f.domaineLabel, f.domaine);
    f.titre = h('input', { type: 'text', id: 'sig4cem-f-titre', maxlength: '120', placeholder: 'Titre court', 'aria-label': 'Titre' });
    f.date = h('input', { type: 'date', id: 'sig4cem-f-date' });
    f.lieu = h('input', { type: 'text', id: 'sig4cem-f-lieu', maxlength: '200', placeholder: 'texte libre' });
    f.demandeur = h('input', { type: 'text', id: 'sig4cem-f-demandeur', maxlength: '200', placeholder: 'qui a demandé ou signalé (service, entreprise, agent…)' });
    f.refDemandeur = h('input', { type: 'text', id: 'sig4cem-f-refdem', maxlength: '100', placeholder: "son numéro de ticket ou de dossier, s'il en a un" });
    f.description = h('textarea', { id: 'sig4cem-f-description', rows: '4', maxlength: '2000' });
    f.camera = h('input', { type: 'file', accept: 'image/*', capture: 'environment', class: 'sig4cem-hidden', id: 'sig4cem-f-camera' });
    f.files = h('input', { type: 'file', accept: 'image/*', multiple: '', class: 'sig4cem-hidden', id: 'sig4cem-f-files' });
    f.btnCamera = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--icon', title: 'Prendre une photo', 'aria-label': 'Prendre une photo', });
    f.btnCamera.innerHTML = '<span class="sig4cem-ic sig4cem-ic--objectif" aria-hidden="true"></span>';
    f.btnFiles = h('button', { type: 'button', class: 'sig4cem-link', text: 'Joindre des fichiers' });
    f.photoList = h('div', { class: 'sig4cem-photos' });
    f.pin = h('span', { class: 'sig4cem-ic sig4cem-ic--punaise', 'aria-hidden': 'true' });
    // Fiche en cadres, dans l'ordre de la fiche de consultation (décision du 01.12.2026) :
    // Identification, Photos, Description, Localisation, Origine de la demande ; enregistrement et « Annuler » à la fin.
    f.photoAide = h('p', { class: 'sig4cem-photo-aide sig4cem-hidden' });
    f.photoAide.innerHTML = '<span class="sig4cem-photo-aide__ic" aria-hidden="true">i</span><span>Touchez une photo pour en faire la couverture. Touchez la médaille pour cadrer sa vignette (carte et listes).</span>';
    f.photoTitre = h('span', { text: 'Photos' });
    f.fields = h('div', { class: 'sig4cem-hidden' },
      this._cadre('etiquette', 'Identification',
        h('div', { class: 'sig4cem-row sig4cem-row--titre' }, f.titre),
        this._row('Type', f.type, 'sig4cem-f-type'),
        f.domaineRow,
        this._row("Date d'observation", f.date, 'sig4cem-f-date')),
      this._cadre('photo', f.photoTitre,
        h('div', { class: 'sig4cem-photo-buttons' }, f.btnCamera, f.btnFiles), f.camera, f.files, f.photoList, f.photoAide),
      this._cadre('texte', 'Description', f.description),
      this._cadre('repere', 'Localisation',
        this._row('Position sur la carte', h('div', { class: 'sig4cem-posfield' }, f.pin, f.pos, f.clearPos), 'sig4cem-f-pos'),
        this._row('Précision du lieu (station, niveau, local, PK…)', f.lieu, 'sig4cem-f-lieu')),
      this._cadre('personnes', 'Origine de la demande',
        this._row('Demandeur', f.demandeur, 'sig4cem-f-demandeur'),
        this._row('Référence chez le demandeur', f.refDemandeur, 'sig4cem-f-refdem')));
    f.description.setAttribute('aria-label', 'Description');
    const ico = (nom) => (window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg(nom) : '');
    f.btnCancel = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--annuler', text: 'Annuler les modifications' });
    f.btnLocal = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--primary sig4cem-btn--enr' });
    f.btnLocal.innerHTML = `${ico('enregistrerLocal')}<span>Enregistrer en local</span>`;
    f.btnSend = h('button', { type: 'button', class: 'sig4cem-btn sig4cem-btn--primary sig4cem-btn--enr' });
    f.btnSend.innerHTML = `${ico('envoyer')}<span>Enregistrer et envoyer</span>`;
    f.title = { textContent: 'Nouvelle entrée' }; // titre de l'écran, affiché dans le bandeau (src/bandeau.js)
    f.bandeau = h('div', { class: 'sig4cem-form__bandeau' });
    this.el = h('section', { class: 'sig4cem-screen sig4cem-screen--form sig4cem-hidden' },
      f.bandeau,
      f.fields,
      h('div', { class: 'sig4cem-actions' }, f.btnLocal, f.btnSend),
      f.btnCancel);
    document.getElementById('sig4cem-root').append(this.el);

    f.type.addEventListener('change', () => this._onType());
    // Modification en cours (pour demander confirmation avant d'abandonner).
    this.el.addEventListener('input', () => { this.modifie = true; });
    this.el.addEventListener('change', () => { this.modifie = true; });
    f.btnCamera.addEventListener('click', () => f.camera.click());
    f.btnFiles.addEventListener('click', () => f.files.click());
    f.pin.addEventListener('click', () => f.pos.click()); // la punaise ouvre aussi le choix du point
    for (const input of [f.camera, f.files]) {
      input.addEventListener('change', async (e) => {
        const chosen = Array.from(e.target.files);
        e.target.value = '';
        for (const file of chosen) await this._addPhoto(file);
      });
    }
  },

  /** Liste des types (un seul niveau avant le domaine ; la nature découle du type). */
  _fillTypes() {
    const f = this.f;
    f.type.textContent = '';
    f.type.add(new Option('— choisir —', ''));
    for (const t of NS.Depot.typesFor()) f.type.add(new Option(t.fr, t.code));
    this._onType();
  },

  _onType() {
    const f = this.f;
    const type = NS.Depot.type(f.type.value);
    f.domaine.textContent = '';
    const domaines = type ? NS.Depot.domainesFor(type.code) : [];
    // Même formulaire pour tous les types : le champ reste affiché, désactivé et vide quand le type n'a pas de domaine.
    f.domaine.disabled = !!type && !domaines.length;
    f.domaine.add(new Option(f.domaine.disabled ? 'Sans objet pour ce type' : type && !type.domaineObligatoire ? 'Non précisé' : '— choisir —', ''));
    for (const d of domaines) f.domaine.add(new Option(d.fr, d.code));
    f.domaineLabel.textContent = type && !type.domaineObligatoire && domaines.length ? 'Domaine technique (facultatif)' : 'Domaine technique';
  },

  async _addPhoto(file) {
    try {
      const me = AMGT4CEM_Auth.session();
      this.modifie = true;
      this.photos.push(await AMGT4CEM_Annotate.Store.add(this.entryId, file, me ? me.utilisateur.matricule : null));
      await this._renderPhotos();
    } catch (err) {
      console.error('[SIG4CEM] Photo non ajoutée :', err);
      alert(`Impossible d'ajouter cette photo : ${err.message}`);
    }
  },

  /** Photo de couverture choisie, si ce n'est pas la première : la première photo est la couverture par défaut, sans badge. */
  _couvertureId() {
    const actives = this._actives();
    return this._couvertureChoisie() || (actives[0] && actives[0].id) || null;
  },

  /** Photos non grisées (une photo grisée n'est retirée qu'à l'enregistrement). */
  _actives() {
    return this.photos.filter((m) => !this.retirees.has(m.id));
  },

  _couvertureChoisie() {
    const c = this.couverture;
    const actives = this._actives();
    return c && actives.length > 1 && actives[0].id !== c && actives.some((m) => m.id === c) ? c : null;
  },

  /**
   * Cartes photo (maquette de Jph du 01.12.2026) : photo entière à gauche (110 px), commentaire à droite, barre de trois
   * boutons égaux dessous (Annoter, Pivoter, Recadrer). Un toucher sur la photo en fait la couverture ; la médaille
   * (icône seule) marque la couverture et ouvre le cadrage de sa vignette carrée. La croix grise la photo (retrait),
   * une flèche annule ; le retrait devient définitif à l'enregistrement (local ou envoi). Tout est non destructif.
   */
  async _renderPhotos() {
    const list = this.f.photoList;
    for (const img of list.querySelectorAll('img')) if (img.src.startsWith('blob:')) URL.revokeObjectURL(img.src);
    list.textContent = '';
    const ICO = (nom) => (window.AMGT4CEM_Icones ? AMGT4CEM_Icones.svg(nom) : '');
    const nbActives = this._actives().length;
    this.f.photoTitre.textContent = this.photos.length ? `Photos (${nbActives})` : 'Photos';
    this.f.photoAide.classList.toggle('sig4cem-hidden', nbActives < 1);
    for (const [i, meta] of this.photos.entries()) {
      const record = await AMGT4CEM_Annotate.Store.get(meta.id);
      if (!record) continue;
      const retiree = this.retirees.has(meta.id);
      const estCouverture = !retiree && this._couvertureId() === meta.id;
      // Croix (retirer) ou flèche (annuler le retrait).
      const rm = h('button', { type: 'button', class: `sig4cem-photo__rm${retiree ? ' sig4cem-photo__rm--retour' : ''}`,
        title: retiree ? 'Annuler le retrait de cette photo' : 'Retirer cette photo', 'aria-label': retiree ? 'Annuler le retrait de cette photo' : 'Retirer cette photo' });
      rm.innerHTML = retiree ? ICO('annuler') : '✕';
      rm.addEventListener('click', async (e) => {
        e.stopPropagation();
        this.modifie = true;
        if (retiree) this.retirees.delete(meta.id); else this.retirees.add(meta.id);
        await this._renderPhotos();
      });
      // La photo vue à travers sa mise en page ; les annotations sont un calque transparent superposé, jamais fondu dans la photo.
      const vueBlob = record.mep && AMGT4CEM_Annotate.vue ? await AMGT4CEM_Annotate.vue(record.blob, record.mep, 400) : record.blob;
      const thumb = h('span', { class: 'sig4cem-photo',
        title: retiree ? 'Photo retirée à l\'enregistrement' : estCouverture ? 'Photo de couverture' : 'Toucher pour en faire la photo de couverture' },
      h('img', { src: URL.createObjectURL(vueBlob), alt: `Photo ${i + 1}` }));
      if (!retiree) { thumb.setAttribute('role', 'button'); thumb.tabIndex = 0; }
      if (record.annot) thumb.append(h('img', { class: 'sig4cem-photo__overlay', src: URL.createObjectURL(record.annot), alt: '' }));
      thumb.append(rm);
      if (!retiree) {
        const choisir = async () => {
          if (estCouverture) return;
          this.modifie = true;
          this.couverture = this._actives()[0] && this._actives()[0].id === meta.id ? null : meta.id;
          await this._renderPhotos();
        };
        thumb.addEventListener('click', choisir);
        thumb.addEventListener('keydown', (e) => { if (e.key === 'Enter' || e.key === ' ') { e.preventDefault(); choisir(); } });
      }
      if (estCouverture) {
        // Médaille : couverture active ; un toucher ouvre le cadrage de la vignette carrée (indépendant du cadrage de la photo).
        const badge = h('button', { type: 'button', class: 'sig4cem-photo__badge', title: 'Photo de couverture : cadrer sa vignette (carte et listes)', 'aria-label': 'Cadrer la vignette de la photo de couverture' });
        badge.addEventListener('click', async (e) => {
          e.stopPropagation();
          if (!window.AMGT4CEM_PhotosVue) return;
          const v = await AMGT4CEM_PhotosVue.cadrer(record.blob, record.mep || null, this._cadrage());
          if (v == null) return;
          this.couvertureCadrage = v;
          this.cadrageDe = meta.id;
          this.modifie = true;
        });
        thumb.append(badge);
      }
      const outil = (cls, libelle, titre, icone) => {
        const b = h('button', { type: 'button', class: `sig4cem-outil ${cls}`, title: titre, 'aria-label': titre });
        b.innerHTML = `${icone}<span>${libelle}</span>`;
        b.disabled = retiree;
        return b;
      };
      const edit = outil('sig4cem-outil--annoter', 'Annoter', record.annot ? 'Modifier les annotations' : 'Annoter la photo', '<span class="annotate-ic annotate-ic--crayon" aria-hidden="true"></span>');
      edit.addEventListener('click', () => {
        if ((record.annotV || 0) > 1 && !window.confirm('Ces annotations ont été enregistrées avec une version plus récente de l\'application : les modifier ici risque d\'en perdre une partie. Continuer ?')) return;
        ouvrirEditeur();
      });
      // Pivoter / recadrer : la photo d'origine n'est pas touchée ; le calque d'annotations est recalculé dans le nouveau cadre.
      const appliquerMep = async (mep) => {
        this.modifie = true;
        await AMGT4CEM_Annotate.Store.setMep(meta.id, mep);
        if (record.traits && record.traits.length) {
          const png = await AMGT4CEM_Annotate.overlayPng(record.traits, meta.largeur, meta.hauteur, mep);
          meta.annotation = await AMGT4CEM_Annotate.Store.setAnnotations(meta.id, record.traits, png);
        }
        await this._renderPhotos();
      };
      const ouvrirEditeur = (o) => AMGT4CEM_Annotate.open(record.blob, record.traits || [], async (traits, mep) => {
        this.modifie = true;
        await AMGT4CEM_Annotate.Store.setMep(meta.id, mep);
        const png = await AMGT4CEM_Annotate.overlayPng(traits, meta.largeur, meta.hauteur, mep);
        meta.annotation = await AMGT4CEM_Annotate.Store.setAnnotations(meta.id, traits, png);
        await this._renderPhotos();
      }, record.mep || null, o ? { outil: o } : null);
      const rot = outil('sig4cem-outil--pivoter', 'Pivoter', 'Pivoter de 90° dans le sens horaire', '<span class="annotate-ic annotate-ic--rot-horaire" aria-hidden="true"></span>');
      rot.addEventListener('click', () => appliquerMep(AMGT4CEM_Annotate.pivoterMep(record.mep || null, 1, meta.largeur, meta.hauteur)));
      const crop = outil('sig4cem-outil--recadrer', 'Recadrer', 'Recadrer la photo', '<svg viewBox="0 0 24 24" width="23" height="23" aria-hidden="true" fill="none" stroke="currentColor" stroke-width="0.835" stroke-linecap="round" stroke-linejoin="round"><path d="M7 2.5v14.5h14.5"/><path d="M2.5 7H17v14.5"/></svg>');
      crop.addEventListener('click', () => ouvrirEditeur('mep'));
      const comment = h('textarea', { class: 'sig4cem-photo__comment', rows: '3', maxlength: '500', placeholder: 'Commentaire sur cette photo (facultatif)', 'aria-label': `Commentaire de la photo ${i + 1}` });
      comment.value = meta.commentaire || '';
      comment.disabled = retiree;
      comment.addEventListener('input', () => { meta.commentaire = comment.value; });
      const carte = h('div', { class: `sig4cem-photo-card${estCouverture ? ' sig4cem-photo-card--couverture' : ''}${retiree ? ' sig4cem-photo-card--retiree' : ''}` },
        h('div', { class: 'sig4cem-photo-card__haut' }, thumb,
          h('div', { class: 'sig4cem-photo-card__texte' }, h('span', { class: 'sig4cem-photo-card__num', text: `Photo ${String(i + 1).padStart(2, '0')}` }), comment)),
        h('div', { class: 'sig4cem-outils' }, edit, rot, crop));
      if (retiree) carte.append(h('p', { class: 'sig4cem-photo-card__retrait', text: "Photo retirée à l'enregistrement. Flèche : annuler." }));
      list.append(carte);
    }
  },

  /** Cadrage de la vignette, s'il a été choisi pour la photo qui est la couverture maintenant ; sinon centre (null). */
  _cadrage() {
    return typeof this.couvertureCadrage === 'number' && this.cadrageDe === this._couvertureId() ? this.couvertureCadrage : null;
  },

  _showPosition() {
    const p = this.position;
    this.f.pos.value = p ? `X ${AMGT4CEM_CRS.formatCoord(p.x)} · Y ${AMGT4CEM_CRS.formatCoord(p.y)}` : '';
    this.f.pos.placeholder = 'Pointer sur la carte (facultatif, fortement conseillé)';
    this.f.clearPos.classList.toggle('sig4cem-hidden', !p);
  },

  /** Données du formulaire, ou null (message à l'écran) si un champ obligatoire manque. */
  _collect() {
    const f = this.f;
    const D = NS.Depot;
    const type = D.type(f.type.value);
    if (!type) { alert('Merci de choisir le type.'); return null; }
    if (type.domaineObligatoire && NS.Depot.domainesFor(type.code).length && !f.domaine.value) { alert('Merci de choisir le domaine technique.'); return null; }
    if (!f.titre.value.trim()) { alert('Merci de donner un titre.'); return null; }
    if (!f.date.value) { alert("Merci de renseigner la date d'observation."); return null; }
    if (!this.position && !confirm("Aucune position n'est pointée sur la carte. C'est facultatif mais fortement conseillé : enregistrer quand même ?")) return null;
    return {
      id: this.entryId,
      flux: 'STANDARD', // plus de flux séparé : champ conservé pour le schéma d'échange et le serveur de dépôt
      nature: type.nature,
      type: type.code,
      domaine: f.domaine.value || null,
      titre: f.titre.value.trim(),
      label: D.buildLabel(type.code, f.domaine.value),
      x: this.position ? this.position.x : null,
      y: this.position ? this.position.y : null,
      dateObservation: f.date.value,
      lieu: f.lieu.value.trim(),
      demandeur: f.demandeur.value.trim(),
      referenceDemandeur: f.refDemandeur.value.trim(),
      description: f.description.value.trim(),
      pieces: this._actives().map((m) => ({ ...m, commentaire: (m.commentaire || '').trim() })),
      couverture: this._couvertureChoisie(),
      couvertureCadrage: this._cadrage(),
      ...(this.editing ? { creeLe: this.editing.creeLe } : {}),
    };
  },

  /**
   * Ouvre le formulaire pour une nouvelle entrée (`reuse` : revenir du choix de position sans tout effacer),
   * ou pour une entrée déjà enregistrée (`entry` : brouillon ou envoi en attente rouvert depuis une liste).
   */
  /** Bandeau de la charte : « Saisie › [liste d'origine] › Modifier l'entrée … ». « Saisie » abandonne et ramène au menu ;
   *  la liste d'origine (ou « … ») fait comme « Annuler les modifications ». Confirmation si quelque chose a changé. */
  _bandeau(fil) {
    const nouveau = AMGT4CEM_Bandeau.creer({
      onglet: 'signal',
      racine: { nom: 'Saisie', aller: () => this.annuler('menu') },
      chemin: fil && fil.length ? fil : [],
      actuel: this.f.title.textContent,
    });
    this.f.bandeau.replaceChildren(nouveau);
  },

  open({ entryId, position, reuse, entry, onSave, onChangePosition, onCancel, fil }) {
    this._build();
    const f = this.f;
    if (!reuse) {
      this.editing = entry || null;
      this.retirees = new Set(); // photos grisées : retirées pour de bon à l'enregistrement
      this.modifie = false;
      this.entryId = entry ? entry.id : entryId;
      this.photos = entry ? (entry.pieces || []).map((m) => ({ ...m })) : [];
      this.couverture = entry && entry.couverture ? entry.couverture : null;
      this.couvertureCadrage = entry && typeof entry.couvertureCadrage === 'number' ? entry.couvertureCadrage : null;
      this.cadrageDe = this._couvertureId(); // le cadrage enregistré vaut pour la couverture enregistrée
      f.title.textContent = entry ? `Modifier l'entrée${entry.reference ? ` ${entry.reference}` : ''}` : 'Nouvelle entrée';
      this._fil = fil || [];
      this._bandeau(this._fil);
      f.fields.classList.remove('sig4cem-hidden');
      this._fillTypes();
      if (entry) {
        // Un type abandonné (vocabulaire) n'est plus proposé, mais une entrée qui le porte doit rester modifiable.
        if (!Array.from(f.type.options).some((o) => o.value === entry.type) && NS.Depot.type(entry.type)) {
          f.type.add(new Option(`${NS.Depot.type(entry.type).fr} (ancien)`, entry.type));
        }
        f.type.value = entry.type;
        this._onType();
        f.domaine.value = entry.domaine || '';
      }
      f.date.value = entry ? entry.dateObservation : NS.Depot.today();
      for (const k of ['titre', 'lieu', 'demandeur', 'refDemandeur', 'description']) {
        const keys = { titre: 'titre', lieu: 'lieu', demandeur: 'demandeur', refDemandeur: 'referenceDemandeur', description: 'description' };
        f[k].value = entry ? (entry[keys[k]] || '') : '';
      }
      this._renderPhotos();
    }
    this.position = position;
    this._showPosition();
    this.el.classList.remove('sig4cem-hidden');
    f.pos.onclick = () => onChangePosition();
    f.clearPos.onclick = () => { this.position = null; this._showPosition(); };
    // Abandon (bouton « Annuler les modifications », bandeau, touche « retour ») ; `destination` 'menu' : retour au menu Saisie.
    // @returns {Promise<boolean>} false si l'agent renonce à abandonner.
    this.annuler = async (destination) => {
      if (this.editing && this.modifie && !confirm('Abandonner les modifications de cette entrée ?')) return false;
      if (this.editing) {
        // Entrée déjà enregistrée : annuler ne supprime rien de ce qui existait ; seules les photos ajoutées pendant cette modification partent.
        const kept = new Set((this.editing.pieces || []).map((m) => m.id));
        for (const m of this.photos) if (!kept.has(m.id)) { try { await AMGT4CEM_Annotate.Store.remove(m.id); } catch (err) { console.warn('[SIG4CEM] Photo non supprimée :', err); } }
        onCancel(destination);
        return true;
      }
      if (this.photos.length && !confirm('Abandonner cette entrée et ses photos ?')) return false;
      try { await AMGT4CEM_Annotate.Store.removeForPoint(this.entryId); } catch (err) { console.warn('[SIG4CEM] Photos non supprimées :', err); }
      onCancel(destination);
      return true;
    };
    f.btnCancel.onclick = () => this.annuler();
    const save = (send) => async () => {
      const data = this._collect();
      if (!data) return;
      f.btnLocal.disabled = f.btnSend.disabled = true;
      try {
        const saved = await onSave(data, { send });
        if (saved === false) return; // enregistrement refusé : rien n'est supprimé
        // Retrait définitif des photos grisées, une fois l'enregistrement (local ou envoi) accepté.
        for (const id of this.retirees) { try { await AMGT4CEM_Annotate.Store.remove(id); } catch (err) { console.warn('[SIG4CEM] Photo non supprimée :', err); } }
        this.photos = this._actives();
        this.retirees = new Set();
      } finally { f.btnLocal.disabled = f.btnSend.disabled = false; }
    };
    f.btnLocal.onclick = save(false);
    f.btnSend.onclick = save(true);
  },

  close() {
    if (this.el) this.el.classList.add('sig4cem-hidden');
  },
};
})();
