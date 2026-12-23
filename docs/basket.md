# Le panier

Un **article** du panier regroupe des références que le visiteur juge équivalentes. Il
naît de la sélection faite dans la recherche ; aucun rapprochement n’est automatique.

- **Ajouter.** « Ajouter au panier » crée un article ou complète un article existant.
  Le nom proposé est le texte cherché si les références cochées sont dans ses résultats,
  sinon le nom de la première. L’article qui contient déjà une des références, sinon
  celui qui porte ce nom, est présélectionné. La sélection est ensuite vidée ;
  « Annuler l’ajout » la rend et retire du panier ce qui vient d’y entrer.
- **Modifier.** Dans le chariot de l’accueil (`/#panier`), chaque case ouvre son article :
  nom, références avec leurs prix, retrait d’une référence, suppression de l’article.
  Retirer la dernière référence supprime l’article. La dernière suppression se rétablit,
  tant que la page reste ouverte.
- **Prix.** Le panier ne contacte jamais une enseigne. Il garde les prix lus pendant les
  recherches ; une recherche qui retrouve une de ses références renouvelle le prix. Un
  prix compte sans limite d’âge, sa couleur dit son ancienneté
  ([règles](product-search.md#références-cochées)). L’article indique les magasins
  choisis où aucune de ses références n’a été vue.

Une référence peut être dans deux articles : chacun garde la sienne.

## Données locales

`price-checker.basket` (`localStorage`) contient `{ v: 1, articles }`. Un article a un
identifiant aléatoire, un nom de 80 caractères au plus et une à 50 références, au format
de la sélection. Limite : 100 articles. Rien n’est envoyé au Worker.

- **Plusieurs onglets.** Chaque action relit le panier enregistré, s’y applique, puis
  l’écrit : un onglet n’écrase pas le travail d’un autre. Les onglets ouverts se mettent
  à jour.
- **Enregistrement refusé.** Le panier reste comme il était, et l’interface le dit.
- **Panier illisible** (format inconnu ou abîmé). Il est mis de côté sous
  `price-checker.basket.illisible` avant d’être remplacé. Un article illisible est écarté
  seul.

Les quantités et les totaux par magasin ne sont pas encore calculés.
