# Nouveautés pour les utilisateurs

Le changelog est la page [Nouveautés](../public/nouveautes.html), liée dans le footer.
Le maintenir dans la même PR que chaque ajout, modification ou correction visible
par l’utilisateur. Une évolution purement interne ne crée pas d’entrée : sa PR suffit.

- Écrire en français, du point de vue de l’utilisateur : ce qu’il peut faire ou ce
  qui fonctionne mieux. Pas de noms de fichiers, de commits ou de jargon technique.
- Une phrase par changement, regrouper les détails d’une même fonctionnalité.
  Viser une à trois puces courtes par mise à jour.
- Placer les dernières nouveautés en premier, sous leur date. Compléter la section
  du jour si elle existe. Conserver les entrées précédentes.
- Décrire uniquement ce que cette révision contient. Ne pas annoncer une fonction
  en préparation ni masquer une limite importante du PoC.
- Ne pas recopier le numéro de version dans le changelog : le footer est généré
  depuis les tags. Les dates permettent de conserver un texte stable avant fusion.

La revue de PR vérifie la pertinence et la concision du texte. Un contrôle automatique
ne peut pas déterminer si un changement est réellement visible ; ne pas exiger une
puce artificielle pour faire passer la CI.
