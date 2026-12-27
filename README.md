# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers.

## État actuel

Première ébauche :

- une page d'accueil qui présente le principe, avec un chariot en bas de la fenêtre, vu comme quand on le pousse ; sa poignée fait baisser le regard sur le panier du visiteur, enregistré sur son appareil, sur ce qu'il coûte dans chaque magasin choisi et sur ce qu'il coûte réparti entre eux ;
- une page de recherche de produits (`/produits`) sur les sites des magasins choisis, par l’extension : un produit que plusieurs magasins identifient de la même façon n’apparaît qu’une fois, avec son prix dans chaque magasin et mode, sur des rayons ou dans un tableau, prix du contenant, prix unitaire affiché par le site et disponibilité ;
- une [liste de courses](docs/shopping-list.md) (`/liste`) : des articles écrits librement, avec des mots-clés, recherchés en une fois dans les magasins choisis, un magasin après l’autre ; une case par article montre ce qui a été lu et ouvre ses produits à cocher sur la page Produits ;
- un volet de réglages, accessible depuis toutes les pages, où l'on cherche et choisit ses magasins, enseigne par enseigne ;
- pendant une recherche, l'étape où en est l'extension et ce que le visiteur doit faire dans l'onglet du magasin ; un [mode manuel](docs/product-search.md#étapes-et-mode-manuel) lui laisse toutes les actions ;
- une page pour installer l'extension et vérifier sa connexion (`/tester-extension`) ;
- un site consultable hors ligne et installable comme application, qui propose la mise à jour quand une nouvelle version est disponible.

Les magasins sont recherchés sur les sites des enseignes par l’extension : Carrefour en drive, Auchan, Intermarché et U en drive et livraison, selon les capacités de l’extension installée. Une recherche de magasins part toujours d’une action explicite dans les réglages. Adresse, rayon et choix restent sur l’appareil. Voir le [contrat et les limites](docs/store-selection.md).

La recherche de produits ne démarre qu’après validation. Les références cochées sont gardées d'une recherche à l'autre, avec les prix déjà lus, puis deviennent des articles du [panier](docs/basket.md) ; aucun prix n'est demandé en dehors d'une recherche. Voir [le contrat et les limites](docs/product-search.md).

Choix faits jusqu'ici :

