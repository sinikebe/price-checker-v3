# Consignes pour les agents — Price Checker V3

## Cadre du projet

Ce dépôt est public. Son code, son historique, les issues, les PR et les artefacts
de CI doivent pouvoir être consultés sans exposer de secrets ni de données privées.
Le champ npm `private: true` empêche la publication accidentelle sur npm ; il ne
décrit pas la visibilité GitHub et doit être conservé.

La V3 reprend les fonctionnalités utiles de la V2 une par une, après validation de leur intérêt. Lire le [README](README.md) et le code actuel avant de proposer une architecture. Les choix retenus sont un Worker TypeScript et un site en HTML, CSS et modules JavaScript avec types JSDoc, sans framework ni bundler. Une préparation statique insère le footer et sa version, puis génère le manifeste hors ligne dans `.site/` avant déploiement. Il n'y a pas de compte : la liste et les magasins choisis restent sur l'appareil dans `localStorage`, avec une copie des résultats des recherches de la liste dans IndexedDB. Seule une [liste partagée](docs/shared-list.md) par son visiteur est gardée sur le serveur : un objet durable SQLite par liste, avec les produits retenus, leurs prix et les magasins choisis, jamais l'adresse tapée pour les chercher, sous un plafond d'écritures par jour à ne pas contourner, car les limites gratuites valent pour tout le compte Cloudflare.

L'[interface](docs/interface.md) tient dans un seul document et a trois lieux : [« Ma liste »](docs/shopping-list.md), des articles écrits librement dont les prix sont cherchés en une fois dans les magasins choisis, avec pour chacun un produit [proposé par le site](docs/matching.md) ou choisi par le visiteur ; [« Où acheter »](docs/where-to-buy.md), le magasin où la liste coûte le moins, puis les courses par magasin ; « Magasins », où l'on cherche et choisit ses magasins réels via l'extension. La liste est enregistrée sur l'appareil et ne contacte jamais une enseigne : les prix sont lus uniquement pendant une recherche, à la demande, dans les magasins choisis, sans autre stockage que les résultats des recherches de la liste, sur l'appareil ([recherche](docs/product-search.md)). Les capacités annoncées par l'extension ne prouvent pas qu'un essai marchand a réussi ; distinguer tests simulés, affichage mobile et appareil Android réel.

- Garder une solution simple, avec une dépendance ou une couche supplémentaire seulement lorsqu'un besoin actuel la justifie.
- Valider le concept par des preuves de faisabilité (PoC) avant de généraliser. Ne pas importer en bloc le code, le schéma ou les données de la V2, ni ajouter une compatibilité V2 par anticipation.
- Le développement de la V2 est en pause pendant cette évaluation. Ses instances de développement ne doivent pas être relancées sans demande ; sa production reste distincte et en service.
- Le site et l'API doivent fonctionner sur Cloudflare Workers, dans le cadre de son offre gratuite. Ne pas ajouter un serveur à administrer ou une offre payante pour masquer une limite du PoC.
- Les instructions explicites de l'utilisateur priment sur ce document. Respecter les décisions et autorisations déjà données ; ne pas demander de nouveau une confirmation acquise.

## Avant de commencer un sujet

1. Rechercher les issues et PR ouvertes et fermées qui concernent le sujet. Lire les descriptions, commentaires et liens utiles pour retrouver les décisions et les critères de validation.
2. Vérifier la branche, les modifications locales et les consignes applicables aux fichiers concernés. Préserver le travail déjà présent et celui des autres intervenants.
3. Définir le résultat observable et le plus petit changement qui permet de le vérifier. Avancer sur les parties indépendantes lorsqu'une décision reste ouverte.
4. Distinguer une information constatée dans le code, un comportement testé et une hypothèse. Ne pas présenter une configuration de déploiement comme une instance effectivement vérifiée.

## Suivi et décisions

Les issues servent au suivi des bugs, des PoC et des choix de produit ; les fichiers versionnés décrivent le fonctionnement et les consignes durables. Respecter le format explicitement demandé. Une petite modification documentaire demandée avec une PR peut être suivie directement dans cette PR, sans créer un ticket artificiel.

