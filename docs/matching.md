# Quel produit pour un article

Un magasin répond à une recherche par bien plus que ce qui est demandé : du beurre et du fromage pour « œufs ». Le site trie
ces produits, en propose un par magasin quand il est assez sûr, et laisse le choix au visiteur sinon.

Les règles sont dans `public/app/match.js`, sans page ni stockage. Elles ne lisent que des noms, et la catégorie d’un produit
quand sa [fiche Open Food Facts](open-food-facts.md) la donne. Rien n’y contacte un magasin.

## Lire un nom

- **Les mots.** Majuscules, accents et « œ » ne comptent pas. Les nombres et les quantités sont retirés (« 6 », « x12 »,
  « 500 g »). Un « s » ou un « x » final est retiré aux mots de plus de trois lettres.
- **Les accents départagent quand les deux côtés en ont.** « pâté » n’est pas « pâtes ». Écrit sans accent, « pates » va aux deux.
- **La marque est retirée du nom**, où qu’elle soit. Si le visiteur a écrit la marque, ses autres mots sont cherchés dans le nom.
- **Le début ne compte pas** quand il dit seulement l’emballage ou vante le produit : lot, boîte, sachet, bio, mini…
  « petit » n’en fait pas partie : pour « beurre », un « petit beurre » est seulement « moins sûr ».
- **Le nom s’arrête** là où il dit ce que le produit contient, son goût ou son usage : « au », « aux », « avec », « sans »,
  « pour », « goût », « saveur », « façon », « fourré »…, ou à une virgule, une parenthèse, un tiret.
- **Le premier mot est la chose.** Une « sauce tomate » est une sauce.

Le nom de l’article et chacun de ses autres mots sont essayés ; le plus sûr compte. Quand deux magasins nomment un même produit
de deux façons, la plus claire compte.

## Évident, moins sûr, sans rapport

| Le nom du produit… | Exemple pour « pâtes » | Groupe |
|---|---|---|
| commence par les mots demandés | « Pâtes fraîches » | évident |
| commence par eux, au singulier quand le pluriel est demandé | « Pâte à tartiner » | évident si aucun nom ne fait mieux, sinon moins sûr |
| les contient, mais pas au début | « Coquillettes pâtes » | moins sûr, ou évident si rien ne commence par eux : c’est alors un doute |
| les contient après ce qui dit le contenu ou l’usage, ou les fait suivre de « et », « ou », d’une virgule | « Sauce pour pâtes », « Pâtes et légumes » | moins sûr |
| ne les contient pas tous | « Beurre doux », « Pâté de campagne » | sans rapport |

Seul le meilleur niveau atteint est « évident ». Si un nom commence exactement par les mots demandés, ceux qui n’y arrivent
qu’au singulier passent en « moins sûr ».

À l’écran, dans un article :

- **les évidents d’abord**, du moins cher au plus cher au kilo, au litre ou à la pièce. L’unité est celle de la plupart
  d’entre eux ; ceux d’une autre unité suivent, ceux sans prix au kilo viennent en dernier. Les cinq premiers sont visibles, avec
  ce qui est coché ;
- **« Voir 4 autres produits »** montre le reste des évidents, puis les moins sûrs ;
- **« 12 produits qui ne ressemblent pas à « œufs » »** garde les autres, repliés. Rien n’est caché pour de bon.

## Ce que peuvent les fiches Open Food Facts

Une fiche ne rend jamais un produit évident. Elle peut seulement en écarter un parmi les évidents.

- **Les catégories utiles.** Celles en anglais de la fiche, sans les familles trop larges pour dire ce qu’est un produit
  (« boissons », « produits laitiers », « surgelés »… : la liste `WIDE` de `match.js`).
- **Il en faut assez.** Rien n’est écarté tant que moins de trois produits évidents ont une fiche utile.
- **Écarté s’il est seul de son espèce.** Un produit est écarté quand il partage une catégorie avec moins de la moitié des
  autres. Les autres sont ceux dont le nom n’est pas suivi de « de », « du » ou « des », s’ils sont au moins trois : pour
  « lait », le lait de vache sert de repère, pas le « lait de coco ».
