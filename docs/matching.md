# Quel produit pour un article

Un magasin répond à une recherche par bien plus que ce qui est demandé : du beurre et du fromage pour « œufs ». Le site trie
ces produits, en propose un par magasin quand il est assez sûr, et laisse le choix au visiteur sinon.

Les règles sont dans `public/app/match.js`, sans page ni stockage. Elles ne lisent que des noms, et la catégorie d’un produit
quand sa [fiche Open Food Facts](open-food-facts.md) la donne. Rien n’y contacte un magasin.

## Lire un nom

- **Les mots.** Majuscules, accents et « œ » ne comptent pas. Les nombres et les quantités sont retirés (« 6 », « x12 »,
  « 500 g »). Un « s » ou un « x » final est retiré aux mots de plus de trois lettres.
- **Un article fait seulement de chiffres** (« 1664 ») est cherché par ces chiffres, dans le nom et dans la marque.
- **Les accents départagent quand les deux côtés en ont.** « pâté » n’est pas « pâtes ». Écrit sans accent, « pates » va aux deux.
- **La marque est retirée du nom**, où qu’elle soit. Si le visiteur a écrit la marque, ses autres mots sont cherchés dans le nom.
- **Le début ne compte pas** quand il dit seulement l’emballage ou vante le produit : lot, boîte, sachet, bio, mini…
  « petit » n’en fait pas partie : pour « beurre », un « petit beurre » est seulement « moins sûr ».
- **Le nom s’arrête** là où il dit ce que le produit contient, son goût ou son usage : « au », « aux », « avec », « sans »,
  « pour », « goût », « saveur », « façon », « fourré »…, ou à une virgule, une parenthèse, un tiret.
- **Le premier mot est la chose.** Une « sauce tomate » est une sauce.
- **Les mots de liaison de l’article comptent quand le nom les reprend.** « Sucre en poudre », « pâte à tartiner », « riz au
  lait », « croquettes pour chat » : un nom qui commence par ces mêmes mots, liaisons comprises, commence par l’article. Sinon
  seuls les autres mots sont cherchés (« chocolat lait » pour « chocolat au lait »).

Le nom de l’article et chacun de ses autres mots sont essayés ; le plus sûr compte. Quand deux magasins nomment un même produit
de deux façons, la plus claire compte.

## Évident, moins sûr, sans rapport

| Le nom du produit… | Exemple pour « pâtes » | Groupe |
|---|---|---|
| commence par les mots demandés | « Pâtes fraîches » | évident |
| commence par le premier mot demandé et contient les autres avant ce qui dit le contenu ou l’usage | « Lait UHT demi-écrémé » pour « lait demi-écrémé » | évident |
| commence par eux, au singulier quand le pluriel est demandé | « Pâte à tartiner » | évident si aucun nom ne fait mieux, sinon moins sûr ; jamais proposé |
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
- **Une fiche qui confirme.** Quand au moins trois produits servent de repère, un produit que sa fiche n’écarte pas est
  « confirmé » : il peut être proposé quel que soit son nom.

Les fiches arrivent après les résultats. Tant qu’elles ne sont pas là, seuls les noms comptent ; quand elles arrivent, ce que
le site propose est refait, et peut changer.

## Ce que demande le visiteur

Les [réglages d’un article](shopping-list.md#personnaliser) passent avant tout le reste (`judge` et `comparing`, dans
`public/app/rules.js`). Ils donnent à chaque produit l’une de trois réponses :

- **Il convient.** Il suit les règles de cette page.
- **Il est écarté** : il contient un mot banni, ou sa fiche dit qu’il ne convient pas. Il passe dans un groupe replié, « 4 produits écartés
  par vos réglages », n’est jamais proposé et ne compte pas pour juger les autres.
- **On ne sait pas** : pas de fiche, ou une fiche qui ne le dit pas. Il passe après les autres avec « composition inconnue », et n’est jamais
  proposé.

**Un mot banni** est un mot entier, dans le nom ou la marque, lu comme le reste : sans majuscules, accents, ligatures ni pluriel. « caille »
écarte « œufs de cailles », pas « fromage caillebotte ». Plusieurs mots se suivent : « plein air ». Après « sans », un mot ne compte
pas : bannir « sucre » garde « sans sucres ajoutés » et « sans sel ni sucre », bannir « palme » garde « sans huile de palme ». « Zéro »
compte de même devant ce qu’un produit peut ne pas contenir (sucre, sel, alcool, calories… : la liste `ZERO` de `words-of.js`). Mais bannir
« canard » écarte « terrine sans conservateur de canard ».