- Avant d'ouvrir une issue, chercher les doublons, y compris parmi les issues fermées. Compléter le suivi existant lorsqu'il décrit le même problème.
- Pour un bug, préciser l'environnement, les étapes de reproduction, le résultat attendu, le résultat observé et l'impact. Indiquer ce qui n'a pas pu être reproduit.
- Utiliser les labels existants pertinents, les responsables, jalons, sous-issues, dépendances et champs de Project lorsqu'ils sont disponibles et utiles. Ne pas inventer une organisation absente du dépôt.
- Pour une décision de produit ou une architecture engageante, présenter les options et leurs conséquences dans l'issue, avec une case par option et une recommandation motivée. Indiquer si les choix sont exclusifs. L'utilisateur peut répondre dans la conversation.
- Une fois le choix validé, consigner la décision et sa date dans le corps de l'issue. Garder les options écartées et leurs raisons dans un commentaire plutôt que perdre la trace.
- Résoudre les détails d'implémentation courants dans le périmètre autorisé. Demander une clarification seulement si une ambiguïté change réellement le résultat, le périmètre ou les conséquences.

## Branches et pull requests

1. Partir de `dev` à jour et travailler sur une branche dédiée. Si une issue existe, la lier dans **Development** et inclure son numéro dans un nom descriptif ; sinon utiliser un nom court comme `docs/consignes-agents` ou `feat/recherche-magasins`.
2. Ne pas pousser directement sur `dev` ou `main`. Un travail demandé « en local » reste local jusqu'à l'autorisation de publier. Une demande de PR autorise la publication de sa branche et de la PR correspondante.
3. Créer la PR en **Draft**, normalement vers `dev`. Décrire le besoin, le comportement obtenu, les validations et leurs limites ; relier les issues concernées. Réécrire le titre et la description si le périmètre change.
4. Réserver `Closes #…` aux issues dont la clôture est réellement souhaitée. Une fusion vers `dev` ne déclenche pas la clôture automatique réservée à la branche par défaut : ne pas annoncer une issue fermée sans le vérifier.
5. Passer la PR en **Ready for review** quand le travail et ses vérifications sont terminés. Signaler un contrôle en attente ou un blocage ; ne pas confondre « PR créée » et « CI réussie ».
6. La fusion reste soumise à une instruction explicite de l'utilisateur, après revue et réussite des contrôles sur la dernière révision. Ne pas fusionner ni activer l'auto-merge de sa propre initiative.
7. `dev` et `main` sont permanentes. Le workflow `Suivi après fusion` supprime les branches de travail du dépôt après la réussite du suivi de version (ou lorsqu'il ne s'applique pas). Il conserve les branches de forks et toute branche ayant avancé depuis la fusion, avec une vérification atomique du commit attendu. Ne pas contourner ces protections ni supprimer une branche non fusionnée.

Une revue préalable à la fusion doit être indépendante et chercher les contre-exemples : un autre agent qui n'a pas implémenté le changement, ou un relecteur humain. Fournir la demande, les références utiles et le commit exact, sans suggérer de conclusion. Vérifier les cas limites même avec une CI verte et faire revérifier les corrections sur la dernière révision. Consigner les constats vérifiés et les limites des essais dans la PR ; une relecture par l'auteur ne remplace pas cette revue indépendante.

## Conduire un PoC

Avant l'implémentation, noter ce que le PoC doit prouver, le scénario représentatif, les critères de réussite et la limite qui le rendrait inutilisable. Adapter l'effort au risque : ne pas transformer chaque petite modification en étude d'architecture.

- Vérifier le parcours complet avec des données représentatives, y compris résultat vide, indisponibilité, erreur et délai dépassé lorsqu'ils concernent le scénario.
- Pour une dépendance externe ou une limite Cloudflare, consulter la documentation officielle actuelle et relever les contraintes pertinentes. Distinguer temps CPU, durée totale, nombre de requêtes et sous-requêtes, stockage et volumes de données.
- Mesurer ce qui compte pour le PoC et préciser le contexte de la mesure. Un test local ou une réponse simulée ne prouve ni le fonctionnement en Preview ni l'accès réel à un site marchand.
- Un contournement qui ajoute du coût, de l'infrastructure ou des données non prévues est un choix de projet, pas une correction silencieuse. En cas de limite bloquante, suspendre la généralisation concernée et présenter le constat, les essais et les alternatives.
- Conserver dans l'issue ou la PR le scénario, la révision testée, les résultats et ce qui reste à confirmer. Actualiser le README lorsque le PoC devient une fonctionnalité retenue.

