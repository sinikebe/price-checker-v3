# Ma liste

La liste est tout ce que le visiteur tient : ses articles, la quantité voulue pour chacun, et les produits qui lui vont, avec
les prix vus. Elle s’ouvre à l’accueil (`/`). Rien n’est demandé à un magasin avant « Chercher les prix », et rien n’est cherché
deux fois le même jour.

Si l’utilisateur a activé « Mémoriser mes recherches sur ces sites » dans l’extension, la liste
peut reprendre les prix d’une recherche manuelle du jour pour les mêmes mots, le même magasin
et le même mode. Les prix gardent leur heure de lecture et les listes partielles restent signalées.
La liste indique combien de recherches ont été reprises.

Les règles sont dans `public/app/items.js`, l’enregistrement dans `public/app/items-store.js`, l’écran dans
`public/app/view-list.js` et celui d’un article dans `public/app/view-article.js`. Elle peut être [partagée](shared-list.md) par un
lien.

## Un article

```js
{ id, name, words, need?, rules?, references, chosen, taken? }
```

| Champ | Ce qu’il tient |
|---|---|
| `id` | Un identifiant aléatoire. |
| `name` | Ce que le visiteur a écrit, cherché tel quel sauf si ses réglages disent le contraire : une ligne, de 2 à 80 caractères. |
| `words` | Les « autres mots » : jusqu’à 5 autres recherches pour le même article, de 2 à 100 caractères chacune. |
| `need` | La quantité voulue, si le visiteur en a donné une : `{ amount, unit }`, en `g`, `ml`, `piece` ou `pack` (des paquets). Voir [les quantités](where-to-buy.md#quantité-voulue). |
| `rules` | Ce que le visiteur demande en plus à ses produits, s’il demande quelque chose. Voir [Personnaliser](#personnaliser). |
| `references` | Les produits qui vont à l’article, 50 au plus, chacun avec le dernier prix vu dans chaque magasin. |
| `chosen` | `true` : le visiteur a coché ces produits, il y en a au moins un. `false` : c’est ce que [le site propose](matching.md), ou rien. |
| `taken` | Quand l’article a été pris, pendant [les courses](where-to-buy.md#mes-courses). Oublié après une semaine. |

- **100 articles au plus.** Deux articles n’ont pas le même nom, majuscules et espaces mises à part : ce serait la même
  recherche. Les accents comptent : « pâté » et « pâte » sont deux articles.
- **Une recherche par mot.** Le nom, sauf si le visiteur l’a décoché, et chaque autre mot sont cherchés une fois. Une recherche que deux articles partagent n’est
  faite qu’une fois.
- **Ajouter.** Le champ du haut ajoute un article. Plusieurs lignes collées d’un coup font autant d’articles, sans leur puce,
  leur case ni leur numéro quand chaque ligne en a un. « Annuler l’ajout » les retire ensemble, sauf ceux changés depuis.
- **Voir seulement des prix.** Sous le champ, « Voir seulement les prix de « … » » ouvre `#prix=` : les mêmes produits que pour
  un article, sans rien ajouter à la liste. « Ajouter à ma liste » en fait un article.
- **Renommer.** Ce que le site proposait part avec l’ancien nom. Ce que le visiteur a choisi reste.
- **Retirer.** De retour dans la liste, « Rétablir » remet l’article à sa place, tant que rien d’autre n’y a été fait.
- **Garder ou changer.** Dans un article, ce que le site propose est marqué « proposé », sans être coché. « Garder ce qui est
  proposé » l’accepte d’un geste ; cocher un produit en fait le choix du visiteur. Tout décocher rend la main au site.
- **Les prix se renouvellent seuls.** Toute recherche qui retrouve un produit gardé, choisi ou proposé, met son prix à jour.
- **Un produit coché que plus aucun magasin ne montre** reste à l’écran, tel qu’il a été vu en dernier.

Toutes les fonctions de `items.js` sont pures : elles rendent la même liste quand rien ne change.

## Personnaliser

Une fenêtre (`public/app/view-tune.js`) tient tout ce qui se règle pour un article. Elle s’ouvre en un geste à deux endroits : à
côté de « « … » ajouté. » juste après l’ajout, et dans l’article. Les règles sont dans `public/app/rules.js`, sans interface.

| `rules` | Dans la fenêtre | Effet |
|---|---|---|
| `unnamed` | « Chercher aussi le nom », décoché | Le nom n’est qu’une étiquette : il n’est ni cherché dans les magasins, ni comparé aux produits. Sans aucun autre mot, il reste cherché. |
| `banned` | « Ne pas montrer », 10 mots de 40 caractères au plus | Un produit dont le nom ou la marque contient ce mot est écarté. |
| `sort` | « Trier par » | L’ordre des produits, dans l’ordre où les critères ont été touchés : prix au kilo, au litre ou à la pièce, prix, Nutri-Score, sucres. Le suivant départage les égalités. |
| `made` | « Composition » | Bio, végétarien, sans additifs, sans huile de palme… Un produit doit tout respecter. |
| `score` | « Nutri-Score », « B ou mieux » | La moins bonne note acceptée. |
| `most` | Sucres, sel, matières grasses | Le plus de grammes acceptés dans 100 g ou 100 ml. |

- **Peu de gestes.** Chaque choix compte aussitôt : il n’y a rien à enregistrer. Ce qui est encore dans un champ quand la fenêtre se
  ferme, quelle que soit la façon, est pris aussi, sauf ce qui ne peut pas servir. Plusieurs mots se tapent d’un coup, séparés par des
  virgules ; ceux qui dépassent la limite sont nommés.
- **Le bas de la fenêtre compte** les produits gardés, écartés et de composition inconnue, à mesure. Le bouton dit « Chercher les
  prix » quand un mot reste à chercher, « Terminé » sinon.
- **Une unité par bouton.** Quand les magasins donnent des prix au kilo et à la pièce, chacun a le sien. Avant toute recherche, « prix au
  kilo, au litre ou à la pièce » suit l’unité de la plupart des produits.
- **Rien n’est redemandé aux magasins** pour un tri, un mot banni ou la composition : ce qui est gardé sur l’appareil est retrié.
- **Un produit coché reste**, même si les réglages l’écartent.
- **Illisible**, un réglage est écarté seul.

Ce que les réglages changent au choix des produits est décrit dans [quel produit pour un article](matching.md#ce-que-demande-le-visiteur).

## Sur l’appareil

`price-checker.items` (`localStorage`) contient `{ v: 1, items: [...] }`. Rien n’est envoyé au Worker.

- **Relecture prudente.** Un article illisible est écarté seul, comme un mot, un produit ou une quantité illisibles. De deux
  articles du même nom, le premier reste. Un choix sans produit n’en est plus un.
- **Liste illisible.** Elle est mise de côté sous `price-checker.items.illisible` avant d’être remplacée.
- **Plusieurs onglets.** Chaque action repart de ce qui est enregistré, puis l’écrit : un onglet n’écrase pas le travail d’un
  autre. Les onglets ouverts se mettent à jour.
- **Une proposition n’est écrite que par la page qui l’a trouvée** : une réponse reçue, une fiche relue ou un changement fait
  ici. Ce qu’un autre onglet enregistre est repris tel quel, sinon deux onglets se corrigeraient sans fin.
- **Enregistrement refusé.** La liste marche, le temps de la page, et l’écran le dit. Si le navigateur accepte de nouveau, ce
  qui a été fait ici rejoint ce qu’un autre onglet a enregistré entre-temps.

### Reprise des versions précédentes

Les versions précédentes gardaient deux choses à part, sous `price-checker.list` et `price-checker.basket`. Tant que
`price-checker.items` n’existe pas, la liste est faite de ces deux clés (`migrate`, dans `items.js`). Elle est écrite sous la
nouvelle clé au premier changement.

- Les articles de l’ancienne liste viennent d’abord, dans leur ordre, avec leurs mots.
- Chacun reçoit les produits qui étaient cochés pour lui : ceux de l’entrée qui porte son identifiant, sinon son nom. Ils
  deviennent son choix (`chosen: true`). La quantité voulue suit.
- Ce qui n’était que dans l’ancienne clé `price-checker.basket` suit, dans son ordre.
- Le texte qui avait servi à chercher un article, s’il n’est pas son nom, devient un autre mot, tant qu’il reste de la place.
- Deux entrées du même nom font une seule ligne, avec leurs produits réunis.

**Les deux anciennes clés ne sont jamais écrites ni effacées** : revenir à une version précédente ne perd rien. Une fois la
nouvelle clé écrite, elles ne sont plus relues. Rien d’autre n’est repris.

## Chercher les prix

`public/app/session.js` conduit la recherche, `public/app/list-search.js` la déroule, sans interface.

- **D’où elle part.** « Chercher les prix » dans la liste, pour tous les articles. Dans un article, pour lui seul ; ajouter un
  autre mot le cherche aussitôt. « Réessayer », pour un seul magasin. `#prix=` cherche ses mots quand on y vient depuis
  le site ; ouverte directement, l’adresse attend « Chercher les prix ».
- **Un seul onglet cherche à la fois.** Un verrou du navigateur (`navigator.locks`) le garantit : l’autre onglet le dit, ne
  demande rien, et montre les prix trouvés à mesure.
- **Avant de partir**, le site vérifie qu’une seule extension répond et relit ce que l’appareil garde. Sinon il dit pourquoi
  rien n’est parti : pas de magasin choisi, plus de 20 magasins, pas de connexion, pas d’extension, une recherche déjà en cours,
  ou « Tous les prix sont déjà ceux d’aujourd’hui ». Sans magasin ou sans extension, il mène à « Magasins ».
- **Plusieurs enseignes en même temps, jamais deux magasins de la même.** Chaque enseigne a sa file (`lanes`) : dans une file, toutes
  les recherches de la liste sont faites dans un magasin avant de passer au suivant, pour que son onglet serve à toutes. Les files
  avancent ensemble quand l’extension l’annonce (`search.parallel: 1`). Sinon, ou quand le visiteur a choisi d’agir lui-même, il
  n’y a qu’une file pour toute la liste.
- **Toutes les pages de résultats.** Une extension qui annonce `search.all_pages: 1` et ses étapes (`guidance`) reçoit `all_pages: true` : elle lit les pages
  une à une, avec une pause, et s’arrête après deux pages de suite où aucun produit ne porte un mot cherché. Le site accepte
  10 000 produits au plus par recherche.
- **Seulement ce qui manque.** Une recherche déjà faite aujourd’hui dans un magasin n’y est pas refaite (`toSearch`, dans
  `public/app/list-results.js`). Une recherche arrêtée reprend donc où elle en était. Une réponse dont aucun produit n’est
  utilisable ne compte pas : elle reste à faire, et le magasin a sa carte.
- **Chaque réponse sert dès qu’elle arrive.** Elle est gardée, renouvelle les prix des produits de la liste, et le site refait
  sa proposition pour les articles concernés. Leur ligne change aussitôt.
- **Un magasin qui échoue** garde sa raison, et le suivant continue. Rien n’est relancé tout seul. Seuls un arrêt demandé par
  le visiteur, ici ou dans l’onglet du magasin, et une extension arrêtée mettent fin à toute la recherche, dans toutes les
  enseignes. Une extension occupée ne met fin qu’à la file concernée, dont tous
  les magasins restants proposent « Réessayer ».
- **Arrêter** est possible à tout moment : les prix déjà trouvés restent. Un arrêt n’est pas un échec.
- **Elle continue** quand le visiteur change de vue. Elle s’arrête s’il quitte ou recharge la page, ou change ses magasins.
- **Pendant la recherche**, la barre du bas dit « Magasin 2 sur 5 » avec son nom, puis ce que fait l’extension. À plusieurs enseignes,
  elle dit « 4 magasins en cours, 1 fini sur 6 », puis une ligne par enseigne. Ce que le
  visiteur doit faire dans l’onglet du magasin s’affiche au-dessus de la liste : voir
  [les étapes](product-search.md#étapes-et-mode-manuel).
- **À la fin** : « Recherche terminée. », ou « Recherche arrêtée. Les prix déjà trouvés sont gardés. ». Chaque magasin qui n’a
  pas tout donné a sa carte, avec sa raison et « Réessayer ».
- **Le bouton principal** est « Chercher les prix » tant qu’il reste une recherche à faire aujourd’hui, « Mettre à jour les
  prix » quand tous les articles ont déjà une réponse. Quand il ne reste rien à chercher, c’est « Voir où acheter ».

Les réponses sont gardées sur l’appareil, hors de `localStorage` : voir [les résultats gardés](product-search.md#résultats-gardés).

### Contrat avec l’extension

Une extension dont le `pong` contient `search.batch = { max: 10 }` reçoit les recherches d’un magasin par groupes :

- `pc-app/search` porte `queries` (1 à `max` textes, 10 au plus) à la place de `query` ; le reste de la demande ne change pas ;
- chaque recherche donne un message `search-part` avec son `index` et les champs d’un `search-results`, contrôlés de la même
  façon ; `search-done` termine la demande ;
- un refus est l’`aborted` habituel : les parties déjà reçues restent valables ;
- le délai de 120 secondes repart à chaque partie, et à chaque étape qui dit autre chose quand toutes les pages sont demandées ; une fois dépassé, la demande est annulée et la suivante attend que
  l’extension ait fini, 3 secondes au plus ;
- un `index` hors de la demande ou déjà reçu, une autre forme et un message tardif sont ignorés. Une fin reçue avant toutes
  les parties vaut `invalid_response`.

Deux recherches qui se ressemblent pour les pages des magasins (accents, majuscules, ponctuation, « œ » et « oe » : `shopLook`
dans `public/app/product-search.js`) ne sont jamais dans le même groupe : « pâte » et « pâté » sont faites toutes les deux,
l’une après l’autre. Avec une extension sans `batch`, les mêmes recherches partent une à une avec `query`, dans l’ordre de la liste.

## Les états d’une ligne

Une ligne par article, dans l’ordre de la liste. Elle mène à l’article. Ce qu’elle dit est décidé dans
`public/app/item-row.js`, dans cet ordre :

| État | Quand | Sous le nom | À droite |
|---|---|---|---|
| Avec un prix | un de ses produits a un prix dans un magasin choisi | le produit, « Proposé : » si le visiteur ne l’a pas choisi, l’âge du prix s’il n’est pas du jour | le prix et le magasin |
| En cours | une de ses recherches est celle que le magasin fait en ce moment | « Recherche en cours… » | |
| À préciser | son produit a un prix, mais il faut savoir ce que contient un paquet pour la quantité voulue | « Contenu du paquet à préciser » | « Préciser » |
| Pas compté | son produit est indisponible, ou vendu dans une autre unité que la quantité voulue | « Indisponible en ce moment », « Vendu dans une autre unité » | « Changer » |
| À choisir | les magasins ont montré des produits, aucun ne donne de prix | « 3 produits possibles », ou « Rien de sûr : à vérifier » | « Choisir » |
| En attente | une de ses recherches est dans la recherche en cours | « En attente » | |
| Ailleurs | il a des produits, sans prix dans les magasins choisis | « Pas de prix dans vos magasins », ou le produit quand il est choisi | |
| Rien | les magasins ont répondu sans aucun produit | « Rien trouvé » | « Changer » |
| Nouveau | rien n’a encore été cherché | « Pas encore de prix » | |

- **Le prix affiché** est ce qui est à payer dans le magasin où l’article coûte le moins, compté
  [comme dans « Où acheter »](where-to-buy.md#ce-que-la-liste-coûte-dans-un-magasin).
- **« Pas encore de prix »** n’est écrit qu’une fois relu ce que l’appareil garde : avant, la ligne ne dit rien.
- **« Rien trouvé »** ouvre l’article sur « Essayer un autre mot ». « Garder sans prix » laisse l’article dans la liste.
- **Les lignes restent en place** pendant une recherche : elles ont deux lignes de texte quoi qu’on sache, seul le texte change.

## Limites

- « Aujourd’hui » suit l’horloge de l’appareil. Il n’y a pas de bouton pour refaire le jour même une recherche déjà faite.
- Si le navigateur refuse de garder les résultats, ils ne valent que tant que la page reste ouverte.
- Une réponse déjà en route quand le visiteur arrête est perdue.
- Un onglet resté sur une version précédente du site ne connaît pas cette liste, et ce qu’il change n’y entre plus.
