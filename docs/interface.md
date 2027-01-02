# L’interface

Le site tient dans un document, `public/index.html`. Il a trois lieux, toujours à portée : « Ma liste », « Où acheter » et
« Magasins ». Ce document dit comment ils sont faits, et comment ajouter un écran sans défaire le reste.

## Trois lieux

| Lieu | Ce qu’on y fait | Écrans |
|---|---|---|
| Ma liste | Écrire ses articles, chercher leurs prix, choisir un produit | la liste, un article, un coup d’œil à des prix |
| Où acheter | Voir où la liste coûte le moins, puis faire ses courses | la réponse, les courses par magasin |
| Magasins | Choisir les magasins où les prix sont cherchés | un seul écran |

Les trois liens sont dans l’en-tête. Sur un téléphone, ils restent en bas de la fenêtre, sous le pouce. À partir de 46 rem de
large, ils sont à côté du nom du site.

Deux pages à lire ont leur propre document : `/nouveautes` et `/tester-extension`. Elles portent le même en-tête.

## Les adresses

La vue est dans le fragment de l’adresse. `public/app/app.js` le lit.

| Adresse | Vue | Module |
|---|---|---|
| `/` | Ma liste | `public/app/view-list.js` |
| `/#article=<identifiant>` | Un article | `public/app/view-article.js` |
| `/#prix=<mots>` | Les prix de quelques mots, sans les ajouter à la liste | `public/app/view-prices.js` |
| `/#ou-acheter` | Où acheter | `public/app/view-where.js` |
| `/#courses=<magasins>`, `/#courses` | Mes courses dans ces magasins, ou toute la liste | `public/app/view-shopping.js` |
| `/#magasins` | Mes magasins | `public/app/view-stores.js` |
| `/#partage` | Partager la liste, ou arrêter | `public/app/view-share.js` |
| `/#rejoindre=<clé>` | Rejoindre une liste partagée ; la clé quitte l’adresse aussitôt lue | `public/app/view-share.js` |

- Un nom inconnu montre la liste. `#panier`, adresse d’une version précédente, montre « Où acheter ».
- `/liste` et `/produits`, adresses d’une version précédente, renvoient à `/` (`public/_redirects`).
- Ce qui suit `=` est décodé une fois par `app.js`. `#courses=` nomme les magasins par leur identité (`storeId`), séparés par une
  espace ; chaque identité est encodée, puis le tout une seconde fois (`coursesRoute`, dans `public/app/shopping.js`).
- Un lien vers `/` ne recharge pas la page : `app.js` le prend en charge. Les autres liens sont de simples `<a href="#…">`.

## Un seul document

Une recherche de prix dure : un magasin après l’autre, parfois avec une action du visiteur dans l’onglet du magasin. Avec un
document par écran, changer d’écran l’arrêtait. Ici, elle continue pendant que le visiteur va d’une vue à l’autre.

- **La session** (`public/app/session.js`) porte ce que les vues partagent : la liste, les magasins choisis, les résultats
  gardés, la recherche en cours, ce qui a échoué. Chaque vue reçoit la même.
- **Un changement, une mise à jour.** `session.on` prévient après chaque changement, une fois pour plusieurs changements de
  suite. `app.js` appelle alors `update()` des vues affichées.
- **Une vue est faite une fois**, à sa première visite, puis gardée : ce qui y était déplié le reste.
- **Ce qui arrête une recherche** : « Arrêter », quitter ou recharger le document, changer les magasins choisis.
- **Le focus** va au titre de la vue qui s’ouvre, sauf si la vue en décide autrement : de retour d’un article, il va à sa
  ligne dans la liste.

## Sur un ordinateur

À partir de 70 rem de large, trois colonnes : la liste, puis un article ou des prix, puis « Où acheter » ou « Mes courses ».
Chaque colonne défile seule. Les colonnes de côté font de 18 à 24 rem.

- Il n’y a de colonnes que si la liste a un article, ou pour `#prix=`. « Magasins » et le partage restent seuls.
- Quand l’adresse ne nomme pas d’article, la colonne du milieu montre le dernier ouvert, sinon le premier qui attend un choix,
  sinon le premier de la liste.
- Les produits d’un article deviennent un tableau, une colonne par magasin, quand deux magasins au moins en montrent et que
  la vue a la place : 30 rem de large, et 11 rem pour les produits plus 5,5 rem par magasin (`roomy`, dans
  `public/app/product-list.js`). Jamais sur un téléphone.

## Une fenêtre par-dessus

« Personnaliser » (`public/app/view-tune.js`, classes `tune-`) est la seule fenêtre du site : un `<dialog>` ouvert par `showModal()`, fait une
fois et partagé par la liste et l’article. Elle n’a pas d’adresse. Le navigateur garde le focus dedans et le rend au bouton qui l’a ouverte.
Chaque réglage compte aussitôt : Échap, la croix, un clic à côté et le bouton du bas ferment tous sans rien perdre. Sur un téléphone elle prend le bas de
l’écran, et le clavier ne s’ouvre qu’au toucher d’un champ.

## Ajouter un écran

