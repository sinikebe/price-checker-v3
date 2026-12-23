# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers, dans les limites de l'offre gratuite.

## État actuel

Première ébauche :

- une page d'accueil qui présente le principe, avec un chariot en bas de la fenêtre, vu comme quand on le pousse ; sa poignée fait baisser le regard sur le panier du visiteur, enregistré sur son appareil ;
- une page de recherche de produits (`/produits`) sur les sites des magasins choisis, par l’extension : un bloc par magasin et mode, prix du contenant, prix unitaire affiché par le site et disponibilité ;
- un volet de réglages, accessible depuis toutes les pages, où l'on cherche et choisit ses magasins, enseigne par enseigne ;
- un site consultable hors ligne et installable comme application, qui propose la mise à jour quand une nouvelle version est disponible.

Les magasins sont recherchés sur les sites des enseignes par l’extension : Carrefour en drive, Auchan, Intermarché et U en drive et livraison, selon les capacités de l’extension installée. Une recherche part toujours d’une action explicite dans les réglages. Adresse, rayon et choix restent sur l’appareil. Voir le [contrat et les limites](docs/store-selection.md).

La recherche ne démarre qu’après validation. Les références cochées sont gardées d'une recherche à l'autre, avec les prix déjà lus, puis deviennent des articles du [panier](docs/basket.md) ; aucun prix n'est demandé en dehors d'une recherche. Voir [le contrat et les limites](docs/product-search.md).

Choix faits jusqu'ici :

- **Pas de compte.** Les réglages restent sur l'appareil (`localStorage`).
- **Pas de framework ni de bundler pour le site.** Les pages sont du HTML, du CSS et des modules JavaScript ; un script insère le footer et sa version, puis génère le manifeste hors ligne avant de servir les fichiers. Les types JSDoc sont vérifiés par `npm run typecheck`.
- **Base de données :** à choisir avec la première fonctionnalité qui en a besoin.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Sources du site statique |
| `templates/footer.html` | Footer partagé : version et lien vers les nouveautés |
| `scripts/build-site.mjs` | Prépare les fichiers servis dans `.site/` (hors Git) |
| `public/nouveautes.html` | Changelog succinct, limité aux changements visibles |
| `public/app/stores.js` | Recherche de magasins et sélection, sans interface, donc testable seul |
| `public/app/settings.js` | Volet de réglages (`<pc-settings>`), à inclure dans chaque page |
| `public/app/retailers.js` | Noms et origines publics des enseignes, capacités de localisation |
| `public/app/store-locator.js` | Contrat de recherche avec l’extension, annulation et attente bornée |
| `public/app/cart.js` | Chariot de la page d'accueil (`<pc-cart>`) : fermé, il montre ses produits ; ouvert, il affiche le panier |
| `public/app/basket.js` | Règles du panier : articles, références équivalentes, prix, relecture ; sans interface, donc testable seul |
| `public/app/basket-store.js` | Lecture et écriture du panier sur l'appareil |
| `public/app/basket-add.js` | Fenêtre « Ajouter au panier » de la page Produits |
| `public/app/basket-article.js` | Fenêtre d'un article du panier |
| `public/app/reference-item.js` | Une référence et ses prix, commune à la sélection et au panier |
| `public/produits.html`, `public/app/shelves.js` | Recherche explicite dans les magasins choisis ; la requête est dans l'adresse (`?q=`) |
| `public/app/products.js` | Validation des offres et de leur magasin/mode |
| `public/app/product-search.js` | Messages de recherche, annulation et attente bornée |
| `public/app/selection.js` | Références cochées et prix lus pendant les recherches, sans interface |
| `public/app/selection-panel.js` | Barre de sélection de la page Produits |
| `public/app/freshness.js` | Ancienneté d'un prix : niveau (couleur) et texte, sans interface |
| `public/app/text.js` | Comparaison de ce qui est tapé avec les noms : casse, accents, ligatures, apostrophes |
| `public/app/dom.js` | Création d'éléments de page, partagée par les modules d'interface |
| `public/app/header.js` | Mesure la hauteur réelle de l'en-tête, pour ce qui se place juste dessous |
| `public/app/pwa.js` | Enregistre le service worker et propose les mises à jour ; à inclure dans chaque page |
| `public/sw.js` | Service worker : garde une copie du site pour l'usage hors ligne |
| `public/manifest.webmanifest`, `public/icons/` | Ce qui rend le site installable |
| `scripts/sw-manifest.mjs`, `scripts/site-files.mjs` | Génèrent `.site/sw-manifest.js` après insertion du footer |
| `src/index.ts` | API : reçoit toute requête qui ne correspond pas à un fichier du site |
| `test/` | Tests, exécutés dans le même moteur que la production |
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

Wrangler lance `npm run build:site` (via sa commande équivalente Node) avant de
servir ou déployer le site. Pour un serveur statique, lancer cette commande puis
servir `.site/`, pas les sources de `public/`. Le footer et les nouveautés sont
lisibles même sans JavaScript. Le navigateur ne consulte jamais GitHub.

