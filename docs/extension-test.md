# Page de test et distribution

`/tester-extension` explique l’installation de la bêta non répertoriée sur Chrome depuis l’instance de dev.
Le lien de la fiche du Chrome Web Store se transmet aux testeurs. La page vérifie la connexion
et décrit un essai dans « Ma liste » et « Où acheter ».

Le ZIP partagé reste disponible pour Chrome et Edge. Il inclut dev et prod. Une prévisualisation
s’autorise à la demande dans le menu de l’extension chargée depuis le ZIP.

Le dépôt des connecteurs reste privé. Seul le paquet installable est public : le site le
sert lui-même, depuis `public/extension/`. Aucun jeton, aucune Release, aucun réglage.

## Préparer la bêta Chrome Web Store

Construire le ZIP de boutique dans le dépôt des connecteurs pour l’origine fixe de dev.
Le manifeste se trouve à la racine du ZIP. Avant la revue, vérifier sur dev la page
`/confidentialite` et le parcours de la liste avec le paquet de boutique.
Sélectionner la visibilité **Non répertoriée** et la publication manuelle après la revue.
[Instructions du Chrome Web Store](https://developer.chrome.com/docs/webstore/publish).

## Mettre à jour le ZIP partagé

1. Attendre que les tests de l’extension aient réussi sur la branche `dev` des connecteurs :
   ils construisent le ZIP partagé et son JSON.
2. Récupérer le ZIP, puis lancer `node scripts/add-extension.mjs <paquet.zip>`. Le script lit
   la version dans le ZIP, l’ajoute au site et met à jour `tester-package.js` et la page de
   test. Il n’écrit rien si le paquet n’est pas celui attendu.
3. Comparer le SHA-256 qu’il affiche à celui du JSON. La CI vérifie ensuite que le fichier
   servi est celui annoncé, mais elle ne peut pas savoir d’où il vient : refaire cette
   comparaison avant de fusionner la PR de quelqu’un d’autre.
4. Ajouter la nouveauté, ouvrir une PR vers `dev` et essayer le téléchargement sur sa
   prévisualisation.
5. Fusionner. Le site met en ligne la page et le ZIP ensemble : le lien n’est jamais mort.

Une version est un fichier, pour toujours : une correction prend un nouveau numéro, et la CI
refuse un ZIP remplacé. Les anciennes versions restent en ligne, car un visiteur peut avoir
gardé la page qui y mène. Pour revenir à l’une d’elles, relancer le script avec son ZIP, pris
dans `public/extension/`. Pour en retirer une, enlever son ZIP dans une PR ; il reste dans
l’historique public de Git, comme tout le dépôt.

Le ZIP n’est pas copié hors ligne par la PWA. Les instructions restent consultables hors
ligne ; le téléchargement nécessite le réseau. Ne publier ni backend, ni secrets,
ni sessions ou captures privées avec ce paquet.

Jusqu’à la 0.15.2, les paquets étaient publiés comme Releases GitHub ; elles restent en ligne.

## Mettre à jour l’extension Firefox

Firefox n’installe que des paquets signés par Mozilla. La version de test n’est pas répertoriée dans
sa boutique : le site sert lui-même le fichier signé, et Firefox s’y met à jour tout seul.

1. Récupérer le ZIP Firefox construit par la CI des connecteurs, après la réussite de ses tests.
2. L’envoyer dans le [tableau de bord Mozilla](https://addons.mozilla.org/developers/) avec la
   distribution par ses propres moyens, puis télécharger le fichier `.xpi` signé.
3. Lancer `node scripts/add-extension.mjs <paquet.xpi>`. Le script refuse un paquet non signé, ajoute
   le fichier, écrit `public/extension/firefox.json`, que Firefox consulte pour les mises à jour, et
   la partie Firefox de la page de test. Cette partie n’existe pas avant le premier paquet signé.
4. Ajouter la nouveauté et ouvrir une PR vers `dev`. Le ZIP partagé de la même version a la même
   révision : les ajouter ensemble permet à la page de test de reconnaître les deux.

L’adresse de `firefox.json` est inscrite dans chaque paquet installé : elle doit rester en ligne.
[Distribution par ses propres moyens](https://extensionworkshop.com/documentation/publish/self-distribution/).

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
2,5 secondes pour distinguer plusieurs extensions. Il reconnaît le ZIP partagé par
sa version et sa révision. Il accepte aussi les versions qui annoncent les recherches
de prix, la découverte de magasins et la mémorisation, y compris les mises à jour de la bêta.
Aucune requête marchande n’est
lancée. Le diagnostic ne contient que résultat, origines publiques et versions,
jamais cookies, adresses de livraison, paniers ou messages bruts. Il n’est envoyé
nulle part ; la copie reste un clic explicite avec sélection manuelle de secours.

Ce test prouve la connexion, pas la récupération réelle de prix. La confirmation
native des permissions relève du navigateur ; les tests automatisés du refus et
de la révocation ne doivent pas être présentés comme une validation manuelle de
cette fenêtre.

Installation : [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
et [Edge](https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading).
