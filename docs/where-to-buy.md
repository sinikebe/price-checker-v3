# Où acheter

« Où acheter » (`/#ou-acheter`) répond à une question : dans quel magasin la liste coûte-t-elle le moins ? La réponse vient
d’abord, en grand. Les autres façons d’acheter viennent dessous, à la demande.

Rien n’est demandé à un magasin ici : les totaux reposent sur les prix déjà trouvés pour [la liste](shopping-list.md). Ce n’est
pas une commande.

| Quoi | Où |
|---|---|
| Ce que contient un paquet, combien il en faut | `public/app/quantity.js` |
| Ce que la liste coûte dans chaque magasin | `public/app/totals.js` |
| La liste répartie entre plusieurs magasins | `public/app/split.js` |
| Les façons d’acheter qui valent d’être dites | `public/app/outcomes.js` |
| L’écran | `public/app/view-where.js` |
| Les courses par magasin, et ce qui est coché | `public/app/shopping.js`, `public/app/view-shopping.js` |

## Quantité voulue

Un article peut avoir une quantité voulue. Elle se donne dans l’article : un nombre, et une unité parmi paquets, g, kg, ml, l et
pièces.

- **Sans quantité : un paquet, ou l’équivalent.** Rien n’est demandé. « Où acheter » le rappelle : « 2 articles sans quantité :
  comptés pour un paquet, ou l’équivalent. »
- **En paquets**, de 1 à 99 : ce nombre de paquets, ou l’équivalent là où ils sont d’une autre taille.
- **En poids, en volume ou en pièces** : un nombre entier, de 1 à 1 000 000 g ou ml, ou de 1 à 999 pièces. « 1,5 » en kg vaut
  1 500 g. Une unité écrite après le nombre (« 2 kg ») passe avant celle de la liste. Chaque prix donne alors le nombre de
  paquets à acheter et ce qui sera payé.
- **Enregistrée** par Entrée, en quittant le champ, en changeant d’unité, ou dès que le visiteur va ailleurs.

Pour un poids, un volume ou des pièces, il faut savoir ce que contient un paquet :

- **Paquets entiers.** Pour 1 000 g, un pot de 470 g à 1,25 € donne 3 paquets (1,41 kg) et 3,75 €. Le coût au prorata n’est pas
  affiché. Lots et avantages de carte ne sont pas comptés : ils ne font pas partie de ce qu’une recherche rapporte.
- **Contenu trouvé.** Le texte de l’emballage est comparé au prix divisé par le prix au kilo, arrondis compris. S’ils
  concordent, ou si le prix au kilo manque, le texte compte. Un nombre tiré d’un texte plus long ou du nom (« 75 lavages 1,5l »)
  ne compte que si un prix au kilo ou au litre le confirme.
- **Pièces.** C’est le nombre écrit sur l’emballage, quand tout le texte ne dit que cela : « boîte de 6 », « 4 pots de 125 g »,
  « x12 ». Un texte qui en dit plus est demandé : plusieurs nombres (« 12 + 4 rouleaux », « 1 sachet de 10 madeleines », « 2 à 3
  pièces ») ou « environ ». Il l’est aussi quand le nom donne un autre nombre de pièces (« le lot de 2 », « Boîte de 6 œufs »)
  ou, pour « la pièce », n’importe quel nombre hors poids et volume, sauf si le texte nomme les pièces (« 12 rouleaux ») et qu’un
  prix à la pièce le confirme, sans pièces offertes annoncées dans le nom (« + 4 offerts »). Un nombre seul dans un texte plus
  long ou dans le nom ne compte que si un prix à la pièce le confirme. Lavages, doses et portions ne sont pas des pièces.
- **Sacs et sachets.** Avec un volume, le nombre dit leur taille : « 20 sacs de 30 l » n’est pas multiplié. « 30 L x 20 » ne
  l’est que si un prix au litre le confirme.
- **Contenu demandé.** Sous un produit coché, une question (« Combien de grammes dans un paquet ? ») quand le contenu est
  absent ou ambigu, quand le prix au kilo d’un magasin le contredit, ou quand le nombre de pièces n’est pas certain. Un nombre
  peut être proposé dans le champ ; il ne compte qu’une fois validé. En cas de désaccord, seul le prix du magasin concerné
  n’est pas calculé.
