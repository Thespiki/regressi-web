# Mise en ligne sur pointage.tmwebsites.fr

> **À ne faire qu'après la réponse de l'auteur de Regressi**, qui décide du nom et de la licence.
> Tant qu'on n'a pas sa réponse, rien n'est publié.

Architecture (tout est gratuit dans les limites indiquées) :

| Élément | Service | Rôle |
|---|---|---|
| Code source | GitHub | Chaque `git push` met le site à jour automatiquement |
| Site | Cloudflare Pages | Hébergement mondial, HTTPS, bande passante illimitée |
| `/api/rapport` | Pages Function | Reçoit les bugs et suggestions et les met en attente (KV) |
| Envoi quotidien | Worker planifié (cron) | Envoie **un seul mail par jour** à contactpointage@tmwebsites.fr avec tous les rapports en pièces jointes |
| Mails | Resend | Envoi des mails (3 000/mois, 100/jour gratuits) |
| Domaine | OVH (inchangé) | On ajoute seulement des enregistrements DNS ; l'adresse mail perso n'est pas touchée |

Une fois en place, le site tourne seul : pas de serveur à maintenir, pas de mise à jour système.
Après une première visite, il fonctionne **sans connexion** (salle de TP coupée d'Internet, ECE).

---

## 1. Comptes à créer (une seule fois)

1. **GitHub** : créer un dépôt (public pour l'open source, privé sinon) et y pousser le dossier `app/`.
   Le dossier `sources/` (exemples et binaires officiels de Regressi) **ne doit pas** y aller : il est hors de `app/`.
2. **Cloudflare** : créer un compte (gratuit). **Pas besoin de transférer le domaine** : il reste chez OVH.
3. **Resend** (resend.com) : créer un compte (gratuit).

Conseil pour la pérennité : ajouter une deuxième personne de confiance comme membre du compte Cloudflare
et collaborateur du dépôt GitHub, et activer le renouvellement automatique de tmwebsites.fr chez OVH.

## 2. Le site (Cloudflare Pages)

1. Cloudflare → *Workers & Pages* → *Create* → *Pages* → *Connect to Git* → choisir le dépôt.
2. Réglages de construction :
   - Framework preset : *None*
   - Build command : `npm run build`
   - Build output directory : `dist`
   - Root directory : `/` (ou `app` si le dépôt contient le dossier parent)
   - Variable d'environnement : `NODE_VERSION` = `22`
3. Déployer. Le site est alors visible sur `https://<nom-du-projet>.pages.dev`.

### Espace KV pour les rapports

Dans un terminal, dans le dossier `app` :

```powershell
npx wrangler login
```

```powershell
npx wrangler kv namespace create RAPPORTS
```

Recopier l'`id` affiché dans **les deux** fichiers :
- `wrangler.toml` (site + fonction `/api/rapport`)
- `cloudflare/rapports-quotidiens/wrangler.toml` (envoi quotidien)

puis pousser le code sur GitHub (le site se redéploie tout seul).

## 3. Le sous-domaine chez OVH

1. Cloudflare → projet Pages → *Custom domains* → *Set up a custom domain* → `pointage.tmwebsites.fr`.
   Cloudflare indique la cible à utiliser : `<nom-du-projet>.pages.dev`.
2. OVH → *Web Cloud* → *Noms de domaine* → `tmwebsites.fr` → *Zone DNS* → *Ajouter une entrée* :
   - Type : **CNAME**
   - Sous-domaine : `pointage`
   - Cible : `<nom-du-projet>.pages.dev.` (avec le point final)
3. Attendre la validation (quelques minutes à quelques heures). Cloudflare fournit le certificat HTTPS.

Les enregistrements MX et SPF existants de tmwebsites.fr (messagerie perso) ne sont pas modifiés.

## 4. L'envoi des mails (Resend)

On envoie depuis le sous-domaine `pointage.tmwebsites.fr` pour ne pas toucher à la réputation
de l'adresse perso.

1. Resend → *Domains* → *Add domain* → `pointage.tmwebsites.fr` (région : EU).
2. Resend affiche 3 ou 4 enregistrements (DKIM `resend._domainkey.pointage`, MX et TXT SPF sur `send.pointage`).
   Les ajouter **tels quels** dans la zone DNS OVH (type TXT ou MX, sous-domaine indiqué par Resend,
   sans répéter `.tmwebsites.fr`).
   Ils ne gênent pas le CNAME : ils portent sur des sous-noms différents.
3. Cliquer *Verify* dans Resend une fois les entrées actives.
4. Resend → *API Keys* → créer une clé avec le droit *Sending access* uniquement.

## 5. Le Worker d'envoi quotidien

Dans le dossier `app` :

```powershell
npx wrangler secret put RESEND_API_KEY -c cloudflare/rapports-quotidiens/wrangler.toml
```

(coller la clé Resend), puis :

```powershell
npx wrangler deploy -c cloudflare/rapports-quotidiens/wrangler.toml
```

- Heure d'envoi : `crons = ["0 17 * * *"]`, soit 17 h UTC (18 h l'hiver, 19 h l'été à Paris).
- Expéditeur et destinataire : variables `MAIL_DE` et `MAIL_A` du même fichier.
- S'il n'y a aucun rapport dans la journée, **aucun mail** n'est envoyé.
- Si l'envoi échoue (Resend indisponible…), les rapports restent en attente et repartent le lendemain.
  Ils sont effacés au bout de 30 jours au plus.
- Test immédiat : ouvrir `https://pointage-rapports-quotidiens.<compte>.workers.dev/envoyer?cle=<RESEND_API_KEY>`.

## 6. Vérifications après mise en ligne

1. Ouvrir `https://pointage.tmwebsites.fr` et charger un fichier `.rw3`.
2. *Aide → Signaler un bug / Suggérer* : envoyer un message de test, puis déclencher l'envoi (étape 5).
   Le mail arrive avec le message en `.txt` et les pièces jointes (fichier `.rw3`, image du graphe).
3. Couper le Wi-Fi, recharger la page : le logiciel doit s'ouvrir quand même.

## Protections en place

- Limite de 20 envois par jour et par connexion (l'adresse IP n'est pas conservée, seulement une empreinte du jour).
- Champ piège invisible contre les robots.
- Pièces jointes limitées à 3 par message, 1,5 Mo chacune, et aux types `.rw3 .png .jpg .txt .csv`.
- Sans réseau, le message est gardé dans le navigateur et renvoyé automatiquement plus tard.
- Si le service ne répond pas du tout (version hors ligne installée en local), le logiciel propose d'écrire
  directement à contactpointage@tmwebsites.fr.

## Mettre à jour le site

Pousser sur la branche principale du dépôt GitHub : Cloudflare reconstruit et publie en une à deux minutes.
Les utilisateurs reçoivent la nouvelle version à leur prochaine visite. En cas de problème, Cloudflare Pages
permet de revenir à un déploiement précédent en un clic (*Deployments → Rollback*).

## Coûts

Tout reste gratuit pour un usage scolaire :
- Pages : bande passante illimitée, 500 constructions par mois ;
- Workers et Functions : 100 000 requêtes par jour ;
- KV : 1 000 écritures par jour ;
- Resend : 100 mails par jour (on en envoie un).

Seul le domaine tmwebsites.fr (OVH) est payant, comme aujourd'hui.
