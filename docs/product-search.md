# Chercher les prix dans ses magasins

Les prix viennent des sites des magasins choisis, par l’extension, et seulement quand le visiteur le demande. Ce document décrit
une recherche dans un magasin, ce que le site en garde et ce qu’il en montre. La recherche de toute la liste est décrite avec [la liste](shopping-list.md#chercher-les-prix).

Ce que disent les magasins n’est jamais complété ni corrigé. À côté, les produits qui ont un code-barres sûr reçoivent leur
[fiche Open Food Facts](open-food-facts.md), lue sur l’appareil.

## Une recherche dans un magasin

Le `ping` annonce les capacités `search`. Le site envoie `pc-app/search`, un ID, `basket_browser`, la révision, le texte et le
magasin/mode demandé (`findProducts`, dans `public/app/product-search.js`). La réponse `pc-ext/search-results` n’est acceptée
que pour la même fenêtre, origine, révision, demande et connecteur. Délai de 120 secondes, suspendu pendant une
[étape en attente](#étapes-et-mode-manuel), annulation explicite et aucune réponse tardive admise. Passé ce délai, ou après
une réponse inutilisable au milieu d’un groupe, le site envoie `cancel` et attend le dernier mot de l’extension, 3 secondes au
plus, avant de passer au magasin suivant : tant qu’elle ferme l’onglet du précédent, elle refuserait la demande (`busy`). Les
champs sont bornés et recopiés explicitement. Plusieurs recherches peuvent partir en une demande : voir
[le contrat](shopping-list.md#contrat-avec-lextension).

Le contexte doit correspondre à la clé et au mode choisis ; une destination de livraison conserve aussi sa commune et son code
postal. Intermarché fournit un catalogue magasin avant le choix final du mode : ses prix portent la mention « à vérifier ».
Carrefour utilise encore le drive actif dans la session marchande : son nom **et** son adresse publique doivent correspondre
au choix enregistré. Sinon aucun prix n’est gardé et le visiteur doit choisir ce drive sur Carrefour avant de réessayer. Ce
contrôle d’adresse nécessite l’extension 0.15.0 ou ultérieure.

EAN vérifiés, numéros Auchan sans EAN et listes d’EAN alternatifs restent distincts. Aucun code n’est choisi arbitrairement.
Les prix contradictoires pour une identité sont écartés. Un produit indisponible ne vaut pas zéro. Prix au kilo et emballage
sont ceux du site, sans conversion ni classement entre unités incompatibles. Une liste partielle n’est pas présentée comme
complète.

Rien n’est relancé tout seul. L’extension gère sa cadence. Les bandeaux de cookies restent un choix du visiteur. Les contrôles
des sites ne sont pas contournés. Les tests de fenêtre étroite ou tactile ne prouvent pas le fonctionnement sur un navigateur
de téléphone ni l’accès réel à chaque magasin.

## Ce que montre un article

L’écran d’un article (`/#article=<identifiant>`, `public/app/view-article.js`) et celui de `/#prix=<mots>`
(`public/app/view-prices.js`) montrent les mêmes lignes, faites par `public/app/product-list.js`. Le second n’a pas de cases.
Rien n’est demandé à un magasin à l’ouverture d’un article.

- **Tout ce que ses recherches ont trouvé**, réuni : son nom, sauf s’il est décoché, et ses autres mots (`itemResults`, dans
  `public/app/list-results.js`). Chaque produit n’est là qu’une fois par magasin, tel qu’il a été vu en dernier.
- **Un produit, une ligne.** Un produit que plusieurs magasins montrent n’est là qu’une fois, avec tous ses prix. C’est
  [son identité](#produits-gardés) qui décide, jamais un nom, un prix ou un EAN possible. Le regroupement est dans
  `public/app/by-product.js`.
- **L’ordre** : celui que le visiteur a demandé, sinon les produits qui vont à l’article, du moins cher au plus cher au kilo, au litre ou à la pièce ; puis les moins
  sûrs ; puis, repliés, ceux qui ne lui ressemblent pas et ceux que ses réglages écartent. Voir [quel produit pour un article](matching.md). Le prix au kilo est
  celui qu’écrit le magasin, jamais un calcul.
- **Sur la ligne** : le nom, la marque, l’emballage, le prix au kilo le plus bas, le Nutri-Score quand la fiche le connaît.
  Dessous, le prix de chaque magasin, du moins cher au plus cher.
- **Un prix est un lien** vers la page du produit chez ce magasin, dans un nouvel onglet, avec le nom du magasin et le signe ↗.
  L’adresse vient de la recherche et n’est gardée que si elle est sur le site du magasin.
- **À côté d’un prix** : « le moins cher » quand les magasins ne demandent pas tous le même prix, son âge s’il n’est pas du
  jour, « à vérifier » (un prix du catalogue, avant le choix du retrait ou de la livraison), ou « indisponible » à la place du prix.
- **En tableau**, une colonne par magasin, quand deux magasins au moins montrent quelque chose et que la vue a la place
  (`roomy`) ; jamais sur un téléphone. « – » veut dire absent des résultats de ce magasin, qui peut quand même le vendre.
- **Noms des magasins.** Le nom de son enseigne, avec le mode si elle a deux modes choisis, et son propre nom si elle a deux
  magasins du même mode.
- **Pendant une recherche**, ce qui est à l’écran reste où il est ; ce qui arrive se met à la suite. L’ordre est refait à la
  fin. La page se recale sur ce que le visiteur touche, sur ce qui a le focus, sinon sur ce qu’il lit en haut.
- **Au-dessus des produits** : où en est la recherche, les magasins qui n’ont pas donné tous leurs prix, et « Chercher les prix
  manquants » ou « Mettre à jour les prix » quand il reste quelque chose à chercher aujourd’hui.
- **Sous le titre** : [« Personnaliser »](shopping-list.md#personnaliser), avec ce qui est réglé en une ligne.
- **Dessous** : « Renommer » ; « Retirer de ma liste ».
- **Rien trouvé.** L’écran propose d’essayer un autre mot, ou de garder l’article sans prix.

## Résultats gardés

Un article se rouvre sur ses produits sans rien redemander. Les résultats des recherches de la liste sont donc gardés sur
l’appareil, dans IndexedDB (`price-checker`) : ils sont trop gros pour partager la place de la liste. Ils servent aussi à ne
pas refaire une recherche le même jour. Rien n’est envoyé au Worker.

- **Deux sortes d’entrées**, décrites dans `public/app/price-cache.js`. Une **liste** par recherche et par magasin : les
  produits dans l’ordre du site, liste partielle ou non, date. Un **prix** par produit et par magasin : ce que le magasin
  affichait et sa date. « Magasin » veut dire enseigne, mode, identifiant et commune livrée. Une recherche garde ses accents :
  « pâté » et « pâte » ne donnent pas les mêmes produits.
- **Un prix appartient au produit, pas à la recherche.** Toute recherche qui le retrouve le renouvelle dans toutes les listes
  où il figure, comme dans la liste du visiteur. Des prix d’âges différents peuvent donc se côtoyer : chacun a sa date. Un prix
  plus ancien n’en remplace jamais un plus récent.
- **Les recherches de la liste, et celles du jour.** Ce qui a été vu pour `/#prix=` est gardé jusqu’au lendemain, pour ne rien
  redemander le même jour. Si ces mots entrent dans la liste, ils y restent.
- **Relecture.** Ce qui est gardé repasse par les contrôles d’une réponse de l’extension (`readResults`). Seuls les magasins
  encore choisis sont montrés.
- **Oubli.** À l’ouverture du site, les recherches qui ne sont ni dans la liste ni du jour sont effacées, puis les prix qui ne sont dans
  aucune liste. Jusque-là, « Rétablir » les retrouve.
- **C’est une copie.** Refusée ou effacée par le navigateur, elle manque sans bloquer : les prix sont à chercher de nouveau.
  Son format peut changer sans conversion, en repartant de zéro.

**Vers un cache partagé.** Aucun serveur ne garde de prix aujourd’hui. Pour qu’un cache côté serveur puisse un jour compléter
celui de l’appareil sans refaire le site :

- le site ne connaît que « garder ce que des magasins viennent de montrer » et « retrouver une recherche pour ces magasins »
  (`public/app/kept-results.js`), et attend la réponse sans la supposer locale ;
- les entrées ne disent rien du visiteur : ni article, ni liste, ni adresse cherchée, ni distance. Les envoyer dirait pourtant
  ce qu’il cherche et où : ce sera à décider avec le serveur ;
- un prix a son produit, son magasin et sa date : un serveur peut en garder plusieurs dates par produit, et former un
  historique, là où l’appareil garde la dernière. La date est celle de l’appareil : un serveur devra la vérifier ;
- ce qui revient d’un cache est contrôlé comme une réponse de l’extension, d’où qu’il vienne.

## Étapes et mode manuel

Ce qui suit vaut aussi pour la [recherche de magasins](store-selection.md) et demande une extension dont la réponse au `ping`
contient `guidance: { version: 1, modes: ['auto', 'manual'] }`. Avec une autre, le site n’envoie rien de plus et n’affiche ni
étape ni choix. Les règles sont dans `public/app/steps.js`, l’affichage dans `public/app/steps-view.js`.

- **Choix.** Dans « Magasins », sous « Plus d’options » : « L’extension agit seule » ou « J’agis moi-même, elle me dit quoi
  faire ». Il est gardé sur l’appareil (`price-checker.guidance`). La demande porte `guidance: 'auto' | 'manual'`, relu à
  chaque magasin, sauf quand plusieurs enseignes sont cherchées en même temps : un changement vaut alors pour la recherche suivante. En automatique, une étape bloquée devient manuelle d’elle-même : c’est l’extension qui en décide.
- **Étape.** `pc-ext/step` porte `seq` (croissant), `state`, `text` (200 caractères au plus) et, en attente, `why`. Une étape
  mal formée, déjà reçue ou sans lettre ni chiffre visible est ignorée. Un `why` inconnu est retiré, pour ne pas cacher ce qui
  est demandé.
- **`running`.** Une ligne de texte, qui n’est pas lue à voix haute : dans la barre du bas de la liste, sous « Magasin 1 sur
  3 », ou au-dessus des enseignes dans « Magasins ». Un texte plus long est en entier dans le détail.
- **`waiting`.** Un encadré « … : à vous d’agir », amené en vue et annoncé une fois. « Ouvrir l’onglet du magasin » envoie
  `pc-app/show-tab` avec l’identifiant de la demande. L’autre bouton envoie `cancel`, attend que l’extension confirme
  (3 secondes au plus), puis passe au suivant : « Continuer sans ce magasin ». Quand plusieurs enseignes attendent le visiteur, une
  seule est montrée à la fois, dans l’ordre où elles l’ont demandé : c’est aussi celui où l’extension amène leurs onglets devant. Pendant 0,7 seconde après le passage de l’une à l’autre, les
  boutons ne font rien, et ils perdent le focus : l’appui était pour la précédente. S’il n’y a qu’un magasin à chercher, il dit
  « Arrêter » et arrête la recherche. Quand la liste n’est pas à l’écran, la vue affichée le dit au-dessus de ses actions, avec
  « Voir quoi faire », qui mène à l’encadré (`public/app/app.js`).
- **Boutons qui disparaissent.** Le focus va au titre de l’écran, ou à l’état de la recherche dans « Magasins » : un second appui sur Entrée ne déclenche
  rien. Un second toucher au même endroit est ignoré pendant une demi-seconde.
- **Page quittée.** Quitter ou recharger la page annule la demande.
- **Délai.** Il est suspendu pendant une attente, bornée à 11 minutes par étape côté site, 10 côté extension. Il repart en
  entier quand l’extension reprend, et à chaque étape qui dit autre chose quand toutes les pages de résultats sont demandées.
- **Fins possibles.** `cancelled` (« Arrêter », ici ou dans l’onglet du magasin) et `extension_stopped` arrêtent toute
  la recherche de la liste ; `busy`, celle de l’enseigne concernée. Toute autre fin ne concerne que son magasin : la recherche passe au suivant. `unreadable` vient du
  site : le magasin a montré des produits, mais aucun d’utilisable. Ce n’est pas « Rien trouvé » : rien n’est gardé, ses autres
  recherches continuent, et celle-là peut être refaite le jour même. Une telle réponse gardée par une version précédente ne
  compte pas. Chaque raison connue a sa phrase (`searchError`, `locatorError`) et son libellé dans le détail (`stopLabel`) ; une
  raison inconnue donne une phrase générale.
- **Détail.** « Détail de la recherche » garde les étapes de la dernière recherche, repliées, avec leur heure ; « Copier »
  donne le même texte. À plusieurs enseignes, chaque ligne commence par la sienne, et les pages lues tiennent sur une seule. Il contient la version de l’extension, l’enseigne et le mode, jamais le nom ni l’adresse du magasin. Le
  texte des étapes vient de l’extension, qui n’y met pas d’adresse. Après une recherche de prix, il compte aussi les
  [fiches Open Food Facts](open-food-facts.md) trouvées.

## Produits gardés

Décision du 22 décembre 2026 : les prix sont lus **uniquement pendant une recherche**. La page de résultats d’un magasin donne à
la fois les produits disponibles et leurs prix ; rien d’autre ne contacte un magasin. Un prix compte sans limite d’âge ; une
couleur et un texte disent son ancienneté : aujourd’hui, 7 jours au plus, 30 jours au plus, au-delà
(`public/app/freshness.js`).

Un produit gardé pour un article, choisi par le visiteur ou proposé par le site, garde les prix vus pour lui, avec leur
magasin, leur mode, leur destination de livraison, la réserve sur le mode chez Intermarché, l’adresse de sa page et leur date
(`public/app/selection.js`). Quand une recherche suivante le retrouve, son prix et sa date sont renouvelés sans demande
supplémentaire. Limites : 50 produits par article, un prix par magasin.

Décision du 28 décembre 2026 : **l’EAN est la clé de tous les produits.** Il passe avant le numéro propre au magasin (Auchan),
qui ne sert que tant que l’EAN n’est pas connu. La même mayonnaise est donc un seul produit chez Auchan et ailleurs dès que
l’extension donne son EAN. Les EAN à usage interne (préfixes 02, 04 et 2) ne valent que chez l’enseigne qui les donne ; comme
un même numéro peut y désigner deux produits dans deux magasins, il faut alors aussi le même nom, à la casse, à la ponctuation
et à l’espace de « 1 kg » près, la même marque (casse et accents n’y comptent pas) et le même contenu : « 1 kg » vaut « 1 000
g », pas « 500 g », et « 4 x 125 g » n’est pas « 2 x 250 g », même à « environ » près (`keyOf`), à l’écran comme pour
renouveler un prix. Les accents comptent : « pâté » n’est pas « pâte ». Dans le doute (marque, contenu, « environ » ou accents
écrits d’un seul côté), les deux restent séparés, et un prix déjà gardé ne change pas. Un magasin qui montre ce numéro pour un
autre produit ne vend pas le produit gardé : un prix gardé pour lui dans ce magasin devient « indisponible », dès que
l’appareil relit ses résultats. Seul compte ce que ce magasin a montré de sûr en dernier sous ce numéro, pour la même
destination, quel que soit l’ordre de lecture (`correct`). Une offre plus ancienne du numéro, pour un produit qui est sûrement
un autre et qui n’a pas été remontré depuis, n’est plus montrée, proposée ni gardée en cochant, même si c’est un autre article
qui a montré le nouveau (`superseded`). Un article ne garde qu’un des deux produits. Les « EAN possibles », le nom et le prix
ne rapprochent jamais deux produits.

Un EAN peut arriver après le choix : l’extension le retient quand la fiche du produit est ouverte. Le produit passe alors sous
son EAN (`recode`) et garde le numéro de l’enseigne dans `numbers` ; il reste choisi, avec ses prix, son contenu saisi et sa
coche dans les courses. S’il existait déjà sous cet EAN, les deux n’en font plus qu’un. Un magasin qui ne montre que son numéro
est reconnu grâce à `numbers` (`withCodes`). Une seule table (`codeLinks`), faite de tout ce qui est gardé sur l’appareil, dit
quel EAN va avec quel numéro. En cas de doute, elle ne dit rien et un numéro sans EAN reste seul : deux EAN pour un numéro, ou un
EAN pour deux numéros d’une même enseigne. Une ancienne version du site lit ces produits, mais oublie leurs numéros.
