# Page de test et paquet partagé

`/tester-extension` propose un seul ZIP pour Chrome et Edge, les instructions
et un test de connexion. Il inclut dev et prod ; une prévisualisation s’autorise
à la demande dans le menu de l’extension, sans reconstruire un paquet.

Le dépôt des connecteurs reste privé. Seul le paquet installable est public : le site le
sert lui-même, depuis `public/extension/`. Aucun jeton, aucune Release, aucun réglage.

## Publier une version

1. Attendre que les tests de l’extension aient réussi sur la branche `dev` des connecteurs :
   ils construisent le ZIP partagé et son JSON de schéma 2.
2. Récupérer ces deux fichiers, seuls dans un dossier, puis lancer
   `node scripts/add-extension.mjs <dossier>`. Le script refuse un ZIP qui ne correspond pas à
   son JSON, l’ajoute au site et met à jour `tester-package.js` et la page de test.
3. Ajouter la nouveauté, ouvrir une PR vers `dev`, essayer le téléchargement sur sa
   prévisualisation. La CI vérifie que le fichier servi est celui annoncé ; elle ne peut pas
   savoir d’où il vient. Pour la PR de quelqu’un d’autre, comparer aussi le SHA-256 à celui
   des tests des connecteurs.
4. Fusionner. Le site met en ligne la page et le ZIP ensemble : le lien n’est jamais mort.

Une version est un fichier, pour toujours : une correction prend un nouveau numéro. Les
anciennes versions restent en ligne, car un visiteur peut avoir gardé la page qui y mène. Pour
revenir à l’une d’elles, relancer le script avec ses deux fichiers. Pour en retirer une, enlever
son ZIP dans une PR ; il reste dans l’historique public de Git, comme tout le dépôt.

Le ZIP n’est pas copié hors ligne par la PWA. Les instructions restent consultables hors
ligne ; le téléchargement nécessite le réseau. Ne publier ni backend, ni secrets,
ni sessions ou captures privées avec ce paquet.

Jusqu’à la 0.15.2, les paquets étaient publiés comme Releases GitHub ; elles restent en ligne.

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
