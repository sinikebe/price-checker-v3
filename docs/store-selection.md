# Choisir ses magasins

« Magasins » (`/#magasins`, `public/app/view-stores.js`) tient les magasins où les prix sont cherchés. Ils sont trouvés sur
les sites des enseignes, par l’extension. L’écran ne demande ni prix ni produits, et ne change pas la liste. Sans extension et
hors ligne, il sert encore à voir et à retirer ses magasins.

## La première fois

Tant qu’aucun magasin n’est choisi, trois étapes, une à la fois :

1. **L’extension.** Le site regarde si elle répond. Sinon : « Ajouter l’extension », qui mène à `/tester-extension`, puis
   « Je l’ai ajoutée ».
2. **La commune.** Un code postal et un nom. Elle reste sur l’appareil et ne va qu’aux sites des magasins.
3. **Les magasins.** « Chercher autour de moi » interroge toutes les enseignes ; il reste à cocher.

Ensuite, l’écran montre d’abord les magasins choisis, chacun avec « Retirer ». « Ajouter un magasin » rouvre la même recherche.

## Chercher autour de soi

- **Drive ou livraison**, puis, pour le drive, une distance : 2, 5, 10, 20 ou 50 km.
- **Un bouton pour toutes les enseignes.** Chaque enseigne que l’extension annonce pour ce mode est interrogée, une demande à
  la fois (`findStores`, dans `public/app/find-stores.js`). Une enseigne que l’extension n’annonce pas pour ce mode n’est pas
  dans la liste.
- **Une ligne par enseigne** : en attente, en cours, son nombre de magasins, « liste incomplète », ou pourquoi elle a échoué,
  avec « Réessayer ». Une enseigne qui échoue n’arrête pas les autres. « Arrêter », ou une extension qui s’arrête, met fin à
  tout ; ce qui est arrivé reste.
- **Quelle commune ?** Quand un site propose plusieurs communes, celle qui a le même code postal et le même nom que la saisie
  est prise sans question. Sinon, les propositions s’affichent en boutons, et le visiteur répond.
- **Une seule liste**, tous magasins confondus, le plus proche d’abord. Un magasin sans distance vient en dernier.
- **Cocher enregistre aussitôt.** Un magasin retiré se rétablit tant que le visiteur reste sur l’écran.
- **Au-delà de la distance.** Un drive plus loin n’est pas montré, et l’écran dit combien sont dans ce cas. La distance ne
  filtre jamais la livraison. Un magasin choisi reste affiché, si loin soit-il.
- **Changer la commune** arrête la recherche et efface ce qui avait été trouvé. Les magasins choisis restent.
- **Limites** : 200 magasins choisis au plus. Une recherche de prix en prend 20 au plus ; au-delà, l’écran demande d’en retirer.
- **En bas**, « Chercher les prix, 3 magasins » lance la recherche de la liste et y ramène.

La livraison reste séparée du drive. Une destination peut désigner une zone de livraison, pas un magasin physique. La présence
d’un magasin ne garantit pas un créneau ni la livraison à l’adresse exacte. Les distances sont celles du site, parfois depuis
une commune.

Changer ses magasins arrête une recherche de prix en cours. Pendant une recherche de prix, « Chercher autour de moi » ne
part pas : l’écran demande d’attendre sa fin, ou de l’arrêter dans « Ma liste ».

## Plus d’options

Replié en bas de l’écran : qui agit sur les sites des magasins (voir
[les étapes et le mode manuel](product-search.md#étapes-et-mode-manuel)), l’état de l’extension avec « Vérifier
l’extension », et le détail de la dernière recherche.

## Données locales

`price-checker.stores` contient uniquement les choix : enseigne, clé opaque du site, mode, nom, adresse publique, services,
distance et son origine, éventuelle destination de livraison et adresse de recherche. L’identité est le triplet
enseigne/mode/clé, jamais le nom ou l’adresse seuls. Les identifiants restent des chaînes, y compris leurs zéros initiaux.
`price-checker.store-search` conserve la commune saisie et la distance.

Un magasin choisi que la recherche retrouve est mis à jour : nom, adresse, distance. Les choix d’un autre onglet sont relus
lors d’un événement de stockage. Si le stockage est refusé, l’écran dit que les choix ne durent que le temps de la page.

## Contrat public de l’extension

Le `ping` existant fournit les capacités `store_locator` version 1. Seuls les couples enseigne/mode annoncés avec une origine
connue sont interrogés. Plusieurs extensions répondant au ping empêchent de lancer une recherche ambiguë.

La demande `pc-app / locate-stores` contient un identifiant unique, le connecteur `basket_browser`, sa révision, `adapter`,
`channel`, `address` et, après confirmation, `selected_address` (`locateStores`, dans `public/app/store-locator.js`).
L’extension répond `pc-ext / store-locations`, soit avec `kind: addresses` et les suggestions, soit avec `kind: stores`,
l’adresse confirmée, les magasins, `partial`, `skipped` et `source_url`. Les réponses `aborted` signalent un refus ou un arrêt.
Une adresse de moins de 5 caractères n’est pas envoyée : l’extension la refuserait (`invalid_job`), et l’écran l’explique sous
le champ. Dans une réponse, une suggestion plus courte n’est pas proposée, puisqu’elle ne pourrait pas être renvoyée. Chaque message est corrélé à la fenêtre, à son origine, à la demande, au connecteur et à sa révision. Les champs
sont bornés et recopiés explicitement ; les champs supplémentaires ne sont pas stockés.

Les magasins invalides ou portant une identité contradictoire sont écartés, et la liste est alors dite incomplète. Les distances absentes ne deviennent pas zéro. Une
liste vide ou partielle reste affichée comme telle. Aucun rapprochement entre enseignes n’est inventé.

Une seule demande à la fois, sans relance automatique. « Arrêter », quitter la page, changer de mode ou de commune transmettent
`cancel`. Le délai de 90 secondes annule aussi la demande ; les réponses tardives sont ignorées. Les étapes de l’extension, le
mode manuel et la suspension de ce délai sont décrits avec la
[recherche de prix](product-search.md#étapes-et-mode-manuel). L’extension conserve sa propre cadence et ses contrôles. En cas
de blocage du site, le visiteur doit regarder l’onglet du magasin avant une nouvelle demande explicite.

Le site public ne contient ni sélecteurs ni automatisation propres aux enseignes. Il n’envoie pas la commune au Worker et ne
journalise pas les messages de session. Les tests utilisent des données fictives minimales. Un test de protocole simulé ne
prouve pas l’accès réel à un site marchand ; les essais réels sont décrits dans la PR.