- **Pas de compte.** Les réglages restent sur l'appareil (`localStorage`).
- **Pas de framework ni de bundler pour le site.** Les pages sont du HTML, du CSS et des modules JavaScript ; un script insère le footer et sa version, puis génère le manifeste hors ligne avant de servir les fichiers. Les types JSDoc sont vérifiés par `npm run typecheck`.
- **Base de données :** à choisir avec la première fonctionnalité qui en a besoin.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Sources du site statique : pages, `style.css`, modules de `app/` |
| `templates/footer.html` | Footer partagé : version et lien vers les nouveautés |
| `scripts/build-site.mjs` | Prépare les fichiers servis dans `.site/` (hors Git) |
| `public/nouveautes.html` | Changelog succinct, limité aux changements visibles |
| `public/app/stores.js` | Validation des magasins reçus, choix enregistrés et rayon ; sans interface, donc testable seul |
| `public/app/settings.js` | Volet de réglages (`<pc-settings>`), à inclure dans chaque page |
| `public/app/retailers.js` | Noms et origines publics des enseignes, capacités de localisation et de recherche |
| `public/app/store-locator.js` | Contrat de recherche de magasins avec l’extension, annulation et attente bornée |
| `public/app/cart.js` | Chariot de la page d'accueil (`<pc-cart>`) : fermé, il montre ses produits ; ouvert, il affiche le panier |
| `public/app/basket.js` | Règles du panier : articles, références équivalentes, prix, relecture ; sans interface, donc testable seul |
| `public/app/quantity.js` | Contenu d'un emballage et nombre de contenants pour la quantité voulue ; sans interface, donc testable seul |
| `public/app/basket-store.js` | Lecture et écriture du panier sur l'appareil |
| `public/app/basket-add.js` | Fenêtre « Ajouter au panier » de la page Produits |
| `public/app/basket-article.js` | Fenêtre d'un article du panier |
| `public/app/totals.js` | Prix du panier dans chaque magasin choisi et articles non comptés ; sans interface, donc testable seul |
| `public/app/basket-totals.js` | Affichage de ces prix, à côté du chariot ou au-dessus de ses articles |
| `public/app/split.js` | Panier réparti entre les magasins cochés et économie de chacun ; sans interface, donc testable seul |
| `public/app/basket-split.js` | Affichage du panier réparti et des cases des magasins |
| `public/app/basket-lines.js` | Articles comptés et non comptés, écrits de la même façon des deux côtés |
| `public/app/basket-quantity.js` | Quantité voulue et contenu des emballages, dans la fenêtre d'un article |
| `public/app/reference-item.js` | Une référence et ses prix, commune à la sélection et au panier |
| `public/produits.html`, `public/app/shelves.js` | Recherche explicite dans les magasins choisis ; la requête est dans l'adresse (`?q=`). Ouverte sur un article du panier ou de la liste (`&article=`), elle montre ses résultats gardés |
| `public/liste.html`, `public/app/shopping-list.js` | Liste de courses (`<pc-list>`) : écriture, lancement de sa recherche et résultats par article |
| `public/app/list.js`, `public/app/list-store.js` | Règles de la liste, sans interface, et son enregistrement sur l'appareil |
| `public/app/list-results.js` | Ce qui reste à rechercher par magasin et résultats réunis d'un article ; sans interface, donc testable seul |
| `public/app/list-search.js` | Recherche d'une liste, magasin après magasin ; sans interface, donc testable seul |
| `public/app/list-case.js` | Article du panier d'un article de la liste, produit le moins cher et ce que dit sa case ; sans interface, donc testable seul |
| `public/app/list-cases.js` | Les cases de la liste, une par article |
| `public/app/products.js` | Validation des offres et de leur magasin/mode |
| `public/app/off.js`, `public/app/off-format.js` | [Fiches Open Food Facts](docs/open-food-facts.md) des produits, lues sur l'appareil dans un index servi avec le site ; sans interface, donc testable seul |
| `public/app/product-search.js` | Messages de recherche, annulation et attente bornée |
| `public/app/steps.js` | Étapes annoncées par l'extension : validation, délai suspendu pendant une attente ; sans interface, donc testable seul |
| `public/app/steps-view.js` | Étape en cours, détail de la recherche et choix automatique ou manuel, communs à la page Produits et aux réglages |
| `public/app/selection.js` | Références cochées et prix lus pendant les recherches, sans interface |
| `public/app/selection-panel.js` | Barre de sélection de la page Produits |
| `public/app/freshness.js` | Ancienneté d'un prix : niveau (couleur) et texte, sans interface |
| `public/tester-extension.html`, `public/app/extension-test.js` | Page d'installation et de test de l'extension |
| `public/app/extension-probe.js` | Détection de l'extension et de ses capacités |
| `public/app/tester-package.js` | Version, nom et empreinte du ZIP de l'extension, écrits par `scripts/add-extension.mjs` |
| `public/app/text.js` | Comparaison de ce qui est tapé avec les noms : casse, accents, ligatures, apostrophes |
| `public/app/dom.js` | Création d'éléments de page, partagée par les modules d'interface |
| `public/app/header.js` | Mesure la hauteur réelle de l'en-tête, pour ce qui se place juste dessous |
| `public/app/pwa.js` | Enregistre le service worker et propose les mises à jour ; à inclure dans chaque page |
| `public/sw.js` | Service worker : garde une copie du site pour l'usage hors ligne |
| `public/manifest.webmanifest`, `public/icons/` | Ce qui rend le site installable |
| `scripts/sw-manifest.mjs`, `scripts/site-files.mjs` | Génèrent `.site/sw-manifest.js` après insertion du footer |
| `scripts/version.mjs`, `scripts/cleanup-branch.mjs` | Suivi de version et suppression des branches fusionnées, lancés par `.github/workflows/version.yml` |
| `src/index.ts` | API : reçoit toute requête qui ne correspond pas à un fichier du site ; `GET /api/health` seulement pour l'instant |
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
- **Nouvelle page.** Elle doit inclure `/app/pwa.js`, les balises du `<head>` de `index.html` (manifeste, icônes), l'en-tête des autres pages avec sa navigation et, une seule fois, l'emplacement `<!-- site-footer -->`, sans lequel la préparation s'arrête. Elle est ajoutée à la copie hors ligne sans autre réglage.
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