## Développer sur Cloudflare

Les points d'entrée actuels sont `src/index.ts`, `public/` avec son document `public/index.html`, ses modules `public/app/` (`public/app/app.js` pour les vues, `public/app/session.js` pour ce qu'elles partagent), ses feuilles `public/style/` et son service worker `public/sw.js`, `scripts/`, `test/`, `tsconfig.site.json`, `tsconfig.sw.json`, `wrangler.jsonc` et `package.json`. Garder la configuration et les commandes documentées cohérentes avec ces fichiers.

- Utiliser les versions du verrou npm et la date de compatibilité du projet. Vérifier les API et options Workers dans leur documentation actuelle avant de s'appuyer sur un comportement supposé.
- Générer les types des bindings avec `npm run types` ; ne pas maintenir une seconde définition manuelle d'`Env`. Le fichier généré `worker-configuration.d.ts` reste hors Git.
- N'introduire une base, un cache, une file ou un framework que pour la fonctionnalité en cours. Définir les données conservées et leur utilité avant de choisir le stockage.
- Garder les ressources, secrets et données de production séparés de ceux de dev et des Previews. Vérifier les règles d'héritage des bindings dans `previews` avant un changement de configuration.
- Un push peut déclencher une Preview Cloudflare. Vérifier la branche et la cible ; ne pas lancer `npm run deploy` ou un déploiement de production sans autorisation correspondante.
- Une Preview publique, même avec `noindex`, n'est pas un espace privé. N'y exposer aucune donnée personnelle ou de production pour faciliter un test.
- Lorsqu'une fonctionnalité nécessite un diagnostic, utiliser des logs structurés sans secrets ni données personnelles. Vérifier la disponibilité des traces séparément des logs et leur coût avant de les activer.

## Fiabilité des produits et des prix

Appliquer ces règles aux fonctionnalités qui manipulent ces données, sans construire leur modèle complet à l'avance.

