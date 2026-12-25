# Suivi de version

Les versions suivent les fusions, avec les mêmes règles que le workflow de référence :

| Événement | Exemple |
| --- | --- |
| Fusion fonctionnelle vers `dev` | `0.2.3` → `0.2.4` |
| Fusion fonctionnelle vers `main` | `0.2.4` → `0.3.0` |
| PR vers `main` avec `version:major`, après décision explicite | `0.3.4` → `1.0.0` |
| Documentation, tests et CI seuls | Version conservée |
| Branche de travail | `0.2.4-b2` pour deux commits propres à la branche |

Ce sont des numéros de suivi du projet, pas une promesse de compatibilité SemVer.
Les tags Git `suivi-version/X.Y.Z` sont la source de vérité ; `package.json` ne
duplique pas cette version. `private: true` reste présent pour éviter une publication
npm accidentelle, bien que le dépôt GitHub soit public.

Avant le premier tag, la version est `0.0.0`. Aucun tag de référence n'est à créer
manuellement. Le compteur est partagé par `dev` et `main` ; l’affichage ne considère
que les tags accessibles depuis le commit affiché. `main` retient le dernier palier
mineur de son historique, `dev` le dernier numéro de son historique. Un tag créé sur
une autre branche ou sur un descendant ne change pas la version d’un ancien checkout.
Les branches de travail ajoutent `-bN`, calculé
par rapport aux branches permanentes présentes dans le checkout. Ces suffixes ne
sont pas des tags publiés.

```sh
git fetch --tags origin
npm run version:show
npm run version:show -- --branch dev
```

Un clone superficiel doit d'abord récupérer l'historique complet. La CI le fait et
affiche la version de la révision testée. Elle exécute aussi les tests du suivi.

## Décision de version après fusion

Le job de version du workflow `Suivi après fusion` lit la liste complète des fichiers de la PR,
y compris l'ancien nom d'un fichier renommé. `src/` et `public/` comptent toujours :
même un Markdown sous `public/` est livré. Les dépendances, la configuration Wrangler
et les scripts qui influencent le projet comptent aussi. Les fichiers inconnus
comptent par défaut, afin de ne pas perdre silencieusement une évolution.

Trois labels permettent une décision explicite :

- `version:skip` conserve le numéro et l'emporte sur les autres labels.
- `version:force` incrémente même si les fichiers seraient normalement exclus.
- `version:major` demande le prochain palier majeur, uniquement vers `main`.

Expliquer l'exception dans la PR. Les noms de labels sont lus tels quels ; les créer
dans GitHub avant de les utiliser si le dépôt ne les possède pas encore.

Le workflow utilise un runner GitHub, sans serveur privé. Il récupère l'historique
et les tags, teste les transitions, puis crée un tag sur **le commit fusionné**.
Il n'effectue ni commit, ni push de branche, ni publication de release GitHub, ni
déploiement. Seuls les jobs après fusion disposent de `contents: write` ; les tests
des PR, y compris celles provenant de forks, restent en lecture seule.

Les exécutions sont mises en file pour éviter les conflits de compteur. Une relance
d'une fusion déjà taguée ne crée pas une nouvelle version. Un événement retardé,
dont un descendant a déjà été versionné sur le même canal, est refusé pour éviter
de numéroter un ancien état comme s'il était nouveau : examiner le journal et
réconcilier le suivi explicitement. Les files GitHub étant limitées, contrôler les
échecs du workflow ; voir [la documentation de concurrence](https://docs.github.com/en/actions/how-tos/write-workflows/choose-when-workflows-run/control-workflow-concurrency).

Un push direct ne crée pas de version : les contributions passent par une PR.
L'ajout de ce mécanisme ne reconstruit pas rétroactivement les versions de l'historique.

## Version dans le footer

`scripts/build-site.mjs` copie les sources de `public/` dans `.site/` et insère
`templates/footer.html` dans chaque emplacement `<!-- site-footer -->`. Wrangler
lance cette préparation avant de servir ou déployer le site. Les fichiers générés
ne sont pas versionnés ; aucun numéro n’est maintenu manuellement.

Workers Builds peut commencer avant que le workflow après fusion ait créé le tag.
Pour `main` et `dev`, si le **commit exact** porte déjà son tag, le build l’utilise sans
attendre le statut. Sinon il attend le statut GitHub `price-checker/version` de ce commit,
publié après le tag (également pour une fusion sans incrément), puis récupère les tags.
Dans les deux cas, il vérifie que le numéro appartient à l’historique de ce commit. Les
Previews de branches de travail et les builds locaux lisent les tags directement et
conservent le suffixe `-bN` des branches de travail.

L’attente effectue au plus 18 lectures, espacées de dix secondes. Une lecture refusée ou
perdue est refaite à la suivante ; la récupération des tags est retentée deux fois. Si le
suivi échoue, ou si aucune lecture n’a donné le numéro, le build échoue plutôt que de
publier un numéro supposé. Relancer le build après résolution du suivi. Le premier
déploiement de ce mécanisme nécessite sa fusion via PR ; ne pas le déployer sur une
branche permanente par push direct. Les requêtes GitHub publiques n’ont lieu qu’au
build, jamais dans le navigateur ou à chaque visite.

Le changelog utilisateur est daté et maintenu séparément des numéros automatiques :
voir [le guide](changelog.md). Il ne récapitule pas les détails internes des PR.

Le manifeste hors ligne est calculé **après** insertion du footer, à partir de
`.site/`. Il inclut `/nouveautes` et son empreinte change aussi lorsque la version
affichée change. L’ancienne copie conserve ainsi son ancien numéro jusqu’à ce que
l’utilisateur accepte la mise à jour.

## Nettoyage des branches

Après une fusion, un second job supprime la branche source du dépôt si elle pointe
encore sur le commit qui a été fusionné. `main`, `dev` et les branches de forks sont
toujours conservées. La suppression utilise une comparaison atomique du SHA attendu :
un commit ajouté après la fusion empêche la suppression, même s'il arrive pendant le job.
Une branche déjà supprimée est un succès sans effet supplémentaire.

Le nettoyage attend la réussite du suivi de version ; il reste suspendu si ce suivi
échoue. Pour une fusion vers une branche de travail, où aucun numéro n'est créé,
le nettoyage s'applique également. Les anciennes branches déjà fusionnées ne sont
pas supprimées rétroactivement.
