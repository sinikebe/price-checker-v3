# Page de test et paquet partagé

`/tester-extension` propose un seul ZIP pour Chrome et Edge, les instructions
et un test de connexion. Il inclut dev et prod ; une prévisualisation s’autorise
à la demande dans le menu de l’extension, sans reconstruire un paquet.

Le dépôt des connecteurs reste privé. Seul le paquet installable est distribué
comme fichier de Release publique de ce dépôt, jamais dans l’historique Git.
Les artefacts de CI privée ne sont pas des liens de téléchargement publics.

## Mettre à jour la distribution

1. Construire le ZIP partagé dans le dépôt des connecteurs avec les origines dev
   et prod et le domaine de prévisualisation. Le JSON de schéma 2 décrit `origins`
   et `preview_domain`, ainsi que version, révision, nom et empreinte du ZIP.
2. Publier l’archive testée sous un tag `extension-test-<version>-shared-<révision
   courte>`, comme préversion, sans la marquer Latest. Ne jamais remplacer un fichier
   publié. Ces tags sont distincts des versions `suivi-version/` du site.
3. Reporter les métadonnées publiques dans `public/app/tester-package.js`, y compris
   URL précise, taille et SHA-256 ; mettre à jour le lien HTML disponible sans JS.
   Le test de téléchargement vérifie sa cohérence avec les métadonnées.
4. Télécharger sans compte, comparer le SHA-256 et tester l’archive extraite.

Le ZIP n’est pas préchargé par la PWA. Les instructions restent consultables hors
ligne ; le téléchargement nécessite le réseau. Ne publier ni backend, ni secrets,
ni sessions ou captures privées avec ce paquet.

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