**La composition** vient de la fiche Open Food Facts. Le nom du produit suffit quand il le dit : « bio », « sans gluten », « Label Rouge ».
Bio, sans gluten, sans lactose, origine protégée, Label Rouge et fabriqué en France se lisent sinon dans les labels de la fiche. Une
fiche sans le label écarte le produit : du riz que personne n’a étiqueté « sans gluten » est écarté, même s’il n’en contient pas. Il
reste consultable.

**L’ordre demandé** remplace celui du prix au kilo, dans les évidents et dans les moins sûrs. Ce qui n’est pas connu passe en dernier. À égalité,
le prix au kilo, au litre ou à la pièce départage, puis le prix à payer, à l’écran comme dans la proposition. Le
site propose alors le premier produit sûr de chaque magasin dans cet ordre, et ce produit n’y est compté que pour les magasins où il vient en premier.

**Un nouveau réglage** retire aussitôt ce que le site proposait s’il ne convient plus, ou si rien ne dit qu’il convient encore, même quand
l’appareil n’a pas les résultats de la recherche. Un nouvel ordre seul, lui, attend alors la prochaine recherche.

## Ce que le site propose

Dans chaque magasin, le site propose **le produit évident et sûr, en vente, qui coûte le moins au kilo, au litre ou à la
pièce**, ou le premier dans [l’ordre demandé](#ce-que-demande-le-visiteur). À prix au kilo égal, celui qui coûte le moins à payer. Tous les magasins sont comparés dans la même unité.

Évident ne suffit pas : « Pommes de terre », « Sel régénérant lave-vaisselle » ou « Lait de toilette » commencent par
l’article. Un produit évident n’est jamais **sûr** si le mot qui suit l’article en fait un autre aliment : « pommes
noisettes », « crème dessert », « lait d’amande » (la liste `TURNS`), sauf si le visiteur a écrit ce mot, ou un article de
plusieurs mots. Sinon, il l’est dans l’un de ces deux cas.

1. **Sa fiche le confirme** (voir plus haut).
2. **Son nom est ordinaire**, et rien ne dit le contraire :
   - le nom commence par l’article tel qu’il est demandé : pas au singulier pour un pluriel (« Œuf surprise » pour « œufs »),
     et avec ses accents quand l’article en a (« The Market » n’est pas du « thé ») ;
   - l’article n’est pas suivi de « de », « du », « des » (« lait de coco », « pommes de terre »), sauf devant un mot qui dit
     seulement d’où vient le produit : poule, vache, ferme, campagne, France, pays, région, terroir, montagne, saison,
     tradition, table, « de nos… », « de chez… » (la liste `SAME`) ;
   - il n’est pas suivi non plus de « au », « à la », « en », « avec », « sauce »… (« riz au lait », « lait en poudre »), sauf
     si l’article demandé le dit lui-même ;
   - aucun mot du nom n’envoie à un autre rayon : lave-vaisselle, linge, moteur, toilette, corps, cheveux, visage, douche,
     bain, solaire, massage, démaquillant, nettoyant, chien, chat, animaux, jouet, bougie, chocolat, surprise, bonbon (la
     liste `ELSEWHERE`), sauf si le visiteur a écrit ce mot (« papier toilette », « croquettes pour chat ») ;
   - le mot qui suit l’article est absent (« Sel »), ou porté aussi par un produit confirmé, ou par au moins trois noms
     différents parmi les évidents (« Sel fin », « Sel fin iodé », « Sel fin de mer »). Un nom isolé peut être n’importe quoi.
     Le même nom montré par deux magasins sous deux numéros compte une fois ;
   - sa fiche n’est pas « absente » alors que les fiches confirment au moins trois autres produits : là où Open Food Facts
     connaît les autres, un produit qu’il ne connaît pas n’est pas ordinaire.

Un produit sans code-barres sûr (la plupart de ceux d’Auchan) ou dont la fiche n’est pas encore arrivée n’a que son nom : il
est jugé par la règle 2, et profite des produits confirmés des autres magasins qui portent le même mot. Un magasin sans
produit sûr n’a pas de proposition ; les autres gardent la leur.

- **Sans prix au kilo.** Si aucun produit évident n’en a, un magasin n’a de proposition que s’il n’y montre qu’un seul
  produit évident, et que ce produit est sûr.
- **Un seul produit par numéro.** Quand deux magasins d’une enseigne donnent un même numéro interne à deux produits, le site
  propose celui qui coûte le moins à l’unité, et l’autre magasin propose son suivant. Sans prix à l’unité pour les comparer, il
  n’en propose aucun. Un même produit que deux magasins n’écrivent pas pareil (marque, contenu ou accents d’un seul côté) compte pour
  deux : rien ne dit que c’est le même.
- **Avec ses prix.** Un produit proposé est gardé avec le prix de chaque magasin qui le montre, ou de ceux où il vient en premier quand le visiteur a choisi l’ordre. Il compte dans les totaux de
  « [Où acheter](where-to-buy.md) », qui le signale : « 2 produits sont proposés par le site. Vérifiez-les. »
- **Tant que le visiteur n’a rien choisi.** Une proposition est refaite à chaque recherche de l’article. Renommer l’article
  l’efface. Cocher ou décocher un produit en fait un choix : le site ne propose plus. Tout décocher lui rend la main.
- **Marqué « proposé »**, sur la ligne de la liste et à côté du produit coché.

Le site ne propose rien quand :

- aucun produit n’est évident ;
- aucun nom ne commence par les mots demandés tels qu’ils sont demandés ;
- les fiches écartent plus de produits qu’elles n’en gardent ensemble ;
- aucun produit évident n’est sûr, dans aucun magasin ;
- aucun magasin n’a de produit à proposer, et l’un d’eux en montre plusieurs sans prix au kilo.

## Quand la liste dit « Choisir »

La ligne d’un article montre son prix dès qu’un produit, proposé ou choisi, a un prix dans un magasin choisi. Sinon, si les
magasins ont montré des produits, elle dit « Choisir », avec « 3 produits possibles » (le nombre d’évidents) ou « Rien de
sûr : à vérifier » quand aucun ne l’est. Les autres états sont décrits avec [la liste](shopping-list.md#les-états-dune-ligne).

Un doute donne donc une ligne sans prix, jamais un prix douteux.

## Limites

- **Des noms, pas du sens.** « Pommes de terre » commence par « pommes » : elles sont évidentes, donc montrées en tête, mais
  jamais proposées sans fiche qui les confirme. Restent les noms que rien ne distingue : trois « Lait amande », trois « Crème
  glacée » ou trois « Fromage blanc » sans fiche sont ordinaires pour « lait », « crème » et « fromage ». Écrire l’article plus
  précisément, ou choisir soi-même, règle le cas.
- **Plus de « Choisir » sans fiches.** Les règles de sûreté écartent aussi de bons produits : « Farine de blé », « Sucre de
  canne », « Sucre en poudre », une variété de pommes seule de son nom. Tant que les fiches ne sont pas là, ou pour un
  magasin seul sans code-barres, ces articles restent plus souvent sans proposition.
- **Les fiches peuvent se tromper de majorité.** Si la plupart des produits évidents montrés sont d’une autre espèce (des
  plats de pâtes pour « pâtes »), ce sont eux que les fiches confirment.
- **Quatre listes de mots écrites à la main** : ce qui ne change pas la chose après « de », ce qui en fait un autre aliment, ce
  qui envoie à un autre rayon, et les familles trop larges d’Open Food Facts.
- **Le moins cher, pas le plus proche.** Pour « lait », le site propose le moins cher au litre parmi les évidents : entier
  ou écrémé, bio ou non, de n’importe quelle marque. Pour un produit précis, l’écrire, le cocher ou personnaliser l’article.
- **Le prix au kilo est celui que le magasin écrit.** Faux chez lui, il fausse l’ordre et la proposition.
- **Une seule unité.** Un magasin qui vend à la pièce ce que les autres vendent au kilo n’a pas de proposition.
- **Les pluriels simples seulement** : « s » et « x » en fin de mot.
- **Les fiches sont incomplètes.** Elles manquent pour les produits sans code-barres sûr, comme la plupart de ceux d’Auchan, et
  leurs catégories sont saisies par des bénévoles. La liste des familles trop larges est écrite à la main.
- **Les mots qui arrêtent un nom sont une liste**, en français. Un nom tourné autrement passe à travers.
- **Vérifié sur des exemples écrits à la main** (`test/match.test.ts`), et mesuré sur des noms de produits d’Open Food Facts
  pour 42 articles courants, pas sur les réponses réelles d’un magasin.
