---
name: comparer-les-prix
quand: "le plus cher", "le moins cher", "combien coûte", "budget", "prix", "moins de X €" à propos des cadeaux de quelqu'un
---
1. Si le message contient « [Données lues par le serveur » avec les cadeaux de la personne, utilise-les : ils sont déjà triés par le serveur et les pages des liens ont déjà été lues. Sinon appelle member_gifts avec member=<numéro Mn>, read_links=true et sort="price_desc" (ou "price_asc" pour le moins cher).
2. Pour les cadeaux dont le prix est « inconnu », fais un web_search avec le nom du cadeau et le site du lien (une seule recherche par cadeau important, pas plus de deux au total).
3. Réponds avec le classement : nom du cadeau, prix, d'où vient le prix (page lue le …, prix écrit dans le cadeau, ou recherche web) et le lien. Dis clairement quels cadeaux n'ont pas de prix connu, et que le résultat est incomplet si le serveur l'indique.
4. Ne devine jamais un prix : « le plus cher » ne vaut que parmi les prix connus, dis-le.
