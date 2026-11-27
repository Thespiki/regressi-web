# Regressi – version web

Regressi dans le navigateur : traitement de données expérimentales, modélisation, pointage vidéo.
Compatible avec les fichiers `.rw3` de Regressi, rien à installer. Tous les calculs se font sur
l'ordinateur de l'utilisateur, aucun fichier n'est envoyé sur un serveur. Après une première
visite, le site fonctionne sans connexion.

Pensé pour les postes verrouillés des lycées, les ordinateurs sans Windows (Mac, Linux,
Chromebook, tablette) et les épreuves d'ECE.

## Origine et licence

Regressi est un logiciel de **Jean-Michel Millet** ([regressi.fr](https://regressi.fr)).
Cette version web est un portage de son code (Delphi) en TypeScript, fait avec son accord
pour le nom, la reprise du code et la diffusion sous licence libre.

Copyright © Jean-Michel Millet (Regressi) et les contributeurs de la version web.

Ce programme est un logiciel libre : vous pouvez le redistribuer et le modifier selon les
termes de la **GNU General Public License** publiée par la Free Software Foundation, version 3
de la licence ou (à votre choix) toute version ultérieure. Il est distribué dans l'espoir qu'il
sera utile, mais **sans aucune garantie**. Voir le fichier [LICENSE](LICENSE).

L'aide en ligne (`public/aide`) et les documentations (`public/doc`) sont celles de Regressi.

## Développement

```powershell
npm install
```

```powershell
npm run dev
```

```powershell
npm test
```

```powershell
npm run build
```

- `src/core` : calculs (expressions, modélisation, fichiers `.rw3`, Fourier, statistiques,
  pointage), sans interface, testés par `tests/`.
- `src/app` : interface (Svelte 5).
- `functions/` et `cloudflare/` : réception des rapports de bugs et envoi quotidien par mail.
- `A-VERIFIER.md` : ce qui reste à vérifier ou n'est pas encore porté.
- `DEPLOIEMENT.md` : mise en ligne sur Cloudflare Pages.

Signaler un problème ou suggérer une amélioration : menu Aide > Signaler un bug / Suggérer.
