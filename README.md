# Price Checker V3

Réécriture complète de [Price Checker V2](https://github.com/sinikebe/price-checker-v2).

## Objectif

- **Une fonctionnalité à la fois.** Chaque fonctionnalité de la V2 est réimplémentée ici séparément, après avoir décidé ce qu'on en garde.
- **Rester simple.** Pas de dépendance, de réglage ni de couche ajoutés sans besoin immédiat.
- **Aucun serveur à administrer.** Le site et l'API tournent sur Cloudflare Workers, dans les limites de l'offre gratuite.

## État actuel

Première ébauche :

- une page d'accueil qui présente le principe ;
- un volet de réglages, accessible depuis toutes les pages, où l'on cherche et choisit ses magasins, enseigne par enseigne ;
- un site consultable hors ligne et installable comme application, qui propose la mise à jour quand une nouvelle version est disponible.

Les enseignes et les magasins sont **fictifs** pour l'instant (`public/app/retailers.js`).

Choix faits jusqu'ici :

- **Pas de compte.** Les réglages restent sur l'appareil (`localStorage`).
- **Pas de framework ni de compilation pour le site.** Les pages sont du HTML, du CSS et des modules JavaScript servis tels quels ; les types sont écrits en commentaires JSDoc et vérifiés par `npm run typecheck`. Un seul fichier est généré, au moment du déploiement : la liste des fichiers gardés hors ligne (voir [Hors ligne et mises à jour](#hors-ligne-et-mises-à-jour)).
- **Base de données :** à choisir avec la première fonctionnalité qui en a besoin.

## Organisation

| Chemin | Rôle |
|---|---|
| `public/` | Site statique, servi tel quel |
| `public/app/stores.js` | Recherche de magasins et sélection, sans interface, donc testable seul |
| `public/app/settings.js` | Volet de réglages (`<pc-settings>`), à inclure dans chaque page |
| `public/app/retailers.js` | Enseignes et magasins fictifs |
| `public/app/pwa.js` | Enregistre le service worker et propose les mises à jour ; à inclure dans chaque page |
| `public/sw.js` | Service worker : garde une copie du site pour l'usage hors ligne |
| `public/manifest.webmanifest`, `public/icons/` | Ce qui rend le site installable |
| `scripts/` | Génère `public/sw-manifest.js` avant chaque déploiement |
| `src/index.ts` | API : reçoit toute requête qui ne correspond pas à un fichier de `public/` |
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

## Hors ligne et mises à jour

- **Copie hors ligne.** À la première visite, le service worker (`public/sw.js`) copie tous les fichiers du site sur l'appareil. Le site s'ouvre ensuite depuis cette copie, avec ou sans réseau. L'API (`/api/…`) n'est jamais servie depuis la copie.
- **Version.** Avant chaque déploiement, Wrangler lance `scripts/sw-manifest.mjs` (réglage `build` de `wrangler.jsonc`). Le script écrit `public/sw-manifest.js` : la liste des fichiers et une version calculée à partir de leur contenu. Ce fichier n'est pas versionné. La version ne change que si un fichier du site change.
- **Mise à jour.** Quand la version change, le navigateur prépare la nouvelle copie à côté de l'ancienne et le site affiche « Une nouvelle version est disponible ». Rien n'est remplacé tant que le visiteur n'a pas accepté ; toutes les pages ouvertes se rechargent alors sur la nouvelle version.
- **Nouvelle page.** Elle doit inclure `/app/pwa.js` et les balises du `<head>` de `index.html` (manifeste, icônes). Elle est ajoutée à la copie hors ligne sans autre réglage.
- **En local.** Le service worker n'est pas enregistré sur `localhost` ni `127.0.0.1`, pour ne pas masquer les fichiers en cours de modification. Pour l'essayer, ouvrir `http://app.localhost:8787` (vérifié avec Chrome) ; le serveur local sert les fichiers tels qu'ils étaient à son démarrage, il faut donc le relancer pour simuler un déploiement.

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
