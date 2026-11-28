# Comparaison avec le Regressi d'origine

Le portage reproduit les algorithmes de Regressi lus dans ses sources. Les résultats ci-dessous
ont été relevés dans Regressi 64 bits (le 27/11/2026) et sont figés dans `tests/exemples.test.ts`.

## Vérifié et conforme

- **Magnum.rw3** : mêmes valeurs, mêmes écarts-types et mêmes incertitudes.
  - Regressi affichait l'intervalle de confiance à 95 % (± 0,36 mm/s), la version web
    l'incertitude-type (± 0,18 mm/s), qui en est la moitié.
  - C'est l'option « incertitude-type / 95 % » de la modélisation. Le réglage par défaut de
    Regressi (`AffIncertParam = iType`) est celui de la version web ; le Regressi de ce PC était
    réglé sur 95 %.
- **Modele-equa-diff.rw3** : V'0 = 776,8 V/s, L = 65,667 mH et C = 1,00331 µF, avec les mêmes
  incertitudes.
  - Corrigé : le nombre de sous-pas de Runge-Kutta suit la taille des tableaux de Regressi
    (2048), et non 1024.
- **PenduleTorsion.rw3** : mêmes valeurs, incertitudes et unités (µV, mV, s, rad).
- **Unités déduites des paramètres**, nommées comme dans Regressi :
  - H, F, N, J… sont reconnues d'après leurs dimensions ;
  - un argument de sin, cos ou tan est un angle (ω en rad.s⁻¹, φ en rad) ;
  - le préfixe s'applique aux unités composées déduites (mm/s).

## Écarts restants

- **Phase des sinusoïdes** (PenduleTorsion) :
  - Regressi affiche φ = −3,624 rad, la version web 2,660 rad, soit le même angle à 2π près.
  - Les sources de Regressi ramènent la phase dans ]−π ; π] (SetSinusoide puis Atan2), mais le
    programme ne l'a pas fait sur ce fichier. Je n'ai pas trouvé pourquoi.
- **parabole.rw3** :
  - Regressi affiche les incertitudes des paramètres sous la forme « ?? » ;
  - la version web les calcule (± 2,7 mm, ± 0,052 rad.s⁻¹, ± 24 mrad) ;
  - valeurs et écarts-types identiques.
- **y'' = −ω²·y** : l'unité déduite de ω est s⁻¹, que la table d'unités de Regressi nomme Hz ;
  non vérifié dans le programme.

## Fonctions

- **harm(x, n, m)** sur un signal qui ne contient qu'une période (harmonique.rw3) : à comparer
  point par point.
- **moyF / sommeF** : le spectre utilisé est celui de la fenêtre rectangulaire, sans complément
  par des zéros. Regressi prend le spectre de sa fenêtre Fourier, avec les options choisies par
  l'utilisateur.
- **peigne(t, Δt)** : Regressi ne l'accepte qu'en mode simulation ; la version web l'accepte
  partout, avec une tolérance d'un demi-pas de la première variable.
- **page(n)** : n'existe que dans le calcul entre pages (Pages > Nouvelle > Calculer page).
- **python(…) / pyparam(…)** : non disponibles, le navigateur ne dispose pas de Python.

## Affichage

- Graphe des paramètres : l'unité des paramètres affichée est « S.I. » (par exemple, ω0
  devrait être en 1/s).

## Pas encore porté

- **Préfixe SI** (fenêtre Grandeurs) : prise en compte des préfixes d'unité dans les calculs
  (uniteSIGlb : une colonne en mm est convertie en m avant calcul). Le réglage est lu et
  réenregistré dans le fichier, mais les calculs se font toujours sur les valeurs saisies.
