# Points à vérifier avec le Regressi d'origine

Le portage reproduit les algorithmes de Regressi lus dans ses sources. Les écarts ci-dessous
n'ont pas pu être tranchés sans faire tourner le programme d'origine sur les mêmes fichiers.

## Modélisation

- **Magnum.rw3** (deux modèles, OM et v, qui partagent les paramètres v0 et a0) :
  - les valeurs des paramètres diffèrent légèrement (v0 = 0,13420 ici, contre 0,13436 dans le fichier) ;
  - les incertitudes sont environ 4 à 5 fois plus petites que celles du fichier.
- **Modele-equa-diff.rw3** (modèle à équation différentielle) : les incertitudes sont environ
  3 fois plus petites que le STDEV enregistré dans le fichier.
- Pour les modèles algébriques, les incertitudes concordent avec les fichiers (qui stockent,
  selon le fichier, l'écart type ou sa valeur doublée).

## Fonctions

- **harm(x, n, m)** sur un signal qui ne contient qu'une période (harmonique.rw3) : à comparer
  point par point.
- **moyF / sommeF** : le spectre utilisé est celui de la fenêtre rectangulaire, sans
  complément par des zéros. Regressi prend le spectre de sa fenêtre Fourier, avec les options
  choisies par l'utilisateur ; les résultats peuvent donc différer si ces options ont été changées.
- **peigne(t, Δt)** : Regressi ne l'accepte qu'en mode simulation ; la version web l'accepte
  partout, avec une tolérance d'un demi-pas de la première variable.
- **page(n)** : n'existe que dans le calcul entre pages, qui n'est pas encore porté ; un message le signale.
- **python(…) / pyparam(…)** : non disponibles, le navigateur ne dispose pas de Python.

## Affichage

- Graphe des paramètres : l'unité des paramètres affichée est « S.I. » (par exemple, ω0
  devrait être en 1/s).
