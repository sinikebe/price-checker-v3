# Campagne de test de l’extension

La page `/tester-extension` guide l’installation du ZIP Chromium dans Chrome et Edge
sur ordinateur et vérifie la connexion par le contrat public `ping` / `pong`.
Le lien est disponible depuis l’accueil et le footer. La page est aussi conservée
hors ligne, mais aucune recherche de prix n’y est déclenchée.

Le paquet est transmis séparément aux testeurs. Il ne faut ni ajouter son code ou
son ZIP au dépôt public, ni donner aux testeurs accès au dépôt privé. Les artefacts
de la CI privée ne constituent pas une adresse publique de téléchargement.

Pour préparer une campagne :

1. Construire le ZIP versionné dans le dépôt des connecteurs pour l’origine exacte
   du site de test. L’adresse de dev et celle d’une Preview sont distinctes.
2. Mettre à jour uniquement les métadonnées publiques de `public/app/tester-package.js`
   depuis le JSON du paquet : version, révision, origine, identifiant et nom du ZIP.
   Ne pas copier de configuration privée, de code marchand ou de secrets.
3. Vérifier la connexion avec l’archive réellement extraite et transmettre ce ZIP
   avec le lien de la page, une fois la page disponible sur l’origine cible.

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
