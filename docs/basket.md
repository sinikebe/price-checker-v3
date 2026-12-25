# Le panier

Un **article** du panier regroupe des références que le visiteur juge équivalentes. Il
naît de la sélection faite dans la recherche ; aucun rapprochement n’est automatique.

- **Ajouter.** « Ajouter au panier » crée un article ou complète un article existant.
  Le nom proposé est le texte cherché si les références cochées sont dans ses résultats,
  sinon le nom de la première. L’article qui contient déjà une des références, sinon
  celui qui porte ce nom, est présélectionné. La sélection est ensuite vidée ;
  « Annuler l’ajout » la rend et retire du panier ce qui vient d’y entrer.
- **Revoir la recherche.** Dans le chariot de l’accueil (`/#panier`), toucher une case rouvre la recherche dont
  l’article vient, avec les [résultats gardés](product-search.md#résultats-gardés) et ses références cochées, sans
  contacter une enseigne. Cocher ou décocher change aussitôt l’article, « Rétablir » l’annule ; la dernière référence ne se
  décoche pas. Ce qui était coché pour un nouvel article attend, à part. Lancer une autre recherche quitte l’article.
  Cette recherche est la dernière qui l’a rempli ou, si elle n’est pas connue, son nom.
- **Depuis la liste de courses.** Un article de la [liste](shopping-list.md#lécran-dun-article) s’ouvre sur les résultats de toutes ses
  recherches. Y cocher un produit crée son article du panier, sous l’identifiant et le nom de l’article de la liste, ou complète
  celui qui porte déjà ce nom ; décocher le dernier retire l’article du panier, sans le retirer de la liste.
- **Modifier.** Le bouton « Modifier » de la case ouvre l’article : nom, quantité voulue, références avec
  leurs prix, retrait d’une référence, suppression de l’article.
  Retirer la dernière référence supprime l’article. La dernière suppression se rétablit,
  tant que la page reste ouverte.
- **Prix.** Le panier ne contacte jamais une enseigne. Il garde les prix lus pendant les
  recherches ; une recherche qui retrouve une de ses références renouvelle le prix. Un
  prix compte sans limite d’âge, sa couleur dit son ancienneté
  ([règles](product-search.md#références-cochées)). L’article indique les magasins
  choisis où aucune de ses références n’a été vue.
- **Vérifier.** Partout où un prix est écrit, un lien ouvre la page du produit chez ce magasin, dans un nouvel onglet :
  c’est le visiteur qui y va, pas le panier. L’adresse vient de la recherche et n’est gardée que si elle est sur le site de
  l’enseigne. Un prix lu avant que ces adresses soient gardées a son lien à la recherche suivante.

Une référence peut être dans deux articles : chacun garde la sienne.

## Quantité voulue

Un article peut avoir une quantité voulue : un nombre entier, de 1 à 1 000 000 g ou ml, ou
de 1 à 999 pièces. Sans quantité, rien n’est calculé ni demandé. Avec une quantité, chaque
prix indique le nombre de contenants à acheter et ce qui sera payé. Les règles sont dans
`public/app/quantity.js`.

- **Contenants entiers.** Pour 1 000 g, un pot de 470 g à 1,25 € donne 3 contenants
  (1 410 g) et 3,75 €. Le coût au prorata n’est pas affiché. Lots et avantages de carte ne
  sont pas comptés : ils ne font pas partie des informations reçues d’une recherche.
- **Contenu lu.** Le texte de l’emballage est comparé au prix divisé par le prix unitaire,
  arrondis compris. S’ils concordent, ou si le prix unitaire manque, le texte compte. Un
  nombre tiré d’un texte plus long ou du nom (« 75 lavages 1,5l ») ne compte que si un prix
  unitaire le confirme.
- **Pièces.** C’est le nombre écrit sur l’emballage, quand tout le texte ne dit que cela :
  « boîte de 6 », « 4 pots de 125 g », « x12 ». Un texte qui en dit plus est demandé :
  plusieurs nombres (« 12 + 4 rouleaux », « 1 sachet de 10 madeleines », « 2 à 3 pièces »)
  ou « environ ». Il l’est aussi quand le nom donne un autre nombre de pièces (« le lot de 2 »,
  « Boîte de 6 œufs ») ou, pour « la pièce », n’importe quel nombre hors poids et volume, sauf si
  le texte nomme les pièces (« 12 rouleaux ») et qu’un prix à la pièce le confirme, sans pièces offertes annoncées dans le nom (« + 4 offerts »). Un nombre seul dans un texte plus long ou dans le nom ne compte que si un prix à la pièce le
  confirme. Lavages, doses et portions ne sont pas des pièces.
- **Limite : ce que le nom ne montre pas.** Pour un texte comme « le lot de 2 », le nombre du nom
  n’est reconnu que devant un contenant, une pièce ou un pluriel, à un mot près, devant « + » ou
  « ) », ou après « x », « par » ou un contenant. Un dernier nombre isolé (« Œufs bio 12 ») ou un
  mot inconnu au singulier (« 12 biscuit ») passe inaperçu. Un nombre en lettres (« douzaine »,
  « pack de six ») n’est jamais lu. Le contenu affiché se corrige avec « Modifier ».
- **Sacs et sachets.** Avec un volume, le nombre dit leur taille : « 20 sacs de 30 l » n’est pas
  multiplié. « 30 L x 20 » ne l’est que si un prix au litre le confirme.
- **Contenu demandé.** Le visiteur est interrogé si le contenu est absent ou ambigu, si le
  prix unitaire d’un magasin le contredit, ou si le nombre de pièces n’est pas certain. Un
  nombre de pièces peut être proposé, il ne compte qu’une fois confirmé. En cas de
  désaccord, seul le prix du magasin concerné n’est pas calculé.
- **Réponse du visiteur.** Elle passe avant toute lecture, vaut pour tous les magasins et
  pour une seule unité, et se change ou s’efface avec « Modifier ».
- **Jamais de conversion** entre g, ml et pièces, ni de total à zéro : un produit
  indisponible, vendu dans une autre unité ou au contenu inconnu n’est pas calculé, et
  l’interface dit pourquoi.

Un nombre est enregistré par « Valider », par Entrée ou en quittant l’article ou la page, pas
quand son champ perd le focus : la liste serait redessinée sous le bouton que le visiteur
touche. Changer l’unité d’une quantité l’enregistre aussitôt. Si une réponse en cours de saisie
est refusée, le nombre et l’unité reviennent à ceux enregistrés et « Chercher cet article »
n’ouvre pas la recherche.

Une saisie non validée (nom, quantité ou réponse) n’écrase pas une valeur changée entre-temps dans
un autre onglet ou une autre page. Quitter la page l’abandonne, fermer l’article le dit dans le panier et « Chercher
cet article » attend. « Valider » ou Entrée remplace la valeur.

## Prix par magasin

En regardant dans le chariot, le visiteur voit ce que coûte tout le panier dans chaque magasin
choisi, par mode. Le calcul est dans `public/app/totals.js`, l’affichage dans
`public/app/basket-totals.js`. Ce n’est pas une commande.

- **Un article compte pour la moins chère de ses références dans ce magasin**, avec les règles de
  quantité ci-dessus : c’est le prix à payer qui est comparé, contenants entiers. Sans quantité voulue,
  un contenant, petit ou grand : deux magasins peuvent alors être comparés sur des tailles différentes, et
  l’écran le dit. À prix égal, le relevé le plus récent. Les sommes sont faites en centimes.
- **Un contenu « environ »** donne un total « environ ».
- **Un article non compté est nommé avec sa raison** en dépliant le magasin : aucun prix lu, prix lu pour
  une autre adresse de livraison, indisponible, vendu dans une autre unité ou contenu à préciser. L’ancienneté
  du plus ancien relevé qui donne cette raison est indiquée. Un article n’est écarté que si aucune de ses
  références ne peut compter : une référence au contenu inconnu ne compte pas, même si elle pourrait être
  moins chère.
- **Un total incomplet ne ressemble pas à un total complet** : « 18,57 € partiel », « 4 articles
  sur 6 », sans gras et bord en pointillé. L’ordre va du plus grand nombre d’articles au plus petit,
  puis du moins cher au plus cher. Les magasins où rien n’a été vu sont à la fin, sans total, avec un
  lien vers la recherche.
- **Ce que dit un prix**, comme dans la fenêtre d’un article : un prix du catalogue Intermarché compte,
  avec « mode à confirmer » ; un prix gardé pour un magasin qui n’est plus choisi ne compte pas ; un prix de
  livraison ne compte que pour la commune où il a été lu, car une enseigne peut donner le même
  identifiant à toutes ses zones. La fenêtre de l’article range alors ce magasin parmi ceux sans prix.
- **Ancienneté** : la couleur et les mots sont ceux du plus ancien des prix comptés. Ils sont recalculés au
  retour sur la page.
- **Non compris** : frais de livraison, minimum de commande et offres de fidélité.

## Panier réparti

À partir de deux magasins choisis, le même panier est aussi réparti entre eux : **chaque article est pris là où il coûte
le moins**, avec les règles ci-dessus. Le calcul est dans `public/app/split.js` et part des prix par magasin, l’affichage
dans `public/app/basket-split.js`. Le visiteur choisit où il veut aller : il n’y a pas de nombre maximal de magasins.

- **Tous les magasins sont cochés** au départ, y compris un magasin choisi plus tard dans les réglages. En décocher un
  recalcule la répartition ; les prix par magasin, eux, ne changent pas. Un magasin décoché le reste, même retiré des
  réglages puis choisi de nouveau. Cocher ne change pas l’ordre des magasins et, tant que la liste peut défiler, la case reste
  sous le doigt ; le second clic d’un double-clic est ignoré. Drive et livraison d’une même enseigne ont chacun leur case.
- **L’économie d’un magasin** est ce que ses articles coûteraient de plus dans les autres magasins cochés. « Indispensable
  pour 2 articles » compte ceux qu’aucun autre magasin coché ne peut fournir : ils n’entrent pas dans l’économie, et le
  décocher les retire du total. Un magasin décoché dit ce qu’il apporterait s’il était coché. Les économies ne
  s’additionnent pas : décocher deux magasins peut coûter plus que la somme des deux.
- **L’économie du panier** compare la répartition au magasin coché qui vient en premier dans les prix par magasin, sur les
  articles qu’il a.
- **À prix égal**, l’article va à un magasin déjà nécessaire pour un autre, sinon à celui qui en a le plus : on évite un
  magasin de plus pour rien. Un magasin où rien n’est moins cher le dit et reste coché.
- **En dépliant un magasin**, chaque article indique le prix du magasin coché suivant, son ancienneté et la référence si ce
  n’est pas la même. Sans quantité voulue, les tailles comparées peuvent différer : l’écran le dit.
- **Une économie qui repose sur un prix plus ancien, d’une autre couleur** que celle déjà indiquée à côté, porte sa propre
  ancienneté.
- **Un article sans prix dans les magasins cochés** est nommé avec sa raison, « prix lu dans un magasin décoché » en premier.
  Le total est alors « partiel ».
- **Non déduits** : les frais et le minimum de commande de chaque magasin. L’écran le dit, car une répartition les multiplie.

## Place des prix

Les prix par magasin se tiennent à gauche du chariot et le panier réparti à droite ; chaque liste défile seule. S’il n’y a pas la place (moins de 14 fois la taille du texte de chaque côté, soit une fenêtre de
moins de 1 260 px environ, ou un chariot de moins de 20 fois cette taille en hauteur), ils sont dans le chariot, l’un sous
l’autre, au-dessus des articles : il n’y a ainsi qu’un seul défilement et rien ne réduit le chariot. Un bouton y montre
alors le reste : les magasins après les trois premiers à partir de cinq et, dans la répartition, les magasins cochés où il n’y a
rien à prendre, placés après les autres. Dans les deux cas, le total réparti reste en vue pendant qu’on
coche, sauf dans une fenêtre très basse ou avec un très grand texte. Au clavier, les magasins viennent avant les articles dans les deux cas. Rien n’est affiché ni calculé quand
le regard est relevé ou le panier vide.

## Données locales

`price-checker.basket` (`localStorage`) contient `{ v: 1, articles }`. Un article a un
identifiant aléatoire, un nom de 80 caractères au plus et une à 50 références, au format
de la sélection. Limite : 100 articles. Rien n’est envoyé au Worker.

Trois champs facultatifs s’y ajoutent : `search`, le texte cherché, et `need: { amount, unit }` sur l’article,
`holds: { g?, ml?, piece? }`, les réponses du visiteur, sur une référence. Un champ invalide
est ignoré seul. Un panier enregistré sans eux reste valable.

`price-checker.split.unticked` contient les identifiants des magasins décochés dans la répartition, et rien d’autre. Illisible
ou absent, tous les magasins sont cochés ; si le navigateur refuse l’enregistrement, le choix vaut tant que la page reste ouverte.

- **Plusieurs onglets.** Chaque action relit le panier enregistré, s’y applique, puis
  l’écrit : un onglet n’écrase pas le travail d’un autre. Les onglets ouverts se mettent
  à jour.
- **Enregistrement refusé.** Le panier reste comme il était, et l’interface le dit.
- **Panier illisible** (format inconnu ou abîmé). Il est mis de côté sous
  `price-checker.basket.illisible` avant d’être remplacé. Un article illisible est écarté
  seul.

- **Limite : ancienne version encore ouverte.** Un onglet resté sur une version du site
  d’avant les quantités lit le panier, mais efface quantités et réponses de tous les articles
  dès qu’il y écrit, y compris quand une recherche renouvelle un prix. Accepter la mise à jour
  recharge tous les onglets.
