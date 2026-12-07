---
name: ou-acheter
quand: prix, disponibilité, boutique ou alternatives pour UN cadeau précis
---
1. Si le cadeau est marqué #N dans les données, appelle read_gift_link avec son numéro et réponds avec ce que dit la page (prix, disponibilité, date de relevé).
2. Si le résultat dit que la page est illisible, ou si le cadeau n'a pas de lien, fais un web_search avec le nom du cadeau (et le site du lien s'il existe).
3. Cite les liens trouvés, n'invente jamais un prix ni une adresse, et précise que les prix changent.
