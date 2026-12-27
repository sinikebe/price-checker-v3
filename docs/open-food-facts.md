# Fiches Open Food Facts

Après une recherche, chaque produit qui a un code-barres sûr reçoit ce qu’en dit
[Open Food Facts](https://fr.openfoodfacts.org) : aujourd’hui son Nutri-Score, affiché en toutes lettres ; plus tard de quoi
trier et filtrer (catégories, groupe NOVA, note environnementale, labels).

## Fabrication de l’index

L’index est fabriqué hors du site et publié en une archive, `off-index-<format>.tar.gz`, dans la release `donnees-off` du dépôt.

## Sur le site

- **À la préparation du site.** Sur Cloudflare (`WORKERS_CI`), `scripts/build-site.mjs` télécharge l’archive par son adresse publique,
  sans API ni secret, en sept essais espacés de dix secondes : elle peut manquer quelques secondes pendant son remplacement.
  `scripts/off-archive.mjs` la déballe dans un dossier temporaire et la vérifie : format `v`, chaque morceau nommé par `index.json` présent
  avec l’empreinte de son nom, aucun autre fichier, 25 Mio au plus par fichier (la limite de Cloudflare). Elle est alors copiée dans
  `.site/off/`, servie sous `/off/`. Le numéro de format est dans `public/app/off-format.js` : il donne le nom de l’archive et ce que les pages
  acceptent de lire.
- **Sans index, le site est déployé quand même.** Archive introuvable ou abîmée : la préparation l’écrit dans son journal
  (`WARNING: the site is prepared WITHOUT the Open Food Facts index…`) et continue. Les pages disent alors que les fiches sont
  indisponibles ; le déploiement suivant réessaie.
- **Ailleurs, rien n’est téléchargé** (poste de travail, CI, tests). Pour essayer avec un index : `OFF_INDEX=<adresse, archive ou dossier> npm run build:site`,
  ou la même variable devant `npm run dev`. `OFF_INDEX=` vide, sur Cloudflare, prépare le site sans index.
- **Ni copie hors ligne, ni version.** `scripts/site-files.mjs` laisse `off/` hors de la liste du service worker et hors de l’empreinte du site :
  un nouvel index ne fait pas proposer « Une nouvelle version est disponible », et le navigateur ne le recopie pas à chaque version.
  `public/sw.js` n’a pas changé : il ne supprime que ses propres copies, nommées par leur version.
- **Sur l’appareil.** `public/app/off.js` garde l’index entier dans un cache à lui (`price-checker-off`, Cache API) : environ 5 Mo à
  télécharger la première fois, 17 Mo une fois déballés. `index.json` est demandé au réseau à chaque page qui affiche des produits ; sans réponse, l’index gardé sert.
  Un nouvel index ne remplace l’ancien qu’une fois tous ses morceaux arrivés, puis les anciens morceaux sont supprimés ; un téléchargement interrompu
  reprend où il s’était arrêté. Un morceau disparu parce que le site a été déployé entre-temps fait relire `index.json`, une fois.
  Là où le navigateur ne laisse rien garder (certaines fenêtres privées), seuls les morceaux utiles sont lus sur le réseau.
- **Économiseur de données.** Quand le navigateur l’annonce (`navigator.connection.saveData`), rien n’est téléchargé : la page le dit.
  Un index déjà sur l’appareil continue de servir.
- **Quand.** La lecture commence une fois les résultats à l’écran et ne les retarde jamais ; les résultats gardés sur l’appareil
  (article du panier ou de la liste rouvert) sont lus aussi. Rien n’est demandé quand aucun produit n’a de code-barres utilisable.
  Une lecture à la fois, un morceau après l’autre : la page reste utilisable sur un téléphone lent. Ce qui a été lu reste en mémoire
  le temps de la page.
- **Quels codes.** Seulement le code-barres sûr d’une offre, de 8 ou 13 chiffres. Jamais un numéro qu’une enseigne se donne
  (préfixes 02, 04 et 2), une liste de codes possibles, un nom, ni un code de 12 ou 14 chiffres. Auchan ne donne pas de code-barres dans ses
  résultats pour l’instant : ses produits n’ont pas de fiche. Le jour où une offre en porte un, elle en reçoit une sans autre changement.
- **Trois réponses, jamais confondues.** Une fiche, pas de fiche dans l’index, pas de code-barres utilisable. Une lecture qui échoue
  n’est jamais retenue comme « pas de fiche » : elle est refaite quand d’autres produits arrivent. Dans une fiche, ce qu’Open Food Facts
  ne sait pas reste inconnu : aucun Nutri-Score n’est déduit d’un nom.
- **Deux voix séparées.** Ce que dit le magasin (nom, marque, quantité, prix) n’est jamais modifié par une fiche. Les données
  d’Open Food Facts ne vont ni dans une offre, ni dans les résultats gardés, ni dans le panier : elles se retrouvent depuis l’index.
- **Affichage.** « Nutri-Score B » en texte, dans la petite ligne du produit, sur les rayons, dans le tableau et dans les listes ; rien
  quand il est inconnu, et pas de logo, qui est une marque. Il s’ajoute sans redessiner les résultats : cases cochées, focus et listes repliées
  restent, et la page garde en place ce que le visiteur lit, [comme pendant une recherche](product-search.md#affichage-des-résultats).
- **La ligne des fiches**, avec les notes des résultats : « 42 produits sur 60 ont une fiche ; 12 n’ont pas de code-barres utilisable. »,
  puis la source et la licence avec leurs liens, comme la licence le demande. À la place du compte, elle dit qu’un téléchargement est en
  cours, que les fiches sont indisponibles, ou qu’elles n’ont pas été téléchargées à cause de l’économiseur de données ; seule cette partie
  est annoncée par un lecteur d’écran, une fois, et pas le compte qui change à chaque magasin.
- **Vie privée.** Aucune requête ne part vers Open Food Facts, et aucun code-barres ne quitte l’appareil : seuls des morceaux entiers de
  l’index sont demandés au site, les mêmes pour tous.
