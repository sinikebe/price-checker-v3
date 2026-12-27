# Rechercher dans ses magasins

La page Produits utilise les magasins choisis dans les réglages, sans catalogue
d’exemple. Ce que disent les magasins n’est jamais complété ni corrigé ; à côté, les produits qui ont un code-barres
sûr reçoivent leur [fiche Open Food Facts](open-food-facts.md), lue sur l’appareil. Une saisie ou un lien `?q=mayonnaise` ne contacte aucun
marchand : il faut valider la recherche. Les résultats ne sont ni ajoutés d’eux-mêmes au panier ni
publiés comme relevés. Ils restent en mémoire ; sont gardées les références cochées et les
[résultats des recherches du panier](#résultats-gardés).

« Rechercher dans mes magasins » consulte les choix séquentiellement (20 au plus
par lancement). Chaque magasin possède aussi son bouton, dans la [liste des magasins](#affichage-des-résultats). Une interruption arrête
la séquence et conserve les résultats déjà reçus ; aucun refus n’est relancé
automatiquement. L’extension gère sa cadence. Modifier la requête ou la sélection
annule la tâche et efface les résultats devenus obsolètes. Les choix modifiés dans
les réglages de la même page ou d’un autre onglet sont pris en compte.

Le `ping` annonce les capacités `search`. Le client envoie `pc-app/search`, un ID,
`basket_browser`, la révision, le texte et le magasin/mode demandé. La réponse
`pc-ext/search-results` n’est acceptée que pour la même fenêtre, origine, révision,
demande et connecteur. Délai de 120 secondes, suspendu pendant une [étape en attente](#étapes-et-mode-manuel),
annulation explicite et aucune réponse tardive admise. Les champs sont bornés et recopiés explicitement.

Le contexte doit correspondre à la clé et au mode choisis ; une destination de
livraison conserve aussi sa commune et son code postal. Intermarché fournit un
catalogue magasin avant le choix final du mode : cette réserve est affichée au-dessus des résultats.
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

## Affichage des résultats

Décision du 25 décembre 2026 : les résultats se lisent **par produit** et non plus par magasin.

- **Dans plusieurs magasins.** Un produit que plusieurs magasins montrent n’est là qu’une fois, avec tous
  ses prix. C’est `referenceId` qui décide, comme pour les [références cochées](#références-cochées) :
  jamais un nom, un prix ou un EAN possible. Un numéro qu’une enseigne se donne (préfixes 02, 04 et 2) peut
  désigner deux produits dans deux de ses magasins : il faut alors aussi le même nom. Les produits présents dans
  le plus de magasins viennent d’abord, puis l’ordre des sites. Le regroupement est dans `public/app/by-product.js`, l’affichage dans
  `public/app/results-view.js`.
- **Rayons ou tableau.** Un rayon par produit, avec les prix du moins cher au plus cher, ou une ligne par
  produit et une colonne par magasin qui montre au moins un de ces produits. Le choix est gardé sur l’appareil
  (`price-checker.results-view`) et n’apparaît que si un produit est dans plusieurs magasins. Le tableau défile seul
  sur le côté ; les noms des magasins et des produits restent en vue. Un nom long y garde son enseigne et sa fin,
  sauf si deux magasins devenaient alors identiques.
- **Comparaison.** « Le moins cher » vaut pour tous les magasins au prix le plus bas, « + 0,06 € » est l’écart
  avec lui, « Même prix » remplace les deux quand rien ne les distingue. Rien n’est dit s’il n’y a qu’un prix.
  Un produit indisponible vient en dernier. Le tableau n’écrit pas ces mots : il met seulement un fond vert au prix
  le plus bas, et aucun quand rien ne distingue les prix. « – » y veut dire absent des résultats de ce
  magasin, qui peut quand même le vendre.
- **Dans un seul magasin.** Les autres produits sont sous le nom de leur magasin, dans une liste repliable, la
  même dans les deux vues.
- **Noms.** Un magasin porte le nom de son enseigne, avec le mode si elle a deux modes choisis, et son propre nom si
  elle a deux magasins du même mode. Le nom entier et l’adresse sont dans l’infobulle.
- **Trier.** Deux ordres, le choix est gardé sur l’appareil ; sans choix, un article de la liste de courses s’ouvre par prix. « Ordre des magasins » est celui décrit ci-dessus. « Prix au kilo,
  litre ou pièce » met tous les produits à la suite, du moins cher au plus cher, qu’ils soient vendus par un ou plusieurs
  magasins ; un produit compte pour son prix le plus bas. Ce prix est celui qu’écrit le magasin, jamais un calcul. Un prix
  au kilo ne se compare pas à un prix au litre ou à la pièce : ces groupes se suivent, celui du plus de produits d’abord. Un
  produit sans un tel prix, ou indisponible, est à la fin et la page dit combien il y en a.
- **Un prix est un lien** souligné vers la fiche du produit chez ce magasin, dans un nouvel onglet.
- **Liste des magasins.** Ouverte à l’arrivée, elle se replie à la première recherche et compte les magasins qui ont
  répondu, ceux qui n’ont aucun produit et les listes partielles ; chacun y garde son état, la date de lecture et
  son bouton. Un magasin où il y a quelque chose à faire, ou dont la recherche a échoué, est visible en dessous sans déplier.
- **Pendant la recherche.** Un produit peut monter dans la page quand un autre magasin le montre aussi. Une fois le
  visiteur descendu dans les résultats, la page garde en place le produit qui a le focus, sinon la plupart de ceux
  qui sont entièrement visibles. Tant que le haut des résultats est loin sous la recherche, ils se remplissent sans
  que la page défile. Le navigateur fait de même pour le reste (liste des magasins ouverte, fenêtre
  redimensionnée) ; son ancrage est coupé le temps d’un changement que la page compense elle-même.

- **Nutri-Score.** Quand la [fiche Open Food Facts](open-food-facts.md) du produit le connaît, il s’ajoute en texte à sa petite ligne,
  après les résultats et sans les déplacer. Une ligne, avec les notes, compte les produits qui ont une fiche et ceux qui n’ont pas de
  code-barres utilisable, comme ceux d’Auchan pour l’instant, et nomme la source et sa licence.
- **Ancienneté.** Un prix qui n’a pas été lu aujourd’hui porte son âge et sa [couleur](#références-cochées), dans les deux vues.

## Résultats gardés

Un article du panier se rouvre sur sa recherche sans la relancer. Les résultats des recherches dont vient un article du
panier sont donc gardés sur l’appareil, dans IndexedDB (`price-checker`) : ils sont trop gros pour partager la
place du panier. Ceux des recherches de la [liste de courses](shopping-list.md) le sont aussi, pour ne pas les refaire le
même jour. Rien n’est envoyé au Worker.

- **Deux sortes d’entrées**, décrites dans `public/app/price-cache.js`. Une **liste** par recherche et par magasin :
  les produits dans l’ordre du site, liste partielle ou non, date. Un **prix** par produit et par magasin : l’offre
  affichée et sa date. « Magasin » veut dire enseigne, mode, identifiant et commune livrée. Une recherche garde
  ses accents : « pâté » et « pâte » ne donnent pas les mêmes produits.
- **Un prix appartient au produit, pas à la recherche.** Toute recherche qui le retrouve le renouvelle dans toutes les
  listes où il figure, comme dans le panier. Des prix d’âges différents peuvent donc se côtoyer : chacun a sa date.
  Une lecture plus ancienne n’en remplace jamais une plus récente.
- **Article de la liste.** Ouverte sur un article de la [liste de courses](shopping-list.md#lécran-dun-article), la page réunit les résultats
  gardés de toutes ses recherches. Relancer la recherche ne relit que le texte du champ ; les produits de ses autres recherches restent.
- **Relecture.** Ce qui est gardé repasse par les contrôles d’une réponse de l’extension (`readResults`). Seuls les magasins
  encore choisis sont montrés. Relancée, la recherche les remplace magasin par magasin ; celui qui échoue, ou qui n’a pas
  encore répondu quand elle s’arrête, retrouve à l’écran ses résultats précédents et le dit sous son nom.
- **Oubli.** À l’ouverture de la page Produits ou de la liste, les recherches dont aucun article ne vient plus, et qui ne sont plus dans la liste, sont effacées, puis les prix
  qui ne sont dans aucune liste. Jusque-là, « Rétablir » les retrouve.
- **C’est une copie.** Refusée ou effacée par le navigateur, elle manque sans bloquer : la page propose de lancer la
  recherche une fois. Son format peut changer sans conversion, en repartant de zéro.

**Vers un cache partagé.** Aucun serveur ne garde de prix aujourd’hui. Pour qu’un cache côté serveur puisse un jour
compléter celui de l’appareil sans refaire la page :

- la page ne connaît que « garder ce que des magasins viennent de montrer » et « retrouver une recherche pour ces
  magasins » (`public/app/kept-results.js`), et attend la réponse sans la supposer locale ;
- les entrées ne disent rien du visiteur : ni article, ni panier, ni adresse cherchée, ni distance. Les envoyer dirait
  pourtant ce qu’il cherche et où : ce sera à décider avec le serveur ;
- un prix a son produit, son magasin et sa date : un serveur peut en garder plusieurs dates par produit, et former un
  historique, là où l’appareil garde la dernière. La date est celle de l’appareil : un serveur devra la vérifier ;
- ce qui revient d’un cache est contrôlé comme une réponse de l’extension, d’où qu’il vienne.

## Étapes et mode manuel

Ce qui suit vaut aussi pour la [recherche de magasins](store-selection.md) et demande une
extension dont la réponse au `ping` contient `guidance: { version: 1, modes: ['auto', 'manual'] }`.
Avec une autre, le site n’envoie rien de plus et n’affiche ni étape ni choix.

- **Choix.** Les réglages proposent « Automatique » ou « Manuel », gardé sur l’appareil
  (`price-checker.guidance`). La demande porte `guidance: 'auto' | 'manual'`, relu à chaque magasin.
  En automatique, une étape bloquée devient manuelle d’elle-même : c’est l’extension qui en décide.
- **Étape.** `pc-ext/step` porte `seq` (croissant), `state`, `text` (200 caractères au plus) et,
  en attente, `why`. Une étape mal formée, déjà reçue ou sans lettre ni chiffre visible est ignorée.
  Un `why` inconnu est retiré, pour ne pas cacher ce qui est demandé.
- **`running`.** Un texte qui n’est pas lu à voix haute : dans la barre de recherche, sous
  « Magasin 1 sur 3 · … », ou sous l’enseigne dans les réglages. La barre lui garde deux lignes pendant
  toute la recherche, pour que rien ne bouge ; un texte plus long est en entier dans le détail. La
  barre reste visible, sauf sur une fenêtre très basse.
- **`waiting`.** Un encadré sous le magasin concerné, amené en haut de la fenêtre et annoncé une fois.
  Sur une fenêtre basse (640 px au plus), il prend la place de la barre de recherche.
  Si une fenêtre, comme les réglages, est ouverte par-dessus, elle le dit en haut.
  « Ouvrir l’onglet du magasin » envoie `pc-app/show-tab` avec l’identifiant de la demande.
  Dans une recherche groupée, « Passer ce magasin » envoie `cancel`, attend que l’extension
  confirme (3 secondes au plus), puis passe au suivant. Pour un seul magasin, le même bouton
  arrête la recherche.
- **Boutons qui disparaissent.** Le focus va à la barre de recherche, ou au groupe de boutons de
  l’enseigne dans les réglages : un second appui sur Entrée ne déclenche rien. Un second toucher au
  même endroit est ignoré pendant une demi-seconde ; ailleurs dans la page, tout répond.
- **Page quittée.** Quitter ou recharger la page annule la demande, sur les deux écrans.
- **Délai.** Il est suspendu pendant une attente, bornée à 11 minutes par étape côté site,
  10 côté extension. Il repart en entier quand l’extension reprend.
- **Fins possibles.** `manual_timeout`, `tab_closed` et `cancelled` (« Arrêter » dans l’onglet du
  magasin) arrêtent aussi la recherche groupée, comme les autres refus. Un magasin que son site ne
  propose pas (`store_unavailable`, `no_location`, `address_changed`) ne l’arrête pas : la recherche
  passe au suivant. La phrase finale (`searchEnd`) compte tous les magasins restés sans réponse, y
  compris passés ou non pris en charge. Chaque raison connue a sa phrase (`searchError`,
  `locatorError`) et son libellé dans le détail (`stopLabel`) ; une raison inconnue donne une phrase
  générale.
- **Détail.** Les étapes de la dernière recherche restent en mémoire, repliées, avec leur heure ;
  « Copier » donne le même texte. Il contient la version de l’extension, l’enseigne et le mode, jamais le
  nom ni l’adresse du magasin. Le texte des étapes vient de l’extension, qui n’y met pas d’adresse.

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

« Tout sélectionner », au-dessus des résultats, coche tout ce qui est affiché, tous magasins
confondus, listes repliées comprises, dans l’ordre de la page, avec les règles et les prix d’une coche à la main. Il n’est là que s’il y a un résultat.
Une fois tout coché, il devient « Tout désélectionner » et ne décoche que ce qui est affiché : les
références cochées lors d’une recherche précédente restent. Si un magasin répond ensuite avec
d’autres produits, il redevient « Tout sélectionner ». À la limite de 50, les premières références
de la page sont prises et la barre de sélection indique combien n’ont pas été ajoutées. Quand cette
barre n’est pas fixe (fenêtre basse, mise à jour proposée, étape en attente sur mobile), c’est dit
à côté du bouton. Le message s’efface dès que la sélection change ou qu’une autre recherche commence.
« Rétablir » annule l’action en une fois. Un double appui sur l’un de ces deux boutons compte pour un.

Une référence porte le numéro propre à l’enseigne quand elle en donne un (Auchan), avec ou
sans EAN, pour ne pas changer de nom d’une recherche à l’autre ; sinon l’EAN du site.
Les EAN à usage interne (préfixes 02, 04 et 2) ne valent que chez l’enseigne qui les
donne. Les « EAN possibles », le nom et le prix ne rapprochent jamais deux références :
la même mayonnaise se coche séparément chez Auchan et ailleurs.
