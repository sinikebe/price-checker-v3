# Choisir ses magasins

Le volet de réglages remplace les anciennes données fictives par la découverte via
l’extension installée. Il reste utilisable pour lire et retirer ses choix sans
extension et hors ligne. Il ne demande ni prix ni produits et ne change aucun panier.

1. Installer le ZIP partagé dev/prod, autoriser l’adresse dans le menu de l’extension s’il s’agit d’une prévisualisation, puis ouvrir les réglages.
2. Saisir une adresse ou une commune et le rayon souhaité pour les points de retrait.
3. Lancer une recherche pour une enseigne et un mode annoncé par l’extension.
4. Si nécessaire, confirmer l’une des adresses proposées par le site marchand.
5. Cocher les magasins ou destinations. Les choix sont enregistrés immédiatement.

La livraison reste séparée du drive, avec un libellé et une couleur distincts. Une
destination peut désigner une zone de livraison, pas un magasin physique. L’extension
actuelle ne propose pas de localisation Carrefour en livraison ; ce bouton est
désactivé. La présence d’un magasin ne garantit pas un créneau ni la livraison à
l’adresse exacte. Les distances sont celles du site, parfois depuis une commune.
Le rayon ne filtre jamais la livraison. Un choix hors rayon reste affiché, et le
volet indique sous la liste combien de drives reçus sont au-delà du rayon.

## Données locales

`price-checker.stores` contient uniquement les choix : enseigne, clé opaque du site,
mode, nom, adresse publique, services, distance et son origine, éventuelle destination
de livraison et adresse de recherche. L’identité est le triplet enseigne/mode/clé,
jamais le nom ou l’adresse seuls. Les identifiants restent des chaînes, y compris
leurs zéros initiaux. `price-checker.store-search` conserve adresse et rayon.

Les anciennes fiches fictives ne passent pas la validation et ne sont plus affichées.
Changer l’adresse efface les résultats et suggestions temporaires, annule la tâche
en cours et conserve les choix cochés avec une indication de recherche antérieure.
Le visiteur doit relancer la recherche pour actualiser distances et destinations.
Les choix d’un autre onglet sont relus lors d’un événement de stockage. Si le stockage
est refusé, l’interface signale que les choix ne durent que le temps de la page.

## Contrat public de l’extension

Le `ping` existant fournit les capacités `store_locator` version 1. Seuls les couples
enseigne/mode annoncés avec une origine connue sont activés. Plusieurs extensions
répondant au ping empêchent de lancer une recherche ambiguë.

La demande `pc-app / locate-stores` contient un identifiant unique, le connecteur
`basket_browser`, sa révision, `adapter`, `channel`, `address` et, après confirmation,
`selected_address`. L’extension répond `pc-ext / store-locations`, soit avec
`kind: addresses` et les suggestions, soit avec `kind: stores`, l’adresse confirmée,
les magasins, `partial`, `skipped` et `source_url`. Les réponses `aborted` signalent
un refus ou un arrêt. Une adresse de moins de 5 caractères n’est pas envoyée :
l’extension la refuse (`invalid_job`), et le volet l’explique sous le champ. Dans une
réponse, une suggestion plus courte n’est pas proposée, puisqu’elle ne pourrait pas
être renvoyée ; une adresse confirmée plus courte est simplement affichée. Chaque message est corrélé à la fenêtre, à son origine,
à la demande, au connecteur et à sa révision. Les champs sont bornés et recopiés
explicitement ; les champs supplémentaires ne sont pas stockés.

Les cartes invalides ou portant une identité contradictoire sont écartées, avec un
compteur visible. Les distances absentes ne deviennent pas zéro. Une liste vide ou
partielle reste affichée comme telle. Aucun rapprochement marchand n’est inventé.

Une seule recherche à la fois, sans relance automatique. L’annulation, la fermeture
du volet ou le changement d’adresse transmettent `cancel`. Le délai de 90 secondes
annule aussi la tâche ; les réponses tardives sont ignorées. Les étapes de l’extension, le mode
manuel et la suspension de ce délai sont décrits avec la
[recherche de produits](product-search.md#étapes-et-mode-manuel). L’extension conserve
sa propre cadence et ses contrôles. En cas de blocage du site, l’utilisateur doit
examiner l’onglet marchand avant une nouvelle demande explicite.

Le site public ne contient ni sélecteurs ni automatisation spécifiques aux enseignes.
Il n’envoie pas l’adresse au Worker et ne journalise pas les messages de session.
Les tests utilisent des données fictives minimales. Un test de protocole simulé ne
prouve pas l’accès réel à un site marchand ; les essais réels sont décrits dans la PR.