1. Écrire `public/app/view-<nom>.js`. Il exporte `make(session, go)` et rend `{ element, bar, title, open, update }`.
   - `element` commence par son `h1`, avec `tabIndex: -1`.
   - `bar` reçoit les actions principales. Elle tient en bas de la vue ; vide, elle disparaît. Quand un magasin attend le
     visiteur et que la liste n’est pas à l’écran, `app.js` place juste au-dessus un bandeau commun, `.view-note`.
   - `open(param, from)` est appelé quand la vue s’ouvre, ou s’ouvre pour autre chose. Elle peut rendre l’élément qui prend le focus.
   - `update()` est appelé après chaque changement. Il coûte peu, ne remplace pas un nœud qui n’a pas changé (`place()` de
     `public/app/dom.js`) et ne déplace pas le focus.
   - `go(route)` change de vue ; `go('')` revient à la liste.
2. L’inscrire dans `VIEWS` et `TAB` de `app.js`, et dans `COLUMNS` s’il a sa place sur un ordinateur.
3. Lui donner son fichier dans `public/style/`, lié depuis `index.html`, avec des classes à son préfixe (`list-`, `article-`,
   `where-`, `stores-`). Ce qui est commun est dans `public/style/base.css` : boutons `.primary`, `.secondary` et `.plain`, ligne
   `.row`, pile `.stack`, carte `.card`, réponse `.answer`, champ `.field`, notes `.hint` et `.lead`, âge d’un prix `.fresh`.
4. Mettre les règles dans un module sans page ni stockage, pour les tester seules, comme `items.js`, `match.js`, `outcomes.js`
   ou `shopping.js`. La vue ne fait qu’afficher. Ce que plusieurs vues écrivent pareil est dans `public/app/words.js` (un
   prix, un nombre accordé, le nom d’un mode) et `public/app/price-age.js` (l’âge d’un prix).
5. Garder chaque accès au stockage du navigateur dans un `try` : la vue doit s’afficher quand il est refusé.
6. Éléments créés avec `el()` de `dom.js`, jamais de HTML en chaîne. Vrais boutons, liens, champs et libellés.

## Les mots

| On écrit | Pour |
|---|---|
| article | une ligne de la liste |
| produit | ce qu’un magasin vend |
| magasin | là où l’on achète ; le nom d’une marque de magasins seulement quand il faut la distinguer |
| prix, chercher les prix | ce que la recherche rapporte |
| choisir, proposé | le produit que le visiteur coche, celui que le site coche pour lui |
| paquet | ce qu’on achète, quel que soit l’emballage |
| mots cherchés, autres mots | d’autres recherches pour le même article |
| personnaliser, réglages | ce que le visiteur demande en plus aux produits d’un article |
| écarté | un produit dont il ne veut pas, toujours consultable |

On n’écrit pas à l’écran : référence, sélection, panier, enseigne, relever, lire ou lu, rayons, contenant, mots-clés.
Phrases courtes, une idée chacune, rien à lire avant les résultats.

Dans le code, `references` reste le nom des produits gardés pour un article.

Deux textes gardent ces mots parce qu’ils y ont leur sens courant : « L’extension les lit pour vous », et « aucun panier » sur
`/tester-extension`, qui parle du panier du magasin.

## Tailles

Quatre tailles de texte, et pas d’autre, dans `base.css` :

| Variable | Taille | Pour |
|---|---|---|
| `--small` | 0,875 rem | notes, précisions, âge d’un prix |
| `--body` | 1 rem | le texte |
| `--title` | 1,3125 rem | les titres |
| `--answer` | 2,25 rem | le total de la réponse |

Ce qui se touche fait au moins 2,75 rem de haut (44 px quand le texte a sa taille par défaut) : liens, boutons discrets, titres
à déplier, prix. Les boutons principaux et les champs font 3 rem (48 px), les trois liens de l’en-tête 3,25 rem, une ligne de
liste 3,5 rem. Une case à cocher se
coche par toute sa ligne. Les mesures sont en rem : elles suivent la taille du texte.

Clair et sombre viennent des variables de `base.css`. Le focus est toujours visible.

## Principes

- **La réponse d’abord.** Chaque écran commence par ce que le visiteur est venu chercher : le prix sur la ligne de l’article,
  le magasin et le total en haut de « Où acheter ». Le détail vient après.
- **Une action principale par écran.** Un seul bouton plein (`.primary`), dans la barre du bas. Les autres sont au trait ou
  en texte.
- **Le détail à la demande.** « Voir les articles », « Voir 3 autres produits », « Plus d’options » : replié
  d’abord, déplié par le visiteur, et laissé comme il l’a mis.
- **Le prix au kilo d’abord.** Les produits vont du moins cher au plus cher au kilo, au litre ou à la pièce. Ces trois
  unités ne se comparent jamais entre elles. Voir [quel produit pour un article](matching.md).
- **L’état et la sortie.** Chaque écran dit où il en est, en mots, et ce qu’on peut faire ensuite : « Réessayer »,
  « Rétablir », « Arrêter », « Essayer un autre mot ». Un état est annoncé une fois (`role="status"`). Rien n’est dit par la
  couleur seule : l’âge d’un prix est écrit, la couleur le souligne.
- **Rien ne bouge sous le doigt.** Les résultats qui arrivent changent le texte d’une ligne, pas la ligne. La page se
  recale sur ce que le visiteur lit ou touche (`steady`, dans `public/app/product-list.js`).

## Voir aussi

- [Ma liste](shopping-list.md) : l’article, son enregistrement, la recherche.
- [Quel produit pour un article](matching.md).
- [Où acheter](where-to-buy.md) : quantités, totaux, courses.
- [Liste partagée](shared-list.md) : le lien, ce qui est partagé, le serveur.
- [Chercher les prix](product-search.md) et [choisir ses magasins](store-selection.md) : les échanges avec l’extension.
