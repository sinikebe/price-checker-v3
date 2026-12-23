# Rechercher dans ses magasins

La page Produits utilise les magasins choisis dans les réglages, sans catalogue
d’exemple ni données OFF. Une saisie ou un lien `?q=mayonnaise` ne contacte aucun
marchand : il faut valider la recherche. Les résultats restent en mémoire et ne sont
ni ajoutés d’eux-mêmes au panier ni publiés comme relevés ; seules les références cochées sont gardées.

« Rechercher dans mes magasins » consulte les choix séquentiellement (20 au plus
par lancement). Chaque magasin possède aussi son bouton. Une interruption arrête
la séquence et conserve les résultats déjà reçus ; aucun refus n’est relancé
automatiquement. L’extension gère sa cadence. Modifier la requête ou la sélection
annule la tâche et efface les résultats devenus obsolètes. Les choix modifiés dans
les réglages de la même page ou d’un autre onglet sont pris en compte.

Le `ping` annonce les capacités `search`. Le client envoie `pc-app/search`, un ID,
`basket_browser`, la révision, le texte et le magasin/mode demandé. La réponse
`pc-ext/search-results` n’est acceptée que pour la même fenêtre, origine, révision,
demande et connecteur. Délai de 120 secondes, annulation explicite et aucune réponse
tardive admise. Les champs sont bornés et recopiés explicitement.

Le contexte doit correspondre à la clé et au mode choisis ; une destination de
livraison conserve aussi sa commune et son code postal. Intermarché fournit un
catalogue magasin avant le choix final du mode : cette réserve est affichée.
Carrefour utilise encore le drive actif dans la session marchande : son nom **et**
son adresse publique doivent correspondre au choix enregistré. Sinon aucun prix
n’est affiché et le visiteur doit sélectionner ce drive sur Carrefour avant de
réessayer. Ce contrôle d’adresse nécessite l’extension 0.15.0 ou ultérieure.

EAN vérifiés, références Auchan sans EAN et listes d’EAN alternatifs restent
distincts. Aucun code n’est choisi arbitrairement. Les prix contradictoires pour
une identité sont écartés. Un produit indisponible ne vaut pas zéro. Prix unitaire
et conditionnement sont ceux du site, sans conversion ni classement entre unités
incompatibles. Une liste partielle n’est pas présentée comme exhaustive.

Sur mobile, revenir à Price Checker pour les suggestions, résultats ou messages.
Les bandeaux de cookies restent un choix de l’utilisateur. Les contrôles du site
ne sont pas contournés. Les tests de fenêtre étroite/tactile ne prouvent pas le
fonctionnement natif de Vivaldi Android ni l’accès réel à chaque enseigne.

## Références cochées

Décision du 22 décembre 2026 : les prix sont lus **uniquement pendant la recherche**. La
page de résultats d’une enseigne donne à la fois les produits disponibles et leurs prix ;
ni la sélection ni le [panier](basket.md) ne contactent une enseigne. Un prix compte sans
limite d’âge ; une couleur et un texte indiquent son ancienneté : aujourd’hui, 7 jours au
plus, 30 jours au plus, au-delà.

Cocher une référence garde les prix déjà affichés pour elle, avec leur magasin, leur mode,
leur destination de livraison, la réserve sur le mode chez Intermarché et leur date. Quand une recherche suivante la retrouve, son prix et sa date sont
renouvelés sans demande supplémentaire. La sélection vit dans l’onglet
(`sessionStorage`, `price-checker.selection`) : elle survit à une nouvelle recherche, à un
rechargement et à un changement de page, pas à la fermeture de l’onglet. Limites :
50 références, un prix par magasin.

Une référence porte le numéro propre à l’enseigne quand elle en donne un (Auchan), avec ou
sans EAN, pour ne pas changer de nom d’une recherche à l’autre ; sinon l’EAN du site.
Les EAN à usage interne (préfixes 02, 04 et 2) ne valent que chez l’enseigne qui les
donne. Les « EAN possibles », le nom et le prix ne rapprochent jamais deux références :
la même mayonnaise se coche séparément chez Auchan et ailleurs.
