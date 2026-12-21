# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers, dans les limites de l'offre gratuite.

## État actuel

Première ébauche :

- une page d'accueil qui présente le principe ;
- un volet de réglages, accessible depuis toutes les pages, où l'on cherche et choisit ses magasins, enseigne par enseigne.

Les enseignes et les magasins sont **fictifs** pour l'instant (`public/app/retailers.js`).

Choix faits jusqu'ici :

- **Pas de compte.** Les réglages restent sur l'appareil (`localStorage`).
- **Pas de framework ni d'étape de build pour le site.** Les pages sont du HTML, du CSS et des modules JavaScript servis tels quels ; les types sont écrits en commentaires JSDoc et vérifiés par `npm run typecheck`.
- **Base de données :** à choisir avec la première fonctionnalité qui en a besoin.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Site statique, servi tel quel |
| `public/app/stores.js` | Recherche de magasins et sélection, sans interface, donc testable seul |
| `public/app/settings.js` | Volet de réglages (`<pc-settings>`), à inclure dans chaque page |
| `public/app/retailers.js` | Enseignes et magasins fictifs |
| `src/index.ts` | API : reçoit toute requête qui ne correspond pas à un fichier de `public/` |
| `test/` | Tests, exécutés dans le même moteur que la production |
| `tsconfig.site.json` | Vérification des types des scripts du site |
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

## Versions

Les versions sont suivies par des tags Git après fusion : patch vers `dev`, mineure
vers `main`, majeure sur décision explicite. Documentation et tests seuls conservent
le numéro. `npm run version:show` affiche la version du checkout. Voir les
[règles de version](docs/versioning.md) et les [consignes de contribution des agents](AGENTS.md).