- **Sans fiche, comme ses jumeaux.** Un produit sans fiche suit ceux qui portent le même mot après l’article, s’ils ont tous été
  écartés : un « lait d’amande » sans fiche suit les autres laits d’amande.
- **Écarté n’est pas caché.** Le produit passe en « moins sûr ».
- **Plus d’écartés que de gardés, c’est un doute.** Le site ne propose alors rien.

Les fiches arrivent après les résultats. Tant qu’elles ne sont pas là, seuls les noms comptent ; quand elles arrivent, ce que
le site propose est refait, et peut changer.

## Ce que le site propose

Dans chaque magasin, le site propose **le produit évident, en vente, qui coûte le moins au kilo, au litre ou à la pièce**. À
prix au kilo égal, celui qui coûte le moins à payer. Tous les magasins sont comparés dans la même unité.

- **Sans prix au kilo.** Si aucun produit évident n’en a, un magasin n’a de proposition que s’il n’y montre qu’un seul
  produit évident.
- **Avec ses prix.** Un produit proposé est gardé avec le prix de chaque magasin qui le montre. Il compte dans les totaux de
  « [Où acheter](where-to-buy.md) », qui le signale : « 2 produits sont proposés par le site. Vérifiez-les. »
- **Tant que le visiteur n’a rien choisi.** Une proposition est refaite à chaque recherche de l’article. Renommer l’article
  l’efface. Cocher ou décocher un produit en fait un choix : le site ne propose plus. Tout décocher lui rend la main.
- **Marqué « proposé »**, sur la ligne de la liste et à côté du produit coché.

Le site ne propose rien quand :

- aucun produit n’est évident ;
- aucun nom ne commence par les mots demandés ;
- les fiches écartent plus de produits qu’elles n’en gardent ensemble ;
- aucun magasin n’a de produit à proposer, et l’un d’eux en montre plusieurs sans prix au kilo.

## Quand la liste dit « Choisir »

La ligne d’un article montre son prix dès qu’un produit, proposé ou choisi, a un prix dans un magasin choisi. Sinon, si les
magasins ont montré des produits, elle dit « Choisir », avec « 3 produits possibles » (le nombre d’évidents) ou « Rien de
sûr : à vérifier » quand aucun ne l’est. Les autres états sont décrits avec [la liste](shopping-list.md#les-états-dune-ligne).

Un doute donne donc une ligne sans prix, jamais un prix douteux.

## Limites

- **Des noms, pas du sens.** « Pommes de terre » commence par « pommes ». Sans fiches pour les départager, elles sont
  évidentes pour « pommes » et peuvent être proposées. Écrire « pommes golden », ou choisir soi-même, règle le cas.
- **Le moins cher, pas le plus proche.** Pour « lait », le site propose le moins cher au litre parmi les évidents : entier
  ou écrémé, bio ou non, de n’importe quelle marque. Pour un produit précis, l’écrire ou le cocher.
- **Le prix au kilo est celui que le magasin écrit.** Faux chez lui, il fausse l’ordre et la proposition.
- **Une seule unité.** Un magasin qui vend à la pièce ce que les autres vendent au kilo n’a pas de proposition.
- **Les pluriels simples seulement** : « s » et « x » en fin de mot.
- **Les fiches sont incomplètes.** Elles manquent pour les produits sans code-barres sûr, comme ceux d’Auchan pour l’instant, et
  leurs catégories sont saisies par des bénévoles. La liste des familles trop larges est écrite à la main.
- **Les mots qui arrêtent un nom sont une liste**, en français. Un nom tourné autrement passe à travers.
- **Vérifié sur des exemples écrits à la main** (`test/match.test.ts`), pas sur le catalogue entier d’un magasin.
