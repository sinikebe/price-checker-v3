# Choisir ses magasins

La vue « Magasins » (`/#magasins`, `public/app/view-stores.js`) remplace l’ancien volet de réglages. Elle ne demande ni prix ni
produits. Elle reste utilisable sans extension et hors ligne pour voir et retirer ses magasins.

## Première fois

Tant qu’aucun magasin n’est choisi, trois choses sont demandées l’une après l’autre :

1. L’extension : « Ajouter l’extension » mène à `/tester-extension`, « Je l’ai ajoutée » la cherche de nouveau. Ce qui ne va pas
   est dit en mots : elle ne répond pas, plusieurs répondent, elle ne convient pas, ou l’adresse d’un essai du site est à autoriser.
2. La commune : code postal et nom, 5 caractères au moins. Le bouton n’est jamais grisé : il dit ce qui manque.
3. Les magasins : « Chercher autour de moi » interroge, l’une après l’autre, toutes les enseignes que l’extension annonce pour la
   façon choisie (Drive par défaut, ou Livraison). Leurs magasins arrivent dans une seule liste, le plus proche d’abord.

## Ensuite

Les magasins choisis viennent d’abord, chacun avec « Retirer » (et « Rétablir » juste après). « Ajouter un magasin » ouvre la même
recherche. Si l’extension ne répond pas alors que des magasins sont choisis, un encadré le dit en premier, avec le moyen de l’ajouter.

## La recherche

Les règles sont dans `public/app/find-stores.js`, sans DOM, testées par `test/find-stores.test.ts`.

- Une demande à la fois (`locateStores`). Une enseigne qui échoue n’arrête pas les autres ; elle a sa ligne, avec la raison en mots
  et « Réessayer » pour elle seule. Tout s’arrête si le visiteur arrête, ici ou dans l’onglet d’un magasin, ou si l’extension s’arrête.
- Quand un site propose plusieurs communes, celle qui est la même que la saisie (code postal et nom, sans tenir compte de la casse,
  des accents ni de l’ordre) est prise d’office, une seule fois. Sinon la question est posée, avec les propositions en boutons,
  pendant que les autres enseignes continuent.
- Une fois la recherche lancée, le formulaire tient en une ligne (« 69003 Lyon · Drive · jusqu’à 5 km », « Modifier ») et les
  enseignes pour lesquelles tout va bien en une autre, pour que les magasins soient vus sans défiler.
- Quand un site attend le visiteur, l’encadré de l’étape donne le bouton vers son onglet ; si une liste est en train d’être cochée,
  elle ne bouge pas et la barre du bas le signale.
- La ligne que le visiteur a cochée, touchée ou atteinte au clavier ne bouge pas dans la fenêtre quand d’autres magasins arrivent
  ou que quelque chose change au-dessus : la page défile d’autant, ou garde la place libérée.
- « Jusqu’à N km » ne concerne que le drive (5 km par défaut). Un magasin coché reste affiché quelle que soit la distance, et la
  vue dit combien de magasins sont plus loin. La livraison n’est pas filtrée ; une destination peut être une zone de livraison.
- La recherche des magasins et celle des prix ne se font pas en même temps : le bouton des prix le dit, et une recherche de prix
  lancée ailleurs arrête celle des magasins, qui le dit aussi. Cocher un magasin n’arrête pas la recherche des magasins.

« Plus d’options » contient le choix de qui agit sur les sites des magasins (pour une extension qui le propose), la version de
l’extension, « Vérifier l’extension » et le détail de la dernière recherche.

## Données locales

`price-checker.stores` contient uniquement les choix : enseigne, clé opaque du site, mode, nom, adresse publique, services, distance
et son origine, éventuelle destination de livraison et commune de recherche. L’identité est le triplet enseigne/mode/clé, jamais le
nom ou l’adresse seuls. Les identifiants restent des chaînes, y compris leurs zéros initiaux. `price-checker.store-search` conserve
la commune et la distance. 200 magasins au plus ; une recherche de prix en prend 20.

Les choix sont enregistrés aussitôt. Si le navigateur refuse, la vue dit qu’ils ne durent que le temps de la page. Changer la commune
arrête la recherche et efface ses résultats ; les magasins cochés restent. Un magasin choisi retrouvé par une recherche est mis à jour.
La commune reste sur l’appareil et n’est transmise qu’au site des magasins, par l’extension ; elle n’est jamais envoyée au Worker.

## Contrat public de l’extension

Le `ping` fournit les capacités `store_locator` version 1. Seuls les couples enseigne/mode annoncés avec une origine connue sont
interrogés. Plusieurs extensions qui répondent empêchent toute recherche.

La demande `pc-app / locate-stores` contient un identifiant unique, le connecteur `basket_browser`, sa révision, `adapter`, `channel`,
`address` et, après confirmation, `selected_address`. L’extension répond `pc-ext / store-locations`, soit avec `kind: addresses` et les
propositions, soit avec `kind: stores`, l’adresse confirmée, les magasins, `partial`, `skipped` et `source_url`. Les réponses `aborted`
signalent un refus ou un arrêt. Une adresse de moins de 5 caractères n’est pas envoyée, et une proposition plus courte n’est pas
offerte, puisqu’elle ne pourrait pas être renvoyée. Chaque message est corrélé à la fenêtre, à son origine, à la demande, au connecteur
et à sa révision. Les champs sont bornés et recopiés explicitement ; les champs supplémentaires ne sont pas stockés.

Les cartes invalides ou d’identité contradictoire sont écartées. Les distances absentes ne deviennent pas zéro. Aucune relance
automatique : le délai de 90 secondes annule la demande, puis le site attend que l’extension ait fini, 3 secondes au plus. Les
réponses tardives sont ignorées. Les étapes de l’extension, le mode manuel
et la suspension de ce délai sont décrits avec la [recherche de produits](product-search.md#étapes-et-mode-manuel).

Le site public ne contient ni sélecteurs ni automatisation propres aux enseignes. Les tests utilisent des données inventées. Un test
de protocole simulé ne prouve pas l’accès réel à un site marchand.
