# Liste partagée

Une liste peut être suivie par plusieurs appareils, par un seul lien et sans compte : les ajouts, les changements et ce qui est
pris arrivent chez les autres en direct. L’issue de départ est la [#42](https://github.com/sinikebe/price-checker-v3/issues/42).

| Quoi | Où |
|---|---|
| Ce qui est partagé, et la réunion de deux listes | `public/app/shared.js` |
| La connexion et ce qui reste à envoyer | `public/app/sharing.js` |
| « Partager la liste », « Rejoindre une liste » | `public/app/view-share.js` |
| Le serveur : un objet par liste, et le plafond du jour | `src/shared-list.ts` |

## Ce qui est partagé

- **Partagé :** les articles (nom, autres mots, quantité, [réglages](shopping-list.md#personnaliser), place), les produits retenus, choisis ou proposés par le site (nom, marque,
  emballage, dix au plus par article), leur dernier prix dans chaque magasin choisi avec sa date et le lien vers la page du produit,
  les magasins choisis (nom et adresse, ou commune livrée), et ce qui est pris.
- **Jamais partagé :** l’adresse ou la commune tapée pour chercher les magasins, ni la distance de chacun, qui pourraient dire où l’on
  habite ; les résultats complets des recherches ; les fiches.
- **Pour ne pas chercher deux fois.** Qui a fait la recherche donne ses prix aux autres : « Où acheter » marche chez eux sans extension.
  Tous ceux qui partagent une liste ont donc les mêmes magasins : en retirer un le retire pour tous, et l’écran « Magasins » le dit.
- **Dit avant.** Rien ne part avant « Créer le lien », et l’écran dit ce qui partira. Le serveur peut lire la liste : elle n’est
  pas chiffrée de bout en bout.
- **90 jours.** Une liste que personne n’ouvre pendant 90 jours est effacée du serveur.

## Le lien

`https://…/#rejoindre=<clé>` : 24 octets que rien ne permet de deviner. Ce qui suit `#` n’est jamais envoyé au serveur par le
navigateur, ni donné au site suivant ; la page le retire de l’adresse dès qu’elle l’a lu. Le navigateur peut garder le lien dans son
historique, comme toute adresse ouverte : une page ne peut pas l’empêcher.

- **Qui a le lien lit et modifie la liste.** Il n’y a ni lien de lecture seule, ni moyen de retirer une seule personne.
- **Seul l’appareil qui a créé le partage peut l’arrêter** pour tous. Il garde pour cela un secret dont la clé du lien est tirée,
  sans retour possible : qui a le lien ne peut ni arrêter la liste, ni la recréer une fois arrêtée. Si les données de cet appareil sont
  effacées, le partage ne s’arrête plus que par l’oubli après 90 jours.
- **Arrêter ou quitter** laisse à chacun une copie de la liste. Un nouveau partage a un nouveau lien.
- **Rejoindre met sa propre liste de côté** sur l’appareil, avec ses magasins. On la retrouve en quittant le partage. Si une liste
  attend déjà, elle reste, avec ce que le visiteur a ajouté depuis à la copie d’un ancien partage : rien ne se perd. Qui partage déjà
  sa liste doit d’abord arrêter ce partage : l’appareil perdrait sinon le moyen de le faire.
- L’adresse du serveur ne contient que l’empreinte SHA-256 de la clé, qui ne permet pas de la retrouver. La clé ne passe que dans
  le corps des messages : ni adresse, ni journal.

## Une liste locale, comparée

Les écrans montrent toujours la liste de l’appareil. À côté, `sharing.js` garde le dernier état connu du serveur. Ce qui diffère
est à envoyer : il n’y a pas de file d’attente à tenir, et le travail hors connexion se retrouve tout seul.

- **La dernière modification gagne, champ par champ.** Deux personnes qui changent l’une le nom, l’autre la quantité, ont les deux.
- **Une suppression l’emporte** sur une modification du même article.
- **Un choix l’emporte sur une proposition.** Ce que le site propose sur un appareil qui cherche ne remplace pas ce que quelqu’un a choisi.
- **Un ordre choisi place chaque produit.** Quand le visiteur a choisi l’ordre des produits proposés, le dernier appareil qui propose dit aussi pour quels
  magasins vaut chacun.
- **Les réglages ne comptent pas dans la taille d’un article** (12 000 caractères) : ils ont leurs propres limites. Une page d’avant laisse ainsi de côté les mêmes prix.
- **Un prix ne fait que rajeunir.** Pour chaque produit et chaque magasin, le plus récent reste, d’où qu’il vienne.
- **Pendant une recherche de prix**, les changements partent toutes les 5 secondes au plus, puis une fois à la fin. La page qui cherche
  reste connectée même cachée.
- **Deux articles du même nom** ne font qu’un, comme dans une liste seule : le premier reste.
- **Une modification n’est oubliée qu’une fois confirmée** par le serveur. Coupure, rechargement ou onglet fermé : elle repart.
- **Une page connectée par navigateur, toujours une page visible.** Elle prend la place dès qu’elle s’affiche, même à un onglet que le
  téléphone a endormi, et la rend dès qu’elle est cachée. Une autre fenêtre visible suit par la liste enregistrée. Deux pages connectées à la
  fois se répondraient sans fin.
- **Une page visible n’attend jamais un onglet muet.** Celle qui est connectée dit de temps en temps qu’elle vit (`price-checker.partage.etat`).
  Après cinq minutes de silence, ou si un changement attend plus de 30 secondes, une autre page visible prend sa place.
- **Un coupe-circuit.** Une page qui envoie plus de 30 changements en une minute sans que personne n’y touche s’arrête une minute, puis de
  plus en plus longtemps. Elle continue de recevoir.
- **Un article que le serveur refuse ne bloque pas les autres.** L’écran dit combien ne sont pas partagés.
- **Si l’appareil n’enregistre plus la liste**, le dernier état connu n’est pas enregistré non plus : ce qui manque sur l’appareil ne
  passe jamais pour une suppression.
- **« Tout décocher » vaut pour tous** quand la liste est partagée. L’écran le dit, et « Rétablir » le défait.

## Le serveur

Chaque liste a son propre objet durable, avec une base SQLite d’une seule ligne : un changement écrit une ligne, quel que soit
le nombre d’articles touchés. L’objet dort entre deux messages, sans couper les connexions.

- **Un plafond protège les autres usages du compte.** Le partage ne peut pas écrire plus de `SHARED_ROWS_A_DAY` lignes par jour,
  toutes listes réunies (`wrangler.jsonc`) : 20 000 en production, 2 000 par Preview. Chaque ligne est payée avant d’être écrite,
  par blocs de 20. Au-delà, les appareils gardent leurs changements et les envoient le lendemain (minuit UTC).
- **Il borne aussi le reste :** une ligne de plus pour 2 000 octets, à la création et chaque jour d’usage, ce qui limite la place
  occupée ; une ligne pour 20 messages qui n’écrivent rien, sans quoi la connexion est fermée.
- **Une liste seule ne peut pas tout prendre :** au plus 1 500 lignes par jour. Une page qui s’emballerait n’arrête que sa liste, jusqu’au
  lendemain.
- **Une réserve de 5 %** sert seulement à arrêter un partage, un jour plein. Si elle est épuisée aussi, il faut réessayer le lendemain.
- **Une connexion compte pour une requête**, quel que soit le nombre de changements. Un appareil hors connexion attend de plus en
  plus longtemps entre deux essais.
- **Limites :** 100 articles, 20 magasins, 20 pages connectées à la fois. Quand il n’y a plus de place, celle qui n’a rien dit depuis le plus longtemps la
  laisse, si elle dort depuis plus de cinq minutes.
- **Une adresse qui ne mène à rien n’écrit rien.** Une clé fausse et une liste inconnue ont la même réponse.
- **Previews :** chaque Preview, `dev` compris, a ses propres listes, effacées avec elle.

## Limites

- Le plafond ne borne pas les requêtes qu’un robot enverrait au Worker, ouvertures de connexions comprises, comme pour toute adresse
  du site.
- Deux articles du même nom sont réunis pour tous : si quelqu’un renomme le second au même moment, sans connexion, ce changement est
  perdu.
- Hors connexion, un article ajouté à une liste qui atteint 100 articles chez les autres n’y entre pas, et disparaît ici.
- Une page gardée hors ligne d’une version précédente ne comprend pas le lien avant sa mise à jour. Une page d’avant les réglages d’un article
  les ignore sans les effacer pour les autres appareils. Un ancien onglet resté ouvert dans le même navigateur, lui, les efface s’il change la liste.
- Une page d’avant les réglages peut proposer un produit qu’ils écartent. La première page d’aujourd’hui qui le reçoit le retire, et en propose un autre
  si elle a des prix aussi récents et que le produit a un mot banni. Elle retire aussi un produit sans code-barres dont rien ne dit la
  composition demandée. S’il a un code-barres, il reste : un autre appareil a pu lire sa fiche. Un produit choisi à la main reste.
- Une fois une version avec les objets durables en production, Cloudflare ne permet pas de revenir à une version d’avant par un
  simple retour arrière : il faut déployer une correction.
- Un prix de livraison dit pour quelle commune il vaut. Celui d’une autre commune que celle du magasin partagé n’est ni envoyé, ni gardé.
- Un article « à choisir » se choisit sur l’appareil qui a cherché : les autres ne reçoivent que les produits retenus, et le disent
  sur la page de l’article.
- Pas encore essayé : un vrai téléphone, Safari, Firefox, et un grand nombre de listes à la fois.
