# Fiches Open Food Facts

Chaque produit qui a un code-barres sûr peut recevoir ce qu’en dit [Open Food Facts](https://world.openfoodfacts.org) :
catégories, Nutri-Score, groupe NOVA, note environnementale, quelques labels, sucres, sel, matières grasses, additifs, huile de palme et
régime. Le site s’en sert de trois façons : il affiche le Nutri-Score sur la ligne d’un produit, les catégories aident à dire
[quel produit va à un article](matching.md), et le reste sert à [personnaliser un article](shopping-list.md#personnaliser). La note
environnementale n’est pas encore utilisée.

## Pourquoi un index à nous

Une recherche montre 100 à 300 codes-barres, une liste de courses 1 000 à 3 000. Le 27 décembre 2026, Open Food Facts limite la
lecture produit par produit à 15 par minute, refuse souvent sans compte la recherche par plusieurs codes, et recommande son export
au-delà de quelques centaines de produits. Le projet en tire donc un index, servi avec le site : un téléchargement par mois au lieu
d’appels à chaque visite, une lecture hors ligne, et aucune liste de produits envoyée à qui que ce soit.

C’est l’exception, limitée à cette fonctionnalité, à la règle de ne pas recopier un catalogue externe. L’index ne reprend ni nom,
ni marque, ni quantité, ni image : le magasin les donne déjà.

## Fabrication de l’index

`scripts/off-index.mjs` lit l’export CSV en continu (1,6 Go compressé, environ une minute, moins de 500 Mo de mémoire) et garde les produits
vendus en France qui ont un code EAN-8 ou EAN-13 et au moins une catégorie, un Nutri-Score ou un groupe NOVA. Les numéros qu’une enseigne se
donne (préfixes 02, 04 et 2 ; 0 et 2 pour un EAN-8) sont écartés : ils désignent un autre produit ailleurs. Au 27 décembre 2026 :
588 139 produits sur 1,31 million vendus en France. Avec la composition, mesuré sur l’export du 2 janvier 2027 : 588 195 produits, 20,5 Mo, environ 6,6 Mo une fois compressés.

Part de ces produits où l’export donne chaque chose : sucres et matières grasses 82 %, sel 79 %, Nutri-Score 71 %, additifs et analyse des
ingrédients 50 %, groupe NOVA 49 %. Les allergènes n’y sont presque jamais remplis : ils ne sont pas repris.

Le workflow `Index Open Food Facts` s’exécute à chaque fusion vers `dev` ou `main` :

1. il lit la date et les colonnes (`signs`) de l’index publié, et s’arrête là s’il a moins de 30 jours et toutes ses colonnes ;
2. sinon il fabrique l’index, en une tentative par jour et par branche au plus : un échec qui dure ne retélécharge pas l’export à chaque fusion.
   Un export coupé, où une colonne manque ou s’est vidée, ou qui donnerait moins de 90 % des produits de l’index précédent est refusé : celui-ci reste.
   Si la tentative du jour a déjà eu lieu, l’exécution s’arrête avec un avertissement : un index à refaire n’est pas passé sous silence ;
3. il remplace dans la release `donnees-off` l’archive `off-index-<format>.tar.gz`, puis `index-<format>.json` qui porte sa date. Aucun commit, aucun
   secret à créer, et rien à voir avec les numéros de version du site. Pendant le remplacement, l’archive peut manquer quelques secondes.

Une vraie baisse de plus de 10 % des produits (un ménage chez Open Food Facts, par exemple) est donc refusée elle aussi. Pour l’accepter après
vérification : supprimer de la release `donnees-off` le fichier `index-<format>.json`, qui porte le nombre de produits de l’index précédent, puis
attendre une fusion d’un autre jour que la tentative refusée ; l’archive reste en place entre-temps. Augmenter le [format](#format) a le même effet, sous un autre nom.

Il n’y a pas de tâche programmée : GitHub ne lance que celles de la branche par défaut, et le site ne prend un nouvel index qu’à son
déploiement. Un index refait après une fusion est donc en ligne au déploiement **suivant**. Sans fusion pendant des mois, il vieillit ;
sa date est dans `index.json`. Une PR ne le fabrique pas : les tests utilisent un petit export inventé, et un changement du script s’essaie sur son
poste avec `node scripts/off-index.mjs build <export .csv.gz> <dossier>`.

## Format

| Fichier | Contenu |
|---|---|
| `index.json` | format `v`, date `built`, colonnes `signs`, source, licence, et pour chaque morceau son nom, son premier code `from`, son nombre de produits et son poids |
| `p/<n>-<empreinte>.json` | un seizième des produits, dans l’ordre des codes ; le nom contient le début du SHA-256 du contenu |
| `LICENCE.txt` | mention à garder avec les fichiers |

Dans un morceau, chaque colonne a une entrée par produit : `e` les codes (13 chiffres, écrits comme des écarts), `c` et `l` la liste de
catégories et celle de labels (une position dans `lists`, dont les éléments sont des positions dans `tags`), `s` le Nutri-Score, `n` le groupe NOVA et `g` la note
environnementale (`A` pour A+), en un caractère. `-` veut dire inconnu. La composition a les siennes, décrites dans `public/app/off-format.js` :

| Colonne | Contenu |
|---|---|
| `u`, `o`, `f` | sucres, sel et matières grasses pour 100 g, par paliers : de 0,5 g en 0,5 g jusqu’à 10 g, puis plus larges (0,1 g pour le sel jusqu’à 3 g). Toujours le palier au-dessus : un produit ne passe jamais pour en contenir moins qu’il n’en a |
| `a` | nombre d’additifs, 9 au plus |
| `p` | huile de palme : `y` ou `n`. « Peut en contenir » vaut `y` |
| `w` | régime : `v` végan, `g` végétarien et pas végan, `m` végétarien et peut-être végan, `n` ni l’un ni l’autre |

**Ajouter une colonne ne change pas le format** : une page d’avant ne la lit pas, et une page de maintenant qui ne la trouve pas ne sait rien de
ce qu’elle dit. `signs` nomme les colonnes présentes : il suffit qu’il en manque une pour que l’index soit refait à la fusion suivante. Changer le reste de cette forme demande d’augmenter `OFF_FORMAT` dans `public/app/off-format.js`, que le script (`FORMAT`), la préparation du site et les pages partagent :
l’index est refait à la fusion sous un autre nom, et le site de l’autre branche garde le sien.

## Sur le site

- **À la préparation du site.** Sur Cloudflare (`WORKERS_CI`), `scripts/build-site.mjs` télécharge l’archive par son adresse publique,
  sans API ni secret, en sept essais espacés de dix secondes : elle peut manquer quelques secondes pendant son remplacement.
  `scripts/off-archive.mjs` la déballe dans un dossier temporaire et la vérifie : format `v`, chaque morceau nommé par `index.json` présent
  avec l’empreinte de son nom, aucun autre fichier, 25 Mio au plus par fichier (la limite de Cloudflare). Elle est alors copiée dans
  `.site/off/`, servie sous `/off/`. Le numéro de format est dans `public/app/off-format.js` : il donne le nom de l’archive et ce que les pages
  acceptent de lire.
- **Sans index, le site est déployé quand même.** Archive introuvable ou abîmée : la préparation l’écrit dans son journal
  (`WARNING: the site is prepared WITHOUT the Open Food Facts index…`) et continue. Le site marche alors sans fiches ; le
  déploiement suivant réessaie.
- **Ailleurs, rien n’est téléchargé** (poste de travail, CI, tests). Pour essayer avec un index : `OFF_INDEX=<adresse, archive ou dossier> npm run build:site`,
  ou la même variable devant `npm run dev`. `OFF_INDEX=` vide, sur Cloudflare, prépare le site sans index.
- **Ni copie hors ligne, ni version.** `scripts/site-files.mjs` laisse `off/` hors de la liste du service worker et hors de l’empreinte du site :
  un nouvel index ne fait pas proposer « Une nouvelle version est disponible », et le navigateur ne le recopie pas à chaque version.
  `public/sw.js` n’a pas changé : il ne supprime que ses propres copies, nommées par leur version.
- **Sur l’appareil.** `public/app/off.js` garde l’index entier dans un cache à lui (`price-checker-off`, Cache API) : environ 7 Mo à
  télécharger la première fois, 20 Mo une fois déballés. `index.json` est demandé au réseau à la première lecture après l’ouverture du site ; sans réponse, l’index gardé sert.
  Un nouvel index ne remplace l’ancien qu’une fois tous ses morceaux arrivés, puis les anciens morceaux sont supprimés ; un téléchargement interrompu
  reprend où il s’était arrêté. Un morceau disparu parce que le site a été déployé entre-temps fait relire `index.json`, une fois.
  Là où le navigateur ne laisse rien garder (certaines fenêtres privées, stockage plein), l’ancien index sert encore s’il est là ; sinon seuls les
  morceaux utiles sont lus sur le réseau.
- **Économiseur de données.** Quand le navigateur l’annonce (`navigator.connection.saveData`), rien n’est téléchargé.
  Un index déjà sur l’appareil continue de servir. Firefox et Safari ne donnent pas ce réglage : l’index y est téléchargé.
- **Quand.** Après chaque réponse d’un magasin pendant une recherche, et à l’ouverture d’un article ou de `/#prix=`, pour les
  produits à l’écran. La lecture ne retarde jamais les résultats. Rien n’est demandé quand aucun produit n’a de code-barres
  utilisable. Une lecture à la fois, un morceau après l’autre : le site reste utilisable sur un téléphone lent. Ce qui a été
  trouvé reste en mémoire le temps de la page (`public/app/session.js`).
- **Quels codes.** Seulement le code-barres sûr d’une offre, de 8 ou 13 chiffres. Jamais un numéro qu’une enseigne se donne
  (préfixes 02, 04 et 2), une liste de codes possibles, un nom, ni un code de 12 ou 14 chiffres. Auchan ne donne pas de code-barres dans ses
  résultats : l’extension, depuis la 0.18.0, ajoute ceux qu’elle a pu lire sans doute sur les fiches produit ouvertes par le visiteur. Les autres produits Auchan n’ont pas de fiche.
- **Trois réponses, jamais confondues.** Une fiche, pas de fiche dans l’index, pas de code-barres utilisable. Une lecture qui échoue
  n’est jamais retenue comme « pas de fiche » : elle est refaite au retour du réseau, dès qu’une autre
  lecture réussit, ou à la recherche suivante après dix secondes au moins. Dans une fiche, ce qu’Open Food Facts
  ne sait pas reste inconnu : aucun Nutri-Score n’est déduit d’un nom.
- **Deux voix séparées.** Ce que dit le magasin (nom, marque, quantité, prix) n’est jamais modifié par une fiche. Les données
  d’Open Food Facts ne sont enregistrées ni avec les résultats gardés, ni dans la liste : elles se retrouvent depuis l’index.
- **Nutri-Score.** « Nutri-Score B » en texte, à la fin de la petite ligne du produit, dans un article et dans `/#prix=` ; rien
  quand il est inconnu, et pas de logo, qui est une marque. Il s’ajoute sans déplacer ce que le visiteur lit. Un produit gardé
  que plus aucun magasin ne montre ne l’affiche pas.
- **Catégories.** Elles peuvent écarter un produit de ceux que le site juge évidents pour un article, jamais en ajouter un.
  Quand les fiches arrivent, ce que le site propose est refait. Voir [les règles](matching.md#ce-que-peuvent-les-fiches-open-food-facts).
- **Source.** Dès qu’un Nutri-Score est à l’écran, une ligne nomme Open Food Facts et la licence ODbL, avec leurs liens, comme
  la licence le demande.
- **Le compte des fiches.** Après une recherche de prix, « Détail de la recherche » ajoute une ligne : « Open Food Facts :
  42 fiches sur 60 produits, 12 sans code-barres. »
- **Ce que l’écran ne dit pas.** Un téléchargement en cours, des fiches indisponibles ou l’économiseur de données ne sont pas
  annoncés aujourd’hui : le produit n’a simplement pas de Nutri-Score. La session connaît cet état (`records`), aucun écran ne
  l’affiche.
- **Vie privée.** Aucune requête ne part vers Open Food Facts, et aucun code-barres ne quitte l’appareil : seuls des morceaux entiers de
  l’index sont demandés au site, les mêmes pour tous.

## Licence

Les données sont sous [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). L’index est une base dérivée : il est diffusé sous la même
licence, avec le script qui le fabrique. Les prix et les références des magasins restent dans des données séparées.
