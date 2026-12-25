# La liste de courses

La page `/liste` garde une liste d’articles écrits librement et la recherche en une fois dans les magasins choisis. Rien
n’est demandé à une enseigne avant « Rechercher la liste dans mes magasins », et rien n’est recherché deux fois le même jour.

La page a deux faces : la liste à écrire, et ses résultats, une case par article. « Modifier la liste » et « Voir les résultats »
passent de l’une à l’autre. Elle s’ouvre sur les résultats si quelque chose a été lu pour la liste, et y passe dès qu’une
recherche commence.

## La liste

- **Un article** est un texte libre, recherché tel quel, et jusqu’à 5 **mots-clés** : d’autres recherches essayées pour le
  même article. Nom et mots-clés ont au moins deux caractères, comme toute recherche. Deux articles n’ont pas le même nom ;
  une recherche qui revient dans deux articles n’est faite qu’une fois.
- **Limites** : celles du panier (100 articles, noms de 80 caractères). L’identifiant d’un article est celui qu’aura
  l’article du [panier](basket.md) fait à partir de lui.
- **Sur l’appareil** : `price-checker.list` (`localStorage`) contient `{ v: 1, items: [{ id, name, words }] }`. Un article ou
  un mot-clé illisible est écarté seul ; une liste illisible est mise de côté sous `price-checker.list.illisible`. Chaque
  action relit la liste enregistrée : un onglet n’écrase pas le travail d’un autre. Rien n’est envoyé au Worker.
- **Écrire.** Le champ « Ajouter un article » reste sous l’en-tête pendant que la liste s’allonge, avec ce qui vient d’être
  fait ; la page ne bouge pas. Plusieurs lignes collées d’un coup font autant d’articles, sans leur puce, leur case ni
  leur numéro, et « Annuler l’ajout » les retire ensemble, sauf ceux modifiés depuis. De deux articles enregistrés sous
  le même nom, le premier est gardé.
- **Retirer** un article se rétablit tant que rien d’autre n’a changé. Pendant une recherche, la liste ne se modifie pas : ce
  qui est recherché est ce qui est à l’écran.

Les règles sont dans `public/app/list.js`, l’enregistrement dans `public/app/list-store.js`, la page dans
`public/app/shopping-list.js`.

## La recherche d’une liste

- **Magasin après magasin.** Toutes les recherches de la liste (noms et mots-clés, une fois chacune selon `searchKey`) sont
  faites dans un magasin avant de passer au suivant, pour que son onglet serve à toutes. 20 magasins au plus par lancement.
- **Seulement ce qui manque.** Une recherche déjà lue aujourd’hui dans un magasin n’y est pas refaite, qu’elle vienne de la
  liste ou de la page Produits. Une recherche arrêtée reprend donc où elle en était, et « Relancer » ne demande à un magasin
  que ce qui lui manque (`toSearch`, dans `public/app/list-results.js`).
