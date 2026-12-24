# Sélecteur de bureau (« Changer de bureau »)

Logiciel indépendant des bureaux : il détecte les bureaux installés, les affiche en liste,
et en un toucher fait de celui choisi le bureau lancé par défaut. Aucun bureau
(GNOME Shell, Phosh, Plasma…) ne dépend de lui, et il ne dépend d'aucun d'eux
(seulement GTK 3, Python 3 et polkit).

## Fichiers
- `selecteur-bureau` : l'appli graphique (Python 3 + GTK 3). Toucher un bureau le rend par défaut ;
  l'interrupteur « Basculer tout de suite » (activé par défaut) relance l'écran aussitôt.
- `bascule-bureau` : la commande qui fait le travail (sh POSIX, marche aussi sous busybox).
  L'appli l'appelle via `pkexec` : un mot de passe est demandé une fois.
- `org.local.bascule-bureau.policy` : autorisation polkit.
- `selecteur-bureau.desktop` : entrée « Changer de bureau » dans le menu des applis.
- `selecteur-bureau_<version>_all.deb`, construit par `construire-deb.py` : `sudo apt install ./selecteur-bureau_0.2.1_all.deb`.
- `installer.sh` / `desinstaller.sh` : installation dans `/usr/local` (`sudo sh installer.sh`).

## Commande
```
bascule-bureau liste                          # bureaux installés
bascule-bureau actuel                         # bureau par défaut
sudo bascule-bureau choisir phosh --maintenant
sudo bascule-bureau retour --maintenant       # bureau précédent
bascule-bureau echec                          # dernier retour automatique
```

## Gestionnaires de connexion pris en charge
GDM et LightDM (via AccountsService), SDDM, tinydm, greetd avec connexion automatique.
Depuis la 0.2.0 : Phosh lancé directement par `phosh.service`, sans gestionnaire (cas du Librem 5).
Choisir un autre bureau ajoute `/etc/systemd/system/phosh.service.d/zz-bascule-bureau.conf` ;
choisir Phosh, ou désinstaller le paquet, supprime ce fichier. `phosh.service` lui-même n'est jamais
modifié. Les sessions X11 n'y sont pas proposées.

## Filet de sécurité
Avec `--maintenant` (ou l'interrupteur de l'appli), une surveillance vérifie pendant 90 s au plus que
le nouveau bureau s'ouvre et reste ouvert. Sinon, le bureau précédent est remis et l'écran relancé ;
l'appli affiche alors « ⚠ <bureau> n'a pas démarré… ».

Avec `phosh.service`, deux fermetures du bureau en moins d'une minute chacune ramènent aussi à Phosh.
Pendant un changement, le bouton d'alimentation est neutralisé : aucun bureau ne le gère à cet
instant, et un appui éteindrait le téléphone.

## Tests du 13/12/2026 (VM x86, version 0.1.0)
| VM | Gestionnaire | Bureaux listés | Essai |
|---|---|---|---|
| PureOS (fork 43) | GDM | GNOME Mobile, GNOME, GNOME Classique, Phosh, GNOME Xorg | GNOME Mobile → Phosh → retour OK ; appli et demande de mot de passe vérifiées par capture |
| Fedora 49 | GDM | GNOME (seul bureau installé) | bascule aller-retour OK |
| postmarketOS 48 | GDM | GNOME, GNOME Classique | GNOME → Classique (vérifié) → retour OK |
| Mobian 48 | GDM | GNOME Mobile, GNOME, Phosh | Phosh plantait (VM sans 3D) : retour automatique OK. Phosh réparé par `~/.phoshdebug` (`WLR_RENDERER=pixman`), puis aller-retour OK |

Captures : `capture-pureos.png` (appli), `capture-pureos-pkexec.png` (demande de mot de passe), `capture-fedora.png`.

## Tests du 19/12/2026 (version 0.2.0, VM PureOS ARM64, Phosh lancé par `phosh.service`)
- Phosh → maquette (`gnome-mobile-photo` essai15) : ouverte, stable plus de 3 min, bouton d'alimentation repris.
- Maquette → Phosh : OK. Maquette gardée après un redémarrage : OK.
- Bureau qui se ferme aussitôt : retour automatique à Phosh en moins de 30 s.
- Appli dans la maquette : liste, demande de mot de passe et annulation vues à l'écran ; bascule depuis
  l'appli vérifiée en la lançant en administrateur (le mot de passe n'a pas été tapé).
- Désinstallation pendant que la maquette est choisie : Phosh revient au redémarrage.
- Librem 5 (PureOS Crimson), installé avec apt : Phosh → maquette → Phosh, puis redémarrage sur la maquette et retour
  à Phosh, aucune relance ratée, bouton d'alimentation repris par chaque bureau. États lus à distance, sans photo de l'écran.
- VM PureOS x86 sous GDM, paquet installé avec apt : GNOME Mobile → Phosh → GNOME Mobile, chaque session stable plus de 2 min.

## Version 0.2.1 (19/12/2026)
Le réglage de `phosh.service` s'appelle maintenant `zz-bascule-bureau.conf`. Il est lu après `essai-maquette.conf`
(essai temporaire de la maquette, dans `/run`), qui faisait refuser le choix sur le Librem 5. La mise à jour renomme l'ancien réglage.
Essayé sur la VM PureOS ARM64 : mise à jour avec la maquette choisie (bureau conservé), choix de la maquette puis de Phosh
pendant un essai, désinstallation. Tout est passé.