- Distinguer l'identité d'une référence (EAN ou identifiant de l'enseigne), son conditionnement et une similarité choisie par l'utilisateur. Un nom proche ou un prix identique ne suffit pas à fusionner deux références.
- Associer un relevé à sa source, sa date, son magasin ou sa destination de livraison et son mode de récupération. Ne pas supposer les assortiments ou prix identiques entre drive, livraison et magasin physique.
- Séparer le prix du produit des frais de livraison et des remises conditionnelles. Un prix absent ou un produit indisponible ne vaut jamais zéro.
- Comparer des unités compatibles : kg avec kg, litre avec litre, pièce avec pièce. Conserver le contenu réel du conditionnement et expliciter toute conversion ; ne pas additionner des prix unitaires d'unités différentes comme un total de panier.
- Quand l'utilisateur demande le moins cher à l'unité, choisir d'abord la référence sur ce critère, puis calculer le nombre de contenants nécessaire. Distinguer coût réellement payé et coût au prorata.
- Ne pas recopier par défaut un catalogue externe ou celui de la V2. Décider, pour la fonctionnalité retenue, quelles informations propres au projet doivent être conservées et lesquelles peuvent être obtenues à la source.
- Pour les sites marchands, limiter et espacer les essais, réutiliser les données de test adaptées et signaler les blocages. Ne pas contourner les contrôles d'accès ou les challenges ; solliciter l'utilisateur quand une action manuelle est nécessaire.

## Vérifications

Utiliser Node.js dans la version requise par `package.json`. Les commandes actuelles à la racine du dépôt sont :

```sh
npm ci
npm run typecheck
npm test
```

`typecheck` régénère les types Workers, vérifie les tests et les types JSDoc des scripts du site et du service worker. `npm test` vérifie le suivi de version et le nettoyage des branches dans des dépôts Git jetables puis exécute Vitest dans le moteur Workers. Ces contrôles sont ceux de la CI ; ne pas les affaiblir pour obtenir un résultat vert.

- Pour un changement de comportement, ajouter ou adapter les tests qui vérifient le contrat et les régressions plausibles. Préférer des fixtures minimales, anonymisées et reproductibles aux appels systématiques aux enseignes en CI.
- Pour une modification documentaire seule, vérifier les liens, les commandes, la cohérence avec le code et `git diff --check`. Ne pas ajouter des tests qui recopient le texte ou l'implémentation ; laisser les contrôles existants de la PR s'exécuter.
- Pour un changement d'interface, jouer le parcours concerné dans le navigateur : affichage étroit, clavier, sélection, chargement, erreur et reprise selon le changement. Garder les libellés compréhensibles pour l'utilisateur, sans détails internes inutiles.
- Après une correction, relancer les contrôles concernés. Une fois les contrôles requis réussis, ne pas multiplier les exécutions sans nouvelle modification ni doute concret.
- Dans le compte rendu, distinguer tests locaux, CI et essais réels. Donner les résultats et les limites constatées, sans annoncer un essai non effectué.

## Confidentialité et périmètre

Les contributions de ce dépôt sont publiques dès leur publication, même sur une
branche de travail ou une PR en brouillon. Relire le diff et les fichiers ajoutés
avant de pousser. Utiliser des exemples fictifs dans les fixtures et la documentation ;
ne pas publier des captures ou dumps bruts issus d'une session authentifiée.

Le dépôt des connecteurs est distinct et reste privé. Ne pas recopier son code,
ses captures internes ou ses configurations dans la V3. Les contrats d'échange et
exemples nécessaires peuvent être documentés ici après retrait des données privées.
Exception de distribution demandée pour les testeurs : le ZIP installable de
l’extension, tel que les tests des connecteurs l’ont construit, est versionné dans
`public/extension/` et servi par le site : voir [la procédure](docs/extension-test.md).
Ne jamais remplacer un ZIP publié, ni inclure de backend, secrets ou données
de session. Cette distribution ne rend pas le dépôt des connecteurs public.

Les workflows de PR doivent fonctionner sans secret ni accès à la production,
notamment pour les contributions de forks. Ne pas exécuter le code d'une PR non
fusionnée avec les droits d'écriture ou les secrets d'un workflow privilégié.

Ne jamais versionner ni inclure dans les logs, captures, issues ou PR des identifiants de connexion, cookies, jetons, secrets, adresses personnelles, paniers privés ou exports de production. Utiliser des exemples fictifs et des fixtures nettoyées. Les secrets Workers se configurent par les mécanismes prévus par Cloudflare, hors du code versionné.

Une demande sur la V3 n'autorise pas une modification de la V2, de la production ou du dépôt des connecteurs. Signaler les besoins transversaux et conserver le périmètre explicitement convenu.

## Nouveautés visibles par l’utilisateur

Mettre à jour `public/nouveautes.html` dans la même PR que chaque ajout, modification
ou correction visible. Suivre [le guide du changelog](docs/changelog.md) : français,
une phrase par changement, quelques puces, dernières nouveautés en premier.
Regrouper les détails d’une même évolution. Ne pas y mettre les refactorings, tests,
CI ou autres travaux internes : les PR les documentent déjà. Vérifier le texte lors
de la revue ; ne pas inventer une nouveauté pour remplir une case.

Chaque page HTML possède un emplacement `<!-- site-footer -->`. Le script de
préparation y insère le footer partagé et la version de son checkout. Ne pas saisir
un numéro à la main ni consulter GitHub depuis le navigateur des utilisateurs.

## Suivi des versions

Suivre [les règles de version](docs/versioning.md) : patch après une fusion
fonctionnelle vers `dev`, mineure après une fusion fonctionnelle vers `main`, majeure
sur décision explicite avec `version:major` sur une PR vers `main`. Les changements
de documentation et de tests seuls ne changent pas la version.

Les tags `suivi-version/X.Y.Z` sont la source de vérité. Ne pas ajouter un numéro
concurrent dans `package.json`, ne pas créer un commit automatique de version et ne
pas déplacer un tag publié. `version:skip` et `version:force` sont des exceptions
intentionnelles à expliquer dans la PR. Vérifier le résultat du workflow après fusion ;
un suivi de version réussi ne prouve pas qu'un déploiement a réussi.
