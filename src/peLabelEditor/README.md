# Plugin : éditeur d'étiquettes (références de planche, numéros d'interstation)

**Un seul mode édition** pour deux types d'étiquettes :

- les **références de planche** (ex. « 1000-236 ») : placer et orienter chacune
  par rapport au cadre de sa planche, en choisissant des points précis plutôt
  qu'en glissant au jugé (procédure en 4 choix ci-dessous) ;
- les **numéros d'interstation** (couche « Numéros interstation », texte
  souligné relié au centre de son tronçon) : déplacer le texte et choisir le
  tronçon auquel il se raccroche (voir « Numéros d'interstation »).

**Accès** : Réglages > Adaptations de plans > Étiquettes de plans >
« Modifier les étiquettes de planche et de tronçon » (adresse
`?page=carto&etiquettes=1`). Droit **plans** exigé ; aucun code.

**Écran** (03/12/2026) : en haut, le bandeau de l'étape en cours (titre,
consigne, **?** pour l'aide, **Annuler** et **Suivant** / **Terminer**, puis
**Retour**, **Position d'origine** et **Supprimer** quand ils servent) ; en
bas, **Enregistrer**, **Défaire**, **Ajouter**, **Quitter**. Les boutons ronds
de la carte sont masqués. Les couches « Plans d'ensemble » et « Numéros
interstation » sont affichées d'office, et remises comme avant à la sortie.

**Geste commun** : un **premier toucher** (ou clic) sélectionne l'étiquette, le
**second** lance sa modification.

**Infobulles désactivées** pendant l'édition (elles reviennent à la sortie).

## Références de planche

1. Ouvrir le mode édition (voir ci-dessus).
2. Toucher le texte d'une référence pour la sélectionner, puis le toucher à
   nouveau : la modification commence, en quatre étapes :
   1. **Point de référence du texte** : l'un des **8 points** de sa boîte,
      affichés sur le texte — 4 coins et 4 milieux de bord.
   2. **Point d'ancrage sur la planche** : un point remarquable du cadre,
      dans cet ordre de priorité, chacun avec sa forme :
      1. les **sommets** du polygone (pastille carrée foncée) ;
      2. le **centre de chaque côté** du polygone (pastille carrée foncée) ;
      3. les **intersections** avec d'autres planches (pastille ronde avec
         deux diamètres en X) ;
      4. le **centre de chaque segment** du cadre que délimitent les points
         des catégories 1 **et** 3 (pastille ronde plus petite et plus claire).

      Un point n'est ajouté que s'il a une valeur ajoutée : aucun autre
      point remarquable à moins de **5 m** (échelle réelle du plan) — en cas
      de doute, la catégorie la plus prioritaire l'emporte. Le point de
      référence est posé sur le point choisi.
   3. **Second point de référence du texte** : un autre des 8 points.
   4. **Autre point remarquable de la planche**.

   L'orientation en découle : le point de référence (posé sur l'ancre), le
   second point de référence et le point remarquable de l'étape 4 sont
   **alignés** par la **rotation la moins grande** de la boîte de texte
   (valeur absolue minimale depuis l'horizontale : le texte reste lisible,
   jamais à l'envers). Un trait pointillé bleu montre la droite d'alignement.
3. **Suivant** passe à l'étape suivante (choisir un point y passe aussi),
   **Retour** annule le dernier choix, **Position d'origine** revient à l'état
   du début, **Annuler** abandonne, **Terminer** (dernière étape) garde le
   résultat, à enregistrer ensuite.

**Couleur des étiquettes repositionnées.** En mode édition (page du
plugin), une étiquette repositionnée — au moins les points 1 et 2
choisis — s'affiche dans la couleur **chromatiquement opposée** à sa
couleur d'origine (teinte + 180° : l'orange #ff7f00 devient un bleu), pour
repérer d'un coup d'œil celles qui ont été modifiées. La page normale de
l'application, qui ne charge pas le plugin, garde la couleur d'origine.

Si seuls les points 1 et 2 sont choisis, l'étiquette est déplacée mais garde
son orientation d'origine.

Le point de référence reste collé à son ancre à tous les niveaux de zoom (le
texte pousse à partir de ce point), et l'alignement aussi : la rotation est
recalculée avec la taille réelle de la boîte, dont le rapport
largeur/hauteur ne change pas avec le zoom.

## Numéros d'interstation

Deux étapes :

1. **Déplacer le texte** : appuyer n'importe où sur la carte (souris ou doigt)
   et glisser ; le texte suit le même trajet. La carte est figée.
2. **Choisir le tronçon** (**Suivant**) : toucher un tunnel. L'axe du tronçon
   actuel est en violet ; sans choix, le tunnel le plus proche s'applique.

## Supprimer, créer, défaire

- **Supprimer** : sélectionner l'étiquette, **Supprimer**, confirmer.
- **Ajouter** : étiquette de planche (toucher la planche, puis les quatre
  choix) ou de tronçon (saisir le numéro, puis les deux étapes).
- **Défaire** annule la dernière opération de la session, une à la fois.
- Rien n'est partagé avant **Enregistrer**. **Quitter** avertit s'il reste des
  modifications et revient à Adaptations de plans.

## Enregistrement (R2)

Le serveur de dépôt (`workers/depot`, droit **plans**) écrit :

- `prive/attributs/reperes-planches.json` : clé `<identifiant P>#<rang>`,
  valeur `{ r1, a1, r2, a2, ref }` (Lambert 72) ; le texte affiché est la
  référence actuelle de la planche, `ref` n'est qu'un secours ;
- `prive/attributs/numeros-interstation.json` : clé `<numéro>#<rang>`,
  valeur `{ x, y, tunnel }` ;
- `prive/attributs/reperes-troncons.json` : triangles des repères de tronçon,
  copiés au premier enregistrement (pas d'éditeur).

La version précédente est archivée (`prive/attributs/archive/<nom>/`, même
règle de conservation que les attributs). Un enregistrement est refusé si
quelqu'un d'autre a écrit entre-temps.

Les comptes connectés lisent R2 dès que le fichier y est ; sinon, la copie du
dépôt (`data/plans-patrimoine/`), qui n'est **plus mise à jour**. Hors ligne ou
si R2 ne répond pas, c'est aussi cette copie qui s'affiche.

## Fichiers

- `pe-label-editor.css` — styles du bandeau, de la barre du bas et des points.
- `pe-label-editor.js` — logique (voir l'en-tête du fichier).
