# Fiches Open Food Facts

Pour trier et filtrer plus tard les résultats d’une recherche, chaque produit qui a un code-barres peut recevoir ce qu’en dit
[Open Food Facts](https://world.openfoodfacts.org) : catégories, Nutri-Score, groupe NOVA, note environnementale et quelques labels.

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
588 139 produits sur 1,31 million vendus en France, 17 Mo, environ 5,4 Mo une fois compressés par Cloudflare.

Le workflow `Index Open Food Facts` s’exécute à chaque fusion vers `dev` ou `main` :

1. il lit la date de l’index publié et s’arrête là s’il a moins de 30 jours ;
2. sinon il fabrique l’index, en une tentative par jour et par branche au plus : un échec qui dure ne retélécharge pas l’export à chaque fusion.
   Un export coupé, où une colonne manque ou s’est vidée, ou qui donnerait moins de 90 % des produits de l’index précédent est refusé : celui-ci reste ;
3. il remplace dans la release `donnees-off` l’archive `off-index-<format>.tar.gz`, puis `index-<format>.json` qui porte sa date. Aucun commit, aucun
   secret à créer, et rien à voir avec les numéros de version du site. Pendant le remplacement, l’archive peut manquer quelques secondes.

Il n’y a pas de tâche programmée : GitHub ne lance que celles de la branche par défaut, et le site ne prend un nouvel index qu’à son
déploiement. Un index refait après une fusion est donc en ligne au déploiement **suivant**. Sans fusion pendant des mois, il vieillit ;
sa date est dans `index.json`. Une PR ne le fabrique pas : les tests utilisent un petit export inventé, et un changement du script s’essaie sur son
poste avec `node scripts/off-index.mjs build <export .csv.gz> <dossier>`.

## Format

| Fichier | Contenu |
|---|---|
| `index.json` | format `v`, date `built`, source, licence, et pour chaque morceau son nom, son premier code `from`, son nombre de produits et son poids |
| `p/<n>-<empreinte>.json` | un seizième des produits, dans l’ordre des codes ; le nom contient le début du SHA-256 du contenu |
| `LICENCE.txt` | mention à garder avec les fichiers |

Dans un morceau, chaque colonne a une entrée par produit : `e` les codes (13 chiffres, écrits comme des écarts), `c` et `l` la liste de
catégories et celle de labels (une position dans `lists`, dont les éléments sont des positions dans `tags`), `s` le Nutri-Score, `n` le groupe NOVA et `g` la note
environnementale (`A` pour A+), en un caractère. `-` veut dire inconnu. Changer cette forme demande d’augmenter `FORMAT` :
l’index est refait à la fusion sous un autre nom, et le site de l’autre branche garde le sien.

## Licence

Les données sont sous [ODbL 1.0](https://opendatacommons.org/licenses/odbl/1-0/). L’index est une base dérivée : il est diffusé sous la même
licence, avec le script qui le fabrique. Les prix et les références des magasins restent dans des données séparées.
