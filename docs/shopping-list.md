# La liste de courses

La page `/liste` garde une liste d’articles écrits librement et la recherche en une fois dans les magasins choisis. Rien
n’est demandé à une enseigne avant « Rechercher la liste dans mes magasins », et rien n’est recherché deux fois le même jour.

L’affichage des résultats article par article n’est pas encore là : sous la liste, une ligne par article dit seulement combien
de produits ont été lus, dans combien de magasins, avec un lien vers la recherche de son nom (`public/app/list-read.js`).

## La liste

- **Un article** est un texte libre, recherché tel quel, et jusqu’à 5 **mots-clés** : d’autres recherches essayées pour le
  même article. Nom et mots-clés ont au moins deux caractères, comme toute recherche. Deux articles n’ont pas le même nom ;
  une recherche qui revient dans deux articles n’est faite qu’une fois.
- **Limites** : celles du panier (100 articles, noms de 80 caractères). L’identifiant d’un article est celui qu’aura
  l’article du [panier](basket.md) fait à partir de lui.
- **Sur l’appareil** : `price-checker.list` (`localStorage`) contient `{ v: 1, items: [{ id, name, words }] }`. Un article ou
  un mot-clé illisible est écarté seul ; une liste illisible est mise de côté sous `price-checker.list.illisible`. Chaque
  action relit la liste enregistrée : un onglet n’écrase pas le travail d’un autre. Rien n’est envoyé au Worker.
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
- **Arrêter** est possible à tout moment : ce qui a été lu reste.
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
l’une après l’autre. Avec une extension sans `batch`, les mêmes recherches partent une à une avec `query`, dans le même ordre.

## Les résultats d’un article

`itemResults` (`public/app/list-results.js`) réunit ce que les recherches d’un article ont montré : pour chaque magasin, un
seul résultat où chaque produit n’est qu’une fois, tel qu’il a été lu en dernier, avec sa date. Il se donne tel quel à
`byProduct` et à l’affichage des résultats. `read` dit combien des recherches de l’article ont été lues dans ce magasin :
moins que `searches`, la liste de ses produits est incomplète ; un magasin absent n’a rien lu. `keptSearches`
(`public/app/kept-results.js`) relit pour cela ce qui est gardé de plusieurs recherches.

## Limites

- Lu « aujourd’hui » suit l’horloge de l’appareil. Pour relire le jour même une recherche déjà lue, passer par la page Produits.
- Si le navigateur refuse de garder les résultats, ils ne valent que tant que la page reste ouverte.
- Vérifié avec une extension simulée et des produits inventés : ni le contrat par groupes dans une extension réelle, ni un
  site d’enseigne n’ont été essayés.
