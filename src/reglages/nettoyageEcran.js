/**
 * Réglages > Administration temporaire > « Nettoyage du stockage » (droit « utilisateurs »).
 * Propose les fichiers R2 dont l'application n'a plus besoin, les met d'abord à la corbeille (restaurable pendant 30 jours),
 * puis les efface pour de bon (après 30 jours, ou sur demande avec la confirmation « EFFACER »).
 * Le serveur choisit lui-même les fichiers de chaque groupe : cet écran n'envoie jamais de nom de fichier (POST /admin/nettoyage/…).
 */
(function () {
const h = (tag, attrs, ...kids) => {
  const n = document.createElement(tag);
  for (const [k, v] of Object.entries(attrs || {})) {
    if (k === 'class') n.className = v; else if (k === 'text') n.textContent = v; else n.setAttribute(k, v);
  }
  for (const c of kids) if (c) n.append(c);
  return n;
};

function taille(o) {
  if (o < 1024) return `${o} o`;
  if (o < 1048576) return `${(o / 1024).toFixed(1).replace('.', ',')} Ko`;
  return `${(o / 1048576).toFixed(1).replace('.', ',')} Mo`;
}
const pluriel = (n, mot) => `${n} ${mot}${n > 1 ? 's' : ''}`;
const p2 = (n) => String(n).padStart(2, '0');
function quand(d) {
  if (!(d instanceof Date) || Number.isNaN(d.getTime())) return '';
  return `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()} ${p2(d.getHours())}:${p2(d.getMinutes())}`;
}
const jour = (iso) => { const d = new Date(iso); return Number.isNaN(d.getTime()) ? '' : `${p2(d.getDate())}/${p2(d.getMonth() + 1)}/${d.getFullYear()}`; };

const ACTIONS = { corbeille: 'mis à la corbeille', restauration: 'restauré', effacement: 'effacé pour de bon', purge30j: 'effacé après 30 jours' };

/** « 20261216T173000Z_corbeille_M-1_3_abc » -> « 16/12/2026 18:30 · mis à la corbeille · M-1 · 3 fichiers » */
function ligneJournal(nom) {
  const m = /^(\d{4})(\d{2})(\d{2})T(\d{2})(\d{2})(\d{2})Z_([a-z0-9]+)_([^_]*)_(\d+)/.exec(nom);
  if (!m) return nom;
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3], +m[4], +m[5], +m[6]));
  return `${quand(d)} · ${ACTIONS[m[7]] || m[7]} · ${m[8]} · ${pluriel(+m[9], 'fichier')}`;
}

