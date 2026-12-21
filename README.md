# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers, dans les limites de l'offre gratuite.

## État actuel

Squelette seulement : une page d'accueil statique et `GET /api/health`. Aucune fonctionnalité de la V2 n'est encore reprise. La base de données, les comptes et l'interface seront choisis avec la première fonctionnalité qui en a besoin.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Site statique, servi tel quel |
| `src/index.ts` | API : reçoit toute requête qui ne correspond pas à un fichier de `public/` |
| `test/` | Tests, exécutés dans le même moteur que la production |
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
