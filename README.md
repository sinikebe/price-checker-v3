# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers.

## État actuel

Le site répond à une question : où acheter sa liste de courses pour le moins cher, dans ses magasins ? Il tient en trois lieux
([l’interface](docs/interface.md)) :

- **[Ma liste](docs/shopping-list.md).** Des articles écrits librement, avec une quantité si on veut. « Chercher les prix » les
  cherche en une fois dans les magasins choisis, un magasin après l’autre. Pour chaque article, le site
  [propose un produit](docs/matching.md) par magasin quand il est assez sûr, et laisse choisir sinon. Chaque prix est un lien
  vers la page du produit chez le magasin.
- **[Où acheter](docs/where-to-buy.md).** Le magasin où la liste coûte le moins, avec le nombre d’articles comptés ; puis, s’ils
  font mieux, deux magasins ou plusieurs. De là, la liste des courses par magasin, à cocher.
- **[Magasins](docs/store-selection.md).** Les magasins sont cherchés autour d’une commune, sur les sites des enseignes, puis
  cochés.

Autour :

- [partager la liste](docs/shared-list.md) par un lien, sans compte : chacun voit les ajouts et ce qui est pris ;
- pendant une recherche, l’étape où en est l’extension et ce que le visiteur doit faire dans l’onglet du magasin ; un
  [mode manuel](docs/product-search.md#étapes-et-mode-manuel) lui laisse toutes les actions ;
- le Nutri-Score des produits, depuis un [index Open Food Facts](docs/open-food-facts.md) servi avec le site ;
- une page pour installer la bêta Chrome ou le ZIP de test, vérifier la connexion et essayer la recherche (`/tester-extension`) ;
- un site consultable hors ligne et installable comme application, qui propose la mise à jour quand une nouvelle version est disponible.

Les prix et les magasins viennent des sites des enseignes, par l’extension : Carrefour en drive, Auchan, Intermarché et U en
drive et livraison, selon les capacités de l’extension installée. Rien n’est demandé à un magasin sans une action du visiteur,
et rien n’est cherché deux fois le même jour. Voir [le contrat et les limites](docs/product-search.md).

La liste peut reprendre les prix des recherches effectuées le jour même chez une enseigne quand la mémorisation
est activée dans le menu de l’extension. [Confidentialité de l’extension](public/confidentialite.html).

Choix faits jusqu'ici :

- **Pas de compte.** La liste, les magasins et les prix trouvés restent sur l'appareil (`localStorage`, IndexedDB). Une liste que l'on choisit de partager est aussi gardée sur le serveur, avec les produits retenus, leurs prix et les magasins choisis.
- **Pas de framework ni de bundler pour le site.** Les pages sont du HTML, du CSS et des modules JavaScript ; un script insère le footer et sa version, puis génère le manifeste hors ligne avant de servir les fichiers. Les types JSDoc sont vérifiés par `npm run typecheck`.
- **Base de données :** une petite base SQLite par liste partagée (Durable Object), et rien d'autre.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Sources du site statique : `index.html`, deux pages à lire, feuilles de `style/`, modules de `app/` |
| `public/style/` | `base.css` pour ce qui est commun, une feuille par vue, `pages.css` pour les pages à lire |
| `public/_redirects` | Les anciennes adresses `/liste` et `/produits` mènent à l'accueil |
| `templates/footer.html` | Footer partagé : version et lien vers les nouveautés |
| `scripts/build-site.mjs` | Prépare les fichiers servis dans `.site/` (hors Git) |
| `public/nouveautes.html` | Changelog succinct, limité aux changements visibles |
| `public/app/app.js` | Quelle vue l'adresse demande, où elle se place et ce qui prend le focus ; trois colonnes sur un ordinateur |
| `public/app/session.js` | Ce que les vues partagent : la liste, les magasins, les résultats gardés, la recherche en cours |
| `public/app/view-list.js`, `public/app/item-row.js` | « Ma liste » ; ce que dit la ligne d'un article |
| `public/app/view-article.js`, `public/app/view-prices.js` | Un article et ses produits à cocher ; les prix de quelques mots, sans les ajouter |
| `public/app/product-list.js`, `public/app/product-line.js` | Les lignes de produits de ces deux vues, en liste ou en tableau ; ce que dit une ligne, sans interface |
| `public/app/view-where.js`, `public/app/outcomes.js` | « Où acheter » ; les façons d'acheter qui valent d'être dites, sans interface |
| `public/app/view-shopping.js`, `public/app/shopping.js` | « Mes courses » par magasin, ou toute la liste ; ce qu'il faut prendre où, sans interface |
| `public/app/view-share.js`, `public/app/sharing.js`, `public/app/shared.js` | Partager et rejoindre une liste ; la connexion au serveur ; ce qui est partagé et la réunion de deux listes, sans interface |
| `public/app/view-stores.js`, `public/app/find-stores.js` | « Mes magasins » ; la recherche des magasins de toutes les enseignes, sans interface |
| `public/app/items.js`, `public/app/items-store.js` | Règles de la liste, sans interface, et son enregistrement sur l'appareil |
| `public/app/view-tune.js`, `public/app/rules.js` | « Personnaliser » un article ; mots bannis, composition et ordre demandés, sans interface |
| `public/app/words-of.js` | Un nom de produit coupé en mots, et la recherche d'un mot banni ; sans interface |
| `public/app/match.js` | Quels produits vont à un article, et ce que le site propose ; sans interface, donc testable seul |
| `public/app/quantity.js` | Contenu d'un paquet et nombre de paquets pour la quantité voulue ; sans interface, donc testable seul |
| `public/app/totals.js` | Prix de la liste dans chaque magasin choisi et articles non comptés ; sans interface, donc testable seul |
| `public/app/split.js` | Liste répartie entre les magasins cochés et économie de chacun ; sans interface, donc testable seul |
| `public/app/list-results.js` | Ce qui reste à chercher par magasin et résultats réunis d'un article ; sans interface, donc testable seul |
| `public/app/list-search.js` | Recherche d'une liste, une file par enseigne ; sans interface, donc testable seul |
| `public/app/kept-results.js`, `public/app/price-cache.js` | Résultats des recherches gardés sur l'appareil (IndexedDB) |
| `public/app/by-product.js` | Résultats réunis produit par produit, tri au kilo, au litre ou à la pièce ; sans interface |
| `public/app/selection.js` | Identité d'un produit et prix vus pour lui, sans interface |
| `public/app/freshness.js`, `public/app/price-age.js` | Âge d'un prix : niveau (couleur) et texte |
| `public/app/words.js` | Ce que plusieurs vues écrivent de la même façon : un prix, un nombre accordé, le nom d'un mode |
| `public/app/stores.js` | Validation des magasins reçus, choix enregistrés et distance ; sans interface, donc testable seul |
| `public/app/retailers.js` | Noms et origines publics des enseignes, capacités de localisation et de recherche |
| `public/app/store-locator.js` | Contrat de recherche de magasins avec l’extension, annulation et attente bornée |
| `public/app/products.js` | Validation de ce que les magasins montrent, et de leur magasin/mode |
| `public/app/off.js`, `public/app/off-format.js` | [Fiches Open Food Facts](docs/open-food-facts.md) des produits, lues sur l'appareil dans un index servi avec le site ; sans interface, donc testable seul |
| `public/app/product-search.js` | Contrat de recherche de produits avec l’extension, messages, annulation et attente bornée |
| `public/app/steps.js` | Étapes annoncées par l'extension : validation, délai suspendu pendant une attente ; sans interface, donc testable seul |
| `public/app/steps-view.js` | Étape en cours, détail de la recherche et choix automatique ou manuel |
| `public/tester-extension.html`, `public/app/extension-test.js` | Page d'installation et de test de l'extension |
| `public/app/extension-probe.js` | Détection de l'extension et de ses capacités |
| `public/app/tester-package.js` | Version, nom et empreinte du ZIP de l'extension, écrits par `scripts/add-extension.mjs` |
| `public/app/text.js` | Comparaison de ce qui est tapé avec les noms : casse, accents, ligatures, apostrophes |
| `public/app/dom.js`, `public/app/undo-line.js` | Création et mise en place d'éléments de page ; la ligne « Rétablir » |
| `public/app/pwa.js` | Enregistre le service worker et propose les mises à jour ; à inclure dans chaque document |
| `public/sw.js` | Service worker : garde une copie du site pour l'usage hors ligne |
| `public/manifest.webmanifest`, `public/icons/` | Ce qui rend le site installable |
| `scripts/sw-manifest.mjs`, `scripts/site-files.mjs` | Génèrent `.site/sw-manifest.js` après insertion du footer |
| `scripts/version.mjs`, `scripts/cleanup-branch.mjs` | Suivi de version et suppression des branches fusionnées, lancés par `.github/workflows/version.yml` |
| `src/index.ts`, `src/shared-list.ts` | API : reçoit toute requête qui ne correspond pas à un fichier du site ; `GET /api/health` et les [listes partagées](docs/shared-list.md) |
| `test/` | Tests du site et de l'API (Vitest), exécutés dans le même moteur que la production |
| `scripts/test-*.mjs` | Tests des scripts (Node) |
| `tsconfig.site.json`, `tsconfig.sw.json` | Vérification des types des scripts du site et du service worker |
| `wrangler.jsonc` | Configuration Cloudflare |

## Développement

Node.js 22.19 ou plus récent.

```sh
npm install
npm run dev        # http://localhost:8787
npm test
npm run typecheck
```

`npm run typecheck` génère d'abord `worker-configuration.d.ts` à partir de `wrangler.jsonc`. Ce fichier n'est pas versionné.

Wrangler lance `scripts/build-site.mjs` avant de servir ou de déployer le site. Pour
utiliser un autre serveur statique, lancer `npm run build:site` puis servir `.site/`,
pas les sources de `public/`. Le footer et les nouveautés sont lisibles même sans
JavaScript. La version affichée est écrite dans les pages à ce moment-là : le navigateur
n'interroge pas GitHub.

## Hors ligne et mises à jour

- **Copie hors ligne.** À la première visite, le service worker (`public/sw.js`) copie tous les fichiers du site sur l'appareil. Le site s'ouvre ensuite depuis cette copie, avec ou sans réseau. Hors ligne, une adresse absente de la copie affiche l'accueil. L'API (`/api/…`) n'est jamais servie depuis la copie.
- **Version du cache.** Avant chaque déploiement, `scripts/build-site.mjs` prépare les pages avec leur footer puis appelle `scripts/sw-manifest.mjs`. Le manifeste `.site/sw-manifest.js` liste les fichiers gardés hors ligne et porte une empreinte de tous les fichiers servis. Cette empreinte technique est distincte du numéro de version affiché. Une modification du footer ou des nouveautés déclenche donc aussi la proposition de mise à jour.
- **Mise à jour.** Quand cette empreinte change, le navigateur prépare la nouvelle copie à côté de l'ancienne et le site affiche « Une nouvelle version est disponible ». Tant que le visiteur n'a pas accepté, les pages ouvertes restent sur l'ancienne version ; quand il accepte, elles se rechargent toutes sur la nouvelle. S'il ferme toutes les pages du site sans répondre, la nouvelle version est utilisée à la prochaine ouverture.
- **Nouvel écran, nouvelle page.** Un écran de l'application est une vue du même document : voir [comment en ajouter un](docs/interface.md#ajouter-un-écran). Une page à lire, comme les nouveautés, est un autre document : elle doit inclure `/app/pwa.js`, les balises du `<head>` de `index.html` (manifeste, icônes), `/style/base.css` et `/style/pages.css`, l'en-tête des autres pages avec sa navigation et, une seule fois, l'emplacement `<!-- site-footer -->`, sans lequel la préparation s'arrête. Elle est ajoutée à la copie hors ligne sans autre réglage.
- **Noms de fichiers.** Dans `public/`, seuls les lettres sans accent, les chiffres, `.`, `_`, `-` et `/` sont acceptés, et un fichier `.assetsignore` est refusé : sinon la liste nommerait une adresse que le serveur ne sert pas, et aucun navigateur ne pourrait plus faire sa copie. Le script arrête alors le déploiement avec un message.
- **Retirer la copie.** Un navigateur garde sa copie tant qu'il ne reçoit pas un nouveau `sw.js`. Revenir à une version du site sans service worker, ou supprimer `sw.js`, laisse donc les visiteurs sur l'ancienne copie. Pour arrêter le hors-ligne, déployer d'abord un `sw.js` qui supprime les copies (`caches.delete`) et se désinscrit (`registration.unregister()`), et le laisser en place.
- **En local.** Le service worker n'est pas enregistré sur `localhost`, `127.0.0.1` ni `[::1]`, pour ne pas masquer les fichiers en cours de modification. Pour l'essayer, ouvrir `http://app.localhost:8787` (vérifié avec Chrome). La liste est écrite au démarrage du serveur local : le relancer pour simuler un déploiement.

## Déploiement

Site : https://price-checker.siniverse.cc

```sh
npm run typecheck && npm test
npx wrangler deploy
```

## Tester l’extension Chrome et Edge

La page `/tester-extension` propose le téléchargement direct du ZIP et explique son
installation ; elle vérifie sa connexion, sa version et sa révision. Ce test ne consulte
aucune enseigne. Voir [la préparation d’une campagne](docs/extension-test.md). Le code des
connecteurs reste privé ; seul le ZIP installable est public, servi par le site depuis
`public/extension/`.

## Versions

Les versions sont suivies par des tags Git après fusion : patch vers `dev`, mineure
vers `main`, majeure sur décision explicite. Documentation et tests seuls conservent
le numéro. `npm run version:show` affiche la version du checkout. Voir les
[règles de version](docs/versioning.md) et les [consignes de contribution des agents](AGENTS.md).

Chaque changement visible est résumé dans la page « Nouveautés » au cours de la
même PR, selon le [guide du changelog](docs/changelog.md). Les travaux internes
restent documentés dans les PR.