async function monter(conteneur) {
  conteneur.replaceChildren();
  const statut = h('p', { class: 'rgl-statut', text: 'Lecture du stockage…' });
  const corps = h('div', {});
  conteneur.append(statut, corps);
  const dire = (t, type) => { statut.className = `rgl-statut${type ? ` rgl-statut--${type}` : ''}`; statut.textContent = t; };
  const appel = (chemin, body) => AMGT4CEM_Auth.call(chemin, body ? { method: 'POST', body } : undefined);

  async function afficher() {
    corps.replaceChildren();
    let a;
    try { a = await appel('/admin/nettoyage'); } catch (err) { dire(`Lecture impossible : ${err.message}`, 'erreur'); return null; }
    const nbProposes = a.groupes.reduce((s, g) => s + g.fichiers, 0);
    const nbCorbeille = a.corbeille.reduce((s, l) => s + l.fichiers, 0);
    dire(`${pluriel(nbProposes, 'fichier')} à proposer · ${pluriel(nbCorbeille, 'fichier')} dans la corbeille`, nbProposes || nbCorbeille ? '' : 'ok');

    corps.append(h('p', { class: 'rgl-note', text: `Rien n'est effacé tout de suite : les fichiers vont d'abord à la corbeille, où ils restent ${a.delaiJours} jours et peuvent être remis à leur place. Ils sont effacés pour de bon au bout de ${a.delaiJours} jours (à l'ouverture de cet écran) ou sur demande.` }));

    // ---- fichiers proposés
    corps.append(h('h3', { class: 'rgl-sous-titre', text: 'À mettre à la corbeille' }));
    const cases = [];
    for (const g of a.groupes) {
      const c = h('input', { type: 'checkbox', class: 'rgl-iz__case', 'aria-label': g.titre });
      c.dataset.id = g.id;
      c.disabled = !g.fichiers;
      c.checked = !!g.precoche && g.fichiers > 0;
      cases.push(c);
      const detail = g.fichiers ? `${pluriel(g.fichiers, 'fichier')} · ${taille(g.octets)}` : 'rien à proposer';
      const corpsLigne = h('span', { class: 'rgl-row__body' },
        h('span', { class: 'rgl-row__text', text: g.titre }),
        h('span', { class: 'rgl-row__aide', text: detail }),
        h('span', { class: 'rgl-row__aide', text: g.aide }));
      corps.append(h('label', { class: 'rgl-row nt-ligne' }, c, corpsLigne));
      if (g.exemples && g.exemples.length) {
        const det = h('details', { class: 'nt-det' }, h('summary', { text: 'Voir les premiers fichiers' }), h('ul', {}, ...g.exemples.map((e) => h('li', { text: e }))));
        corps.append(det);
      }
    }
    const aMettre = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary' }, h('span', { class: 'nt-ic', 'aria-hidden': 'true' }), h('span', { text: ' Mettre à la corbeille' }));
    const majBouton = () => { aMettre.disabled = !cases.some((c) => c.checked && !c.disabled); };
    cases.forEach((c) => c.addEventListener('change', majBouton));
    majBouton();
    aMettre.addEventListener('click', async () => {
      const choisis = cases.filter((c) => c.checked && !c.disabled).map((c) => c.dataset.id);
      const n = a.groupes.filter((g) => choisis.includes(g.id)).reduce((s, g) => s + g.fichiers, 0);
      if (!choisis.length || !confirm(`Mettre ${pluriel(n, 'fichier')} à la corbeille ?\n\nIls restent ${a.delaiJours} jours dans la corbeille et peuvent être restaurés.`)) return;
      aMettre.disabled = true;
      let lot; let deplaces = 0;
      try {
        for (let i = 0; i < 200; i++) {
          dire(`Mise à la corbeille… ${deplaces} sur ${n}`);
          const r = await appel('/admin/nettoyage/corbeille', { groupes: choisis, lot });
          lot = r.lot; deplaces += r.deplaces;
          if (!r.restant) break;
          if (!r.deplaces) throw new Error('Aucun fichier déplacé : opération arrêtée.');
        }
        await afficher();
        dire(`${pluriel(deplaces, 'fichier')} mis à la corbeille.`, 'ok');
      } catch (err) {
        await afficher();
        dire(`${pluriel(deplaces, 'fichier')} mis à la corbeille, puis : ${err.message}`, 'erreur');
      }
    });
    corps.append(h('div', { class: 'rgl-actions' }, aMettre));

    // ---- corbeille
    corps.append(h('h3', { class: 'rgl-sous-titre', text: 'Corbeille' }));
    if (!a.corbeille.length) corps.append(h('p', { class: 'rgl-note', text: 'La corbeille est vide.' }));
    for (const l of a.corbeille) {
      const bouton = h('button', { type: 'button', class: 'rgl-btn', text: 'Restaurer' });
      bouton.addEventListener('click', async () => {
        bouton.disabled = true;
        let remis = 0; const conflits = []; let suite = null;
        try {
          do {
            dire(`Restauration… ${remis} fichiers`);
            const r = await appel('/admin/nettoyage/restaurer', { lot: l.lot, suite });
            remis += r.restaures; conflits.push(...r.conflits); suite = r.suite;
          } while (suite);
          await afficher();
          dire(`${pluriel(remis, 'fichier')} restauré${remis > 1 ? 's' : ''}.${conflits.length ? ` ${pluriel(conflits.length, 'fichier')} non remis : un fichier existe déjà à leur place (ils restent dans la corbeille).` : ''}`, conflits.length ? 'erreur' : 'ok');
        } catch (err) { dire(`${remis} fichiers restaurés, puis : ${err.message}`, 'erreur'); bouton.disabled = false; }
      });
      corps.append(h('div', { class: 'rgl-row' },
        h('span', { class: 'rgl-row__body' },
          h('span', { class: 'rgl-row__text', text: `Lot du ${quand(new Date(l.le))}` }),
          h('span', { class: 'rgl-row__aide', text: `${pluriel(l.fichiers, 'fichier')} · ${taille(l.octets)}${l.par ? ` · ${l.par}` : ''}` }),
          h('span', { class: 'rgl-row__aide', text: `Effacement définitif le ${jour(l.expireLe)}` })),
        bouton));
    }
    if (a.corbeille.length) {
      const champ = h('input', { type: 'text', class: 'rgl-input', autocomplete: 'off', autocapitalize: 'characters', 'aria-label': 'Confirmation', placeholder: 'Écrire EFFACER' });
      const vider = h('button', { type: 'button', class: 'rgl-btn rgl-btn--primary', text: 'Vider la corbeille maintenant' });
      vider.disabled = true;
      champ.addEventListener('input', () => { vider.disabled = champ.value.trim() !== 'EFFACER'; });
      vider.addEventListener('click', async () => {
        vider.disabled = true; champ.disabled = true;
        let effaces = 0;
        try {
          for (let i = 0; i < 100; i++) {
            dire(`Effacement… ${effaces} fichiers`);
            const r = await appel('/admin/nettoyage/vider', { confirmation: 'EFFACER' });
            effaces += r.effaces;
            if (!r.restant) break;
          }
          await afficher();
          dire(`${pluriel(effaces, 'fichier')} effacé${effaces > 1 ? 's' : ''} pour de bon.`, 'ok');
        } catch (err) { dire(`${effaces} fichiers effacés, puis : ${err.message}`, 'erreur'); vider.disabled = false; champ.disabled = false; }
      });
      corps.append(h('p', { class: 'rgl-note', text: 'Effacer pour de bon : impossible à annuler.' }), h('div', { class: 'rgl-actions' }, champ, vider));
    }

    // ---- journal et garde-fous
    corps.append(h('h3', { class: 'rgl-sous-titre', text: 'Journal' }));
    if (!a.journal.length) corps.append(h('p', { class: 'rgl-note', text: 'Aucune opération pour l\'instant.' }));
    else corps.append(h('ul', { class: 'nt-journal' }, ...a.journal.map((j) => h('li', { text: ligneJournal(j) }))));
    corps.append(
      h('h3', { class: 'rgl-sous-titre', text: 'Jamais touché' }),
      h('p', { class: 'rgl-note', text: 'Comptes, compteurs et sécurité, fichiers en cours (shapefile et ses versions, attributs, zones dessinées, fiches), données publiques, journaux. Le serveur refuse de les déplacer, même si on le lui demande.' }));
    return a;
  }
  await afficher();
}

window.AMGT4CEM_NettoyageEcran = { id: 'nettoyage', titre: 'Nettoyage du stockage', monter };
})();