## Hors ligne et mises à jour

- **Copie hors ligne.** À la première visite, le service worker (`public/sw.js`) copie tous les fichiers du site sur l'appareil. Le site s'ouvre ensuite depuis cette copie, avec ou sans réseau. L'API (`/api/…`) n'est jamais servie depuis la copie.
- **Version du cache.** Avant chaque déploiement, `scripts/build-site.mjs` prépare les pages avec leur footer puis appelle `scripts/sw-manifest.mjs`. Le manifeste `.site/sw-manifest.js` liste les fichiers gardés hors ligne et porte une empreinte de tous les fichiers servis. Cette empreinte technique est distincte du numéro de version affiché. Une modification du footer ou des nouveautés déclenche donc aussi la proposition de mise à jour.
- **Mise à jour.** Quand la version change, le navigateur prépare la nouvelle copie à côté de l'ancienne et le site affiche « Une nouvelle version est disponible ». Tant que le visiteur n'a pas accepté, les pages ouvertes restent sur l'ancienne version ; quand il accepte, elles se rechargent toutes sur la nouvelle. S'il ferme toutes les pages du site sans répondre, la nouvelle version est utilisée à la prochaine ouverture.
- **Nouvelle page.** Elle doit inclure `/app/pwa.js`, les balises du `<head>` de `index.html` (manifeste, icônes) et l'en-tête des autres pages avec sa navigation. Elle est ajoutée à la copie hors ligne sans autre réglage.
- **Noms de fichiers.** Dans `public/`, seuls les lettres sans accent, les chiffres, `.`, `_`, `-` et `/` sont acceptés, et un fichier `.assetsignore` est refusé : sinon la liste nommerait une adresse que le serveur ne sert pas, et aucun navigateur ne pourrait plus faire sa copie. Le script arrête alors le déploiement avec un message.
- **Retirer la copie.** Un navigateur garde sa copie tant qu'il ne reçoit pas un nouveau `sw.js`. Revenir à une version du site sans service worker, ou supprimer `sw.js`, laisse donc les visiteurs sur l'ancienne copie. Pour arrêter le hors-ligne, déployer d'abord un `sw.js` qui supprime les copies (`caches.delete`) et se désinscrit (`registration.unregister()`), et le laisser en place.
- **En local.** Le service worker n'est pas enregistré sur `localhost`, `127.0.0.1` ni `[::1]`, pour ne pas masquer les fichiers en cours de modification. Pour l'essayer, ouvrir `http://app.localhost:8787` (vérifié avec Chrome). La liste est écrite au démarrage du serveur local : le relancer pour simuler un déploiement.

## Déploiement

Cloudflare construit et déploie à chaque push, une fois le dépôt relié au Worker `price-checker`.

| Branche | Adresse |
|---|---|
| `main` | https://price-checker.siniverse.cc |
| `dev` | https://dev.price-checker.siniverse.cc |
| toute autre branche | `https://<branche>.price-checker.siniverse.cc` |

Les adresses autres que la production sont des « Previews » Cloudflare. Elles sont publiques, mais marquées `noindex` pour les moteurs de recherche (`public/_headers`). Leurs réglages viennent du bloc `previews` de `wrangler.jsonc`, pas de ceux de la production.

Réglages du build dans Cloudflare (Workers & Pages → `price-checker` → Settings → Builds) :

| Réglage | Valeur |
|---|---|
| Branche de production | `main` |
| Commande de build | `npm run typecheck && npm test` |
| Commande de déploiement | `npx wrangler deploy` |
| Commande de Preview | `npx wrangler preview` |
| Builds de Preview | activés |

## Limites à garder en tête

L'offre gratuite accorde 10 ms de processeur par requête et 100 000 requêtes par jour ([limites Cloudflare](https://developers.cloudflare.com/workers/platform/limits/)). Les fichiers de `public/` ne comptent pas. Chaque fonctionnalité doit tenir dans ce cadre.

## Tester l’extension Chrome et Edge

La page `/tester-extension` propose le téléchargement direct du ZIP et explique son installation ; elle
vérifie sa connexion, sa version et sa révision. Le même paquet inclut dev et prod ;
les prévisualisations s’autorisent une à une depuis son menu. Aucun accès marchand n’est déclenché.
Voir [la préparation d’une campagne](docs/extension-test.md). Le paquet et le code des
connecteurs restent hors de l’historique Git public ; seul le ZIP installable est
distribué comme fichier de Release.

## Versions

Les versions sont suivies par des tags Git après fusion : patch vers `dev`, mineure
vers `main`, majeure sur décision explicite. Documentation et tests seuls conservent
le numéro. `npm run version:show` affiche la version du checkout. Voir les
[règles de version](docs/versioning.md) et les [consignes de contribution des agents](AGENTS.md).

Chaque changement visible est résumé dans la page « Nouveautés » au cours de la
même PR, selon le [guide du changelog](docs/changelog.md). Les travaux internes
restent documentés dans les PR.