- **Chaque réponse est gardée dès qu’elle arrive** dans les [résultats gardés](product-search.md#résultats-gardés), et
  renouvelle les prix du panier comme une recherche de la page Produits. Les recherches de la liste y restent tant qu’elles
  sont dans la liste.
- **Un magasin qui échoue** (refus, indisponibilité, délai dépassé, magasin passé) perd ses recherches restantes, garde sa
  raison sous son nom, et le suivant continue. Rien n’est relancé tout seul. Seuls un arrêt demandé par le visiteur, ici ou
  dans l’onglet du magasin, et une extension occupée ou arrêtée mettent fin à toute la recherche.
- **Arrêter** est possible à tout moment : ce qui a été lu reste. Un arrêt n’est pas un échec : les magasins quittés ou non
  atteints sont seulement « à lire ».
- **À la fin**, la barre du bas le dit aussi, là où est le visiteur : « Un magasin n’a pas tout lu », avec le chemin vers lui.
- **Pendant la recherche** : « Magasin 2 sur 5 », la recherche en cours, et les [étapes](product-search.md#étapes-et-mode-manuel)
  de l’extension quand elle les donne. À la fin : ce qui a été lu, et par magasin ce qui manque et pourquoi.

Le déroulement est dans `public/app/list-search.js`, sans interface.

### Contrat avec l’extension

Une extension dont le `pong` contient `search.batch = { max: 10 }` reçoit les recherches d’un magasin par groupes :

- `pc-app/search` porte `queries` (1 à `max` textes, 10 au plus) à la place de `query` ; le reste de la demande ne change pas ;
- chaque recherche donne un message `search-part` avec son `index` et les champs d’un `search-results`, contrôlés de la même
  façon ; `search-done` termine la demande ;
- un refus est l’`aborted` habituel : les parties déjà reçues restent valables ;
- le délai de 120 secondes repart à chaque partie ;
- un `index` hors de la demande ou déjà reçu, une autre forme et un message tardif sont ignorés. Une fin reçue avant toutes
  les parties vaut `invalid_response`.

Deux recherches qui se ressemblent pour les pages des enseignes (accents, majuscules, ponctuation, « œ » et « oe » : `shopLook`
dans `public/app/product-search.js`) ne sont jamais dans le même groupe : « pâte » et « pâté » sont faites toutes les deux,
l’une après l’autre. Avec une extension sans `batch`, les mêmes recherches partent une à une avec `query`, dans l’ordre de la liste.

## Les cases

Une case par article, dans l’ordre de la liste, comme dans le chariot (`public/app/list-cases.js`, règles dans
`public/app/list-case.js`).

- **Ce qu’elle dit** : le nom, le nombre de produits, le nombre de magasins qui en montrent, « ✓ 2 cochés » quand son article
  du panier a des références, « en cours… » pendant que l’une de ses recherches est lue.
- **Deux liens séparés.** Le haut de la case ouvre l’article. Son pied est le produit le moins cher : prix, prix au kilo, au
  litre ou à la pièce tel que le magasin l’écrit, magasin, et son âge s’il n’a pas été lu aujourd’hui. Il ouvre la fiche du
  produit sur le site du magasin, dans un nouvel onglet.
- **Le moins cher** (`cheapest`) est le premier du tri « prix au kilo, litre ou pièce » quand un produit a un tel prix, sinon
  le prix à payer le plus bas. Jamais un produit indisponible.
- **Jamais plus que ce qui est su.** Un magasin n’a répondu pour un article que si toutes ses recherches y ont été lues : un
  article renommé depuis, ou lu pour un seul mot-clé, n’a pas de réponse. Hors recherche, « 3 magasins · incomplet » tant
  qu’il en manque. Sans produit : « Pas encore lu », puis « Aucun produit dans 2 magasins sur 5 », et seulement quand tous
  ont répondu à tout « Aucun produit. Ajouter un mot-clé », qui ouvre les mots-clés de l’article.
- **Retour.** Revenir de l’écran d’un article, par un lien ou par le bouton du navigateur, ramène sa case en vue avec le focus.
- **Pendant la recherche**, les cases se remplissent sans déplacer celle qui a le focus, sinon la première en vue.
- **Les magasins** sont repliés sur une ligne (« 4 magasins sur 5 : tout est lu aujourd’hui », échecs et magasins à lire) ;
  un magasin dont la recherche a échoué reste visible dessous, avec sa raison et « Relancer ».

## L’écran d’un article

C’est la page Produits : `/produits?q=<nom>&article=<identifiant>`, comme pour un article du panier. Rien n’est demandé à un
magasin à l’ouverture.

- **Résultats.** Ceux de toutes les recherches de l’article, réunis par `itemResults` (`public/app/list-results.js`) à partir
  de `keptSearches` (`public/app/kept-results.js`) : pour chaque magasin, un seul résultat où chaque produit n’est qu’une
  fois, tel qu’il a été lu en dernier, avec sa date. Vues, tri et liens sont ceux de la page. `read` dit combien des
  recherches de l’article ont été lues dans un magasin : la ligne du magasin le dit quand il en manque.
- **Autour.** Une ligne « ← Liste · Article 1 sur 12 », puis ses mots-clés s’il en a, avec « Modifier ». L’article suivant est
  dans la barre du bas, dans l’ordre de la liste ; rien après le dernier.
- **Ses produits d’abord.** Le formulaire de recherche n’est là que sur demande (« Chercher à nouveau », dans la liste des
  magasins) et ne colle jamais en haut ; l’ancienneté des résultats est dite avec les magasins, les notes viennent après les
  résultats. Tant qu’aucun ordre n’a été choisi sur l’appareil, un article s’ouvre trié par prix au kilo, litre ou pièce.
  Sans aucun produit, l’écran propose d’ajouter un mot-clé et ne nomme aucune recherche.
- **Cocher** met aussitôt le produit dans l’article du panier de cet article : celui qui porte son identifiant, sinon celui
  qui porte son nom (`articleOf`), sinon un nouvel article créé avec son identifiant et son nom. Décocher le dernier produit
  retire l’article du panier ; l’article reste dans la liste. « Rétablir », ou cocher de nouveau, remet le même article à sa
  place, avec son nom, sa quantité et sa recherche (`withArticle`), tant que la page reste ouverte ; ensuite, cocher crée un
  nouvel article.
- **Chercher à nouveau** relance ce qui est dans le champ, donc son nom ; les produits de ses autres recherches restent affichés. Une
  autre recherche quitte l’article, comme pour un article du panier.
- **Depuis le chariot**, un article du panier dont l’article est dans la liste s’ouvre de la même façon. Retiré de la liste
  entre-temps, il reste ouvert comme un article du panier s’il en a un.

## Limites

- Lu « aujourd’hui » suit l’horloge de l’appareil. Pour relire le jour même une recherche déjà lue, passer par la page Produits.
- Si le navigateur refuse de garder les résultats, ils ne valent que tant que la page reste ouverte.
- Une réponse déjà en route quand le visiteur passe un magasin est perdue. L’écran d’un article ne suit pas une recherche
  faite dans un autre onglet. Un onglet resté sur la version précédente du site ne connaît pas la liste.
- À 200 % de zoom, la barre du bas prend une grande part de la fenêtre.
- Vérifié avec des produits inventés : une extension simulée, puis l’extension 0.17.0 et ses groupes sur des magasins
  simulés. Aucun site d’enseigne n’a été essayé.
