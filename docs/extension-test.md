# Page de test et paquet partagé

`/tester-extension` propose un seul ZIP pour Chrome et Edge, les instructions
et un test de connexion. Il inclut dev et prod ; une prévisualisation s’autorise
à la demande dans le menu de l’extension, sans reconstruire un paquet.

Le dépôt des connecteurs reste privé. Seul le paquet installable est distribué
comme fichier de Release publique de ce dépôt, jamais dans l’historique Git.
Les artefacts de CI privée ne sont pas des liens de téléchargement publics.
Le workflow `extension.yml` les publie ; il ne reconstruit rien.

## Mettre à jour la distribution

1. Fusionner la nouvelle version de l’extension dans le dépôt des connecteurs. Ses
   tests construisent le ZIP partagé, avec les origines dev et prod et le domaine de
   prévisualisation, et son JSON de schéma 2 : version, révision, origines, empreinte.
2. Ouvrir une PR vers `dev` qui reporte ces métadonnées dans
   `public/app/tester-package.js`, y compris URL précise, taille et SHA-256, et met à
   jour le lien HTML disponible sans JS. Le tag est `extension-test-<version>-shared-
   <révision courte>`, distinct des versions `suivi-version/` du site. Le test de
   téléchargement vérifie la cohérence de la page.
3. Fusionner cette PR lance le workflow, qui attend. **Le propriétaire approuve** :
   Actions, « Publication de l’extension », « Review deployments », « Approve and deploy ».
4. Le workflow prend le ZIP du dernier passage des tests privés, s’il a réussi, refuse
   tout fichier différent de celui annoncé, le publie comme préversion sans le marquer
   Latest, puis le télécharge sans compte et compare son SHA-256.

Approuver sans attendre :

- la page de `dev` propose un fichier qui n’existe pas encore ; ne pas fusionner `dev`
  dans `main` avant la publication ;
- si l’extension change entre-temps, le fichier annoncé n’est plus le dernier testé et
  sera refusé : annoncer alors la nouvelle version ;
- sans réponse, GitHub abandonne la demande après 30 jours.

Si une étape échoue, aucun fichier publié n’est remplacé. Après un réglage ou des tests
corrigés, relancer tout le workflow (« Re-run all jobs »). Une correction du script ou du
workflow passe par une PR, dont la fusion relance la publication.

Une version publiée ne change jamais de fichier : une correction prend un nouveau numéro.
Pour ne plus proposer une version, remettre la précédente dans `tester-package.js` et le
HTML. Son ZIP reste public dans les Releases : le propriétaire supprime aussi la Release
s’il ne doit plus être accessible.

Le tag se pose sur `main` : GitHub interdit au workflow de marquer un commit dont les
workflows diffèrent. La Release peut donc être classée sous de plus anciennes, et son
« Source code » n’est pas celui de l’extension. Seuls le ZIP et son JSON comptent.

Le ZIP n’est pas préchargé par la PWA. Les instructions restent consultables hors
ligne ; le téléchargement nécessite le réseau. Ne publier ni backend, ni secrets,
ni sessions ou captures privées avec ce paquet.

## Réglage de la publication, une seule fois

À faire par le propriétaire, sur GitHub :

1. **Jeton.** Photo de profil, Settings, Developer settings, Personal access tokens,
   Fine-grained tokens, « Generate new token » :
   - un nom, par exemple « Publication de l’extension » ;
   - Repository access : « Only select repositories », le dépôt des connecteurs seul ;
   - Permissions, Repository permissions : **Actions**, « Read-only ». GitHub ajoute seul
     « Metadata : Read-only » ; ne rien ajouter d’autre ;
   - choisir l’expiration en connaissance de cause : une fois expiré, ou après un an sans
     servir, il faut en créer un autre. L’échec n’apparaît qu’après l’approbation ;
   - « Generate token », puis copier le jeton pour l’étape 3 : il n’est affiché qu’une fois.
2. **Environnement.** Dans ce dépôt, Settings, Environments, « New environment »,
   `extension`. S’il existe déjà, l’ouvrir :
   - cocher « Required reviewers », y mettre le propriétaire, laisser « Prevent
     self-review » décoché ;
   - décocher « Allow administrators to bypass configured protection rules » ;
   - cliquer sur « Save protection rules » ;
   - Deployment branches and tags : « Selected branches and tags », « Add deployment
     branch or tag rule », type « Branch », `dev`. Pas « Protected branches only ».
3. **Secrets.** Plus bas sur la même page, « Add environment secret », deux fois :
   - `CONNECTORS_ACTIONS_TOKEN` : le jeton ;
   - `CONNECTORS_REPOSITORY` : le dépôt des connecteurs, sous la forme `compte/dépôt`,
     recopié exactement, majuscules comprises : GitHub ne masque que ce texte précis.

   Ne pas les mettre dans les secrets du dépôt, lisibles sans approbation.

Le workflow refuse de publier si personne ne doit approuver ou si l’environnement est
ouvert à toutes les branches. Il ne vérifie ni qui approuve, ni la case des
administrateurs. Le verrou ne protège pas d’un autre workflow ajouté au dépôt : voir la
règle d’`AGENTS.md`.

## Origines et diagnostic

La page accepte les deux origines fixes et les sous-domaines directs HTTPS du
domaine de prévisualisation, sans port particulier. Elle n’accorde aucune permission
elle-même. Sur une Preview, elle montre l’origine à coller dans le menu de l’extension :
« Autoriser cette adresse », confirmation native du navigateur, puis rechargement.
Chaque hôte est autorisé séparément et peut être retiré dans le même menu. Sans
réponse, la page explique à la fois l’installation et l’autorisation des Previews.
Les adresses étrangères gardent le test désactivé.

Le test écoute avant d’envoyer un unique `ping` vers l’origine courante. Il rejette
les autres fenêtres, origines et identifiants ; les réponses sont collectées pendant
2,5 secondes pour distinguer plusieurs extensions. Une révision différente est
signalée, même si le numéro de version est identique. Aucune requête marchande n’est
lancée. Le diagnostic ne contient que résultat, origines publiques et versions,
jamais cookies, adresses de livraison, paniers ou messages bruts. Il n’est envoyé
nulle part ; la copie reste un clic explicite avec sélection manuelle de secours.

Ce test prouve la connexion, pas la récupération réelle de prix. La confirmation
native des permissions relève du navigateur ; les tests automatisés du refus et
de la révocation ne doivent pas être présentés comme une validation manuelle de
cette fenêtre.

Installation : [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
et [Edge](https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading).