- **Graphe** : Animation (en fonction du temps ou d'un paramètre), Lignes figées, Tableau
  des tangentes. Les vecteurs vitesse et accélération (menu Graphes) sont tracés par dérivées
  centrées, sans le réglage d'échelle ni le choix « un point sur N » de Regressi.
- **Sauvegarde automatique** : gardée dans le navigateur (et non dans un fichier
  Regressi.rw3 du répertoire temporaire) ; un très gros fichier peut dépasser la place
  disponible, il n'est alors pas sauvegardé.
- **Fenêtre > Cascade** : sans objet dans une page web, elle revient à « Maximisé ».

## Acquisition Arduino

- **Oscilloscope** (Web Serial, programme oscillo.ino) : protocole repris de arduinoOscillo.pas,
  testé sans carte (réception des lignes, conversion). À essayer avec une vraie carte Uno.
- **Wifi** : Regressi dialogue avec la carte en UDP ; un navigateur ne peut pas ouvrir de liaison
  UDP, ni appeler une adresse http:// locale depuis une page https://. Le menu l'explique et
  renvoie vers la liaison USB.
- **Interpolation sinc** de l'affichage de l'oscilloscope (option « sinc » de Regressi) : non portée.

## Pointage vidéo

- Lecture par le navigateur : MP4 (H.264) et WebM partout ; AVI, MOV d'anciens appareils ou
  codecs rares ne sont pas lus (Regressi passe par ffmpeg). Message invitant à convertir.
- Cadence lue pendant une courte lecture de la vidéo (requestVideoFrameCallback, absent de
  Firefox ancien) : à vérifier, et à corriger à la main pour les ralentis (case Images/s).
- Image par image : on se place au milieu de l'image k ; testé sur une vidéo générée
  (chute.mp4, 30 images/s). À essayer sur des vidéos de téléphone (cadence variable).
- Mesures automatiques : comparaison de blocs de luminance (cible contrastée, fond fixe) ;
  arrêt quand la cible est perdue. Pas de suivi par couleur comme dans Regressi.
- Chronophotographie : image PNG téléchargée (pixels qui diffèrent du fond).
- Non porté : zoom de la vue, correction de distorsion, plusieurs étalons, réglage
  luminosité/contraste.

## Image, éphémérides, aide

- **Image** (lecture d'intensité) : profil le long d'un segment, moyenne perpendiculaire à l'axe
  principal comme Regressi. Non porté : zoom de l'image, mesure d'angle, envoi vers Python.
- **Ephémérides IMCCE** : lecture des VOTable testée sur un fichier construit d'après le code de
  Regressi ; à vérifier sur un vrai fichier téléchargé depuis le serveur de l'IMCCE. Les
  colonnes de texte (nom de l'astre) ne sont pas gardées ; pas de graphe polaire.
- **Aide** : pages HTML de l'aide de Regressi telles quelles (elles décrivent la version
  Windows : certaines touches et boîtes de dialogue diffèrent).

## Formats vidéo

- Vidéos que le navigateur ne lit pas (AVI, WMV, FLV, MPG, HEVC sans décodeur…) : conversion
  automatique en MP4 H.264 par ffmpeg.wasm, sur l'ordinateur. Le moteur (~30 Mo) vient du CDN
  jsDelivr la première fois : il faut une connexion Internet pour la première conversion.
  Testé sur AVI (XviD), WMV, FLV, MPG, MKV et MOV HEVC générés ; à essayer sur de vraies vidéos
  de téléphone (ralentis 120/240 images/s, cadence variable) et sur de gros fichiers (mémoire).

## Pointage : guide, verrouillage, reprise

- Boutons ① Origine / ② Étalon / ③ Mesurer / ④ Traiter, avec ✓ quand l'étape est faite ; guide
  (« ? Guide ») affiché à la première ouverture. Pendant la mesure, le repère est verrouillé.
- Copier (tabulations, virgule décimale) et CSV (« ; »), testés en développement.
- Le travail est gardé dans le navigateur : document Regressi (localStorage) et vidéo de pointage
  (IndexedDB, jusqu'à 1,5 Go). Rechargement testé. « ↩ Regressi » cache le pointage sans le fermer.
- À vérifier : très grosses vidéos (quota du navigateur), navigation privée (rien n'est gardé).

## Interface (écrans étroits, tactile)

- Graphe : icônes seules sous 760 px de large (nom au survol), barre principale sous 700 px ;
  noms des ordonnées colorés ; ligne d'état (coordonnées, page) ; F9 et Alt+C.
- Tactile : appui long sur le graphe = menu du clic droit ; bornes de modélisation plus larges
  au doigt. À essayer sur une vraie tablette ou un Chromebook tactile.
- Fichier > Fermer (absent de Regressi) : retour à l'accueil, la reprise automatique est oubliée.
- Pointage : réglages avancés repliés, zoom molette / clic droit glissé, trajectoire, suppression
  d'une ligne, tableau en panneau sous 800 px. Le zoom au doigt (pincer) n'est pas géré.

## Fidélité de la conversion vidéo

- Dimensions impaires : bordure noire d'un pixel (à droite, en bas) au lieu d'étirer l'image.
- MP4 / MOV : l'instant réel de chaque image est lu dans le fichier (tables stts / ctts), ce qui
  gère la cadence variable des téléphones ; le temps d'une image est corrigé du ralenti si
  « Images/s » est modifié.
- Test de bout en bout : outils/fidelite-video.html (serveur de développement, bouton « Lancer »).
  Vidéo d'origine et convertie mesurées image par image : écart de position 0,001 à 0,003 pixel,
  écart de temps ≤ 0,33 ms. Le test détecte l'ancien étirement (0,43 pixel).
- Reste à essayer sur de vraies vidéos de téléphone à cadence variable.
