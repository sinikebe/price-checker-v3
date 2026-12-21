# Campagne de test de l’extension

La page `/tester-extension` guide l’installation du ZIP Chromium dans Chrome et Edge
sur ordinateur et vérifie la connexion par le contrat public `ping` / `pong`.
Le lien est disponible depuis l’accueil et le footer. La page est aussi conservée
hors ligne, mais aucune recherche de prix n’y est déclenchée.

Le bouton de téléchargement pointe vers un fichier de Release publique du dépôt
V3. Aucun compte GitHub n’est requis. Le ZIP n’entre jamais dans l’historique Git
et le dépôt des connecteurs reste privé. Seul le paquet installable prévu pour les
testeurs est distribué : aucun backend, secret ou export privé.
Les artefacts de CI privée ne constituent pas des liens publics de téléchargement.

Pour préparer une campagne :

1. Construire le ZIP versionné dans le dépôt des connecteurs pour l’origine exacte
   du site de test. L’adresse de dev et celle d’une Preview sont distinctes.
2. Publier le ZIP testé comme fichier d’une préversion GitHub, sous un tag distinct
   `extension-test-<version>-dev-<révision courte>`. Ne pas la marquer « Latest ».
   Ces tags de distribution ne remplacent pas les tags `suivi-version/` du site.
   Ne pas remplacer un fichier publié : changer d’URL pour un nouveau paquet.
3. Mettre à jour les métadonnées publiques de `public/app/tester-package.js`
   depuis le paquet publié : version, révision, origine, identifiant, nom du ZIP,
   URL précise, taille et SHA-256. Mettre à jour aussi le lien HTML, disponible
   sans JavaScript ; un test empêche sa divergence avec ces métadonnées.
4. Télécharger sans authentification depuis ce lien, comparer le SHA-256, le
   manifeste, l’origine et la révision, puis tester l’archive extraite. Partager
   uniquement le lien de la page sur l’origine cible une fois déployée.

Le ZIP externe n’est pas préchargé ni mis en cache par la PWA. La page et ses
instructions restent lisibles hors ligne ; le téléchargement nécessite le réseau.

Le bouton envoie une seule demande `ping`, à l’origine courante, après installation
de l’écouteur. Les réponses d’un autre onglet/iframe, d’une autre origine ou d’une
ancienne demande sont ignorées. La fenêtre de réponse de 2,5 secondes permet de
signaler plusieurs extensions actives au lieu de choisir silencieusement l’une.
Une révision différente du paquet prévu est signalée même si son numéro est identique.
Une page sur la mauvaise origine n’envoie pas de demande et indique la bonne adresse.

Le diagnostic est une liste fermée de champs : état, origine publique prévue,
version et révision prévues/détectées. Les messages bruts et les capacités ne sont
pas exportés. Rien n’est envoyé au serveur ni stocké dans localStorage. La copie
dans le presse-papiers se fait uniquement au clic, avec sélection manuelle de secours.

Le résultat prouve que le pont de l’extension répond. Il ne valide pas ses accès
marchands, ses recherches de produits, ni sa compatibilité exhaustive avec tous les
navigateurs. Les magasins fictifs des réglages ne sont pas utilisés par ce test.

Installation documentée par [Chrome](https://developer.chrome.com/docs/extensions/get-started/tutorial/hello-world)
et [Edge](https://learn.microsoft.com/microsoft-edge/extensions/getting-started/extension-sideloading).