- **Réponse du visiteur.** Elle passe avant tout le reste, vaut pour tous les magasins et pour une seule unité. « Corriger » la
  change ; validée vide, elle rend la main à ce qu’écrivent les magasins.
- **Jamais de conversion** entre g, ml et pièces, ni de total à zéro : un produit indisponible, vendu dans une autre unité ou
  au contenu inconnu n’est pas compté, et l’écran dit pourquoi.

Limites :

- **Ce que le nom ne montre pas.** Pour un texte comme « le lot de 2 », le nombre du nom n’est reconnu que devant un emballage,
  une pièce ou un pluriel, à un mot près, devant « + » ou « ) », ou après « x », « par » ou un emballage. Un dernier nombre isolé
  (« Œufs bio 12 ») ou un mot inconnu au singulier (« 12 biscuit ») passe inaperçu. Un nombre en lettres (« douzaine », « pack de
  six ») n’est jamais compris.
- **Un contenu trouvé sans doute ne se corrige pas.** La question n’apparaît que s’il y a un doute, ou une réponse déjà donnée.

## Ce que la liste coûte dans un magasin

Pour chaque magasin choisi, `basketTotals` compte chaque article une fois, avec un de ses produits.

- **Avec un poids, un volume ou des pièces** : le produit qui coûte le moins à payer, paquets entiers.
- **Le prix d’abord.** Quand le visiteur a mis « Prix » en premier dans [ses réglages](shopping-list.md#personnaliser), sans quantité ou en
  paquets, le paquet le moins cher de chaque magasin est compté, quel que soit ce qu’il contient.
- **Sans quantité, ou en paquets** : le paquet visé est celui qui coûte le moins pour ce qu’il contient, tous magasins
  confondus, sans compter les très gros (plus de trois fois la taille du milieu). Chaque magasin est compté pour au moins autant,
  à un dixième près, avec ce qui y coûte le moins : deux paquets de 500 g ou de 700 g en face d’un kilo, un pot de 450 g en face
  d’un pot de 470 g. Un petit paquet n’est donc pas pris pour une bonne affaire. Si un magasin n’a aucun produit comparable,
  chacun est compté pour son paquet le moins cher.
- **À prix égal**, le prix vu le plus récemment. Les sommes sont faites en centimes.
- **Un contenu « environ »** donne un total « environ ».
- **Un article non compté est nommé avec sa raison** : pas encore de prix, prix d’une autre adresse de livraison,
  indisponible, vendu dans une autre unité que la quantité, contenu du paquet à préciser. Un article n’est écarté que si aucun
  de ses produits ne peut compter.
- **Ce que vaut un prix.** Un prix gardé pour un magasin qui n’est plus choisi ne compte pas. Un prix de livraison ne compte
  que pour la commune où il a été vu. Un prix du catalogue Intermarché compte, avec la mention « à vérifier ».
- **Un prix compte sans limite d’âge.** La réponse écrit l’âge du plus ancien prix qu’elle compte ; chaque prix déplié a le sien.
- **Les produits proposés comptent** comme les produits choisis. L’écran dit combien il y en a et mène au premier.
- **Non compris** : frais de livraison, minimum de commande et cartes de fidélité. L’écran le dit.

## Couverture

Un total ne vaut que pour les articles qu’il compte. Il n’est jamais montré sans leur nombre.

- **Les articles d’abord, le prix ensuite.** Les magasins sont classés par nombre d’articles comptés, puis du moins cher au
  plus cher. Un magasin qui a moins d’articles n’est jamais dit moins cher.
- **« 4 articles sur 6 »** accompagne chaque total. La réponse nomme ce qui manque : « sans « œufs » ni « lait » ».
- **Ce qui manque vient avant le reste.** Jusqu’à trois articles sans prix ont chacun leur ligne, avec leur raison et un lien
  vers l’article. Au-delà, une ligne les compte et mène à la liste.
- **Un magasin qui n’a pas donné tous ses prix** à la dernière recherche a sa ligne, avec « Réessayer ».
- **Pendant une recherche**, la réponse est dite « provisoire ».

## Le meilleur magasin

La carte du haut : « Tout chez » le premier magasin du classement, son total, sa couverture, l’âge de son plus ancien prix.
« Voir les articles » déplie ce qui y est acheté : pour chaque article, le produit, le nombre de paquets, et le prix, qui est un
lien vers la page du produit chez ce magasin.

L’action principale est « Faire mes courses ici ».

Sans réponse possible, l’écran dit ce qui manque et y mène : écrire la liste, choisir ses magasins, ou chercher les prix.

## En deux magasins

Toutes les paires de magasins sont essayées, chaque article pris là où il coûte le moins des deux. La ligne « En deux
magasins » n’apparaît que si la meilleure paire a plus d’articles que le meilleur magasin, ou autant pour moins cher.

Elle dit les deux magasins, le total, et l’écart avec le meilleur magasin **sur les articles qu’ils ont en commun** :
« 2,10 € de moins sur les mêmes articles, 1 article de plus ». Dépliée, elle montre ce qui s’achète où.

## En plusieurs magasins

La ligne « En 3 magasins » n’apparaît que si tous les magasins ensemble font mieux encore que la meilleure paire, avec au
moins trois magasins utiles.

- **« Choisir les magasins »** montre une case par magasin, toutes cochées au départ. En décocher un refait la répartition ;
  les totaux par magasin, eux, ne changent pas. La ligne reste, même si le résultat n’est plus meilleur : le visiteur voit ce
  que décocher change.
- **Ce qu’un magasin apporte** : « Économie : 1,20 € », ce que ses articles coûteraient de plus dans les autres magasins
  cochés. « Indispensable pour 2 articles » compte ceux qu’aucun autre magasin coché n’a. Décoché, il dit ce qu’il
  apporterait. Les économies ne s’additionnent pas.
- **À prix égal**, l’article va à un magasin déjà nécessaire pour un autre, sinon à celui qui en a le plus : pas de magasin de
  plus pour rien.
- **Un article sans prix dans les magasins cochés** est nommé, « prix dans un magasin décoché » quand c’est le cas.
- **Les frais et le minimum de commande** de chaque magasin ne sont pas déduits. Une répartition les multiplie.

Les magasins décochés sont gardés sous `price-checker.split.unticked` (`localStorage`). Si le navigateur refuse, le choix vaut
tant que la page reste ouverte.

## Les autres magasins

Chaque autre magasin a sa ligne, seul : « Tout chez … », sa couverture et son total. Trois réponses au plus sont visibles
d’emblée, la carte comprise ; « Voir les 4 autres magasins » montre le reste. Un magasin où rien n’a été vu dit « Pas encore de
prix ».

## Mes courses

« Faire mes courses ici », ou « ainsi » pour plusieurs magasins, ouvre `/#courses=<magasins>` : ce qu’il faut prendre dans
chaque magasin de la façon choisie. « Cocher mes courses », sous la liste, ouvre `/#courses` : toute la liste, dans son ordre, sans
magasin ni prix. Elle sert sur un téléphone sans l’extension, ou à qui a reçu une [liste partagée](shared-list.md).

- **Un magasin, une liste.** Chaque article est là où il coûte le moins parmi ces magasins. Chaque magasin a son mode, son
  nombre d’articles et son total.
- **Une ligne à cocher** : le produit, l’article, le nombre de paquets, et le prix, lien vers la page du produit.
- **Coché reste en place**, barré. « Tout décocher » repart de zéro.
- **« Pris » vaut pour l’article entier**, quels que soient le magasin et le produit : ce qui est dans un chariot n’est plus à
  prendre ailleurs. C’est la date `taken` de l’article (`setTaken`, `public/app/items.js`) ; la liste le dit aussi.
- **Oublié après une semaine** : les courses suivantes repartent de zéro.
- **Ce qui n’y est pas** est nommé en bas, avec sa raison et un lien vers l’article.
- **Le site du magasin** s’ouvre par un bouton, tant qu’il y a deux magasins au plus.
- **Une adresse qui nomme un magasin qui n’est plus choisi** le dit, et propose de revenir à « Où acheter ».

## Limites

- Les totaux valent ce que valent les prix trouvés : un prix ancien compte, son âge est écrit.
- Sans quantité, les paquets sont entiers : un magasin qui n’en a que de grands, ou d’un peu trop petits, donne plus et coûte
  plus. L’écart entre deux magasins peut alors paraître plus grand qu’il n’est.
- Une ligne de la liste dont le produit attend un contenu n’a pas de prix : elle manque dans tous les totaux.
- Le site ne connaît ni les créneaux, ni les frais, ni les stocks au moment de l’achat.
