# Linux Mobile Shell 3

**GNOME Shell 3 for mobile**: a portrait, touch-first phone interface for GNOME Shell mobile (43, 48 and 49).

*Version française plus bas : [Français](#français).*

Personal and **experimental** project. Independent: not affiliated with, nor endorsed by, the GNOME Foundation.

| Home | Menu of the top right icons | Quick settings and notifications |
|---|---|---|
| ![Home](captures/accueil.png) | ![Menu](captures/menu.png) | ![Quick settings](captures/volet.png) |

| App drawer (top) | Activities | French keyboard |
|---|---|---|
| ![Drawer](captures/tiroir.png) | ![Activities](captures/activites.png) | ![Keyboard](captures/clavier.png) |

| Lock screen | PIN entry | Power off |
|---|---|---|
| ![Lock screen](captures/verrouille.png) | ![PIN entry](captures/code.png) | ![Power off](captures/eteindre.png) |

| "Changer de bureau" (desktop switcher) | "Claviers" (keyboards) |
|---|---|
| ![Desktop switcher](captures/selecteur-bureau.png) | ![Keyboards app](captures/claviers.png) |

In landscape:

| Home | Quick settings |
|---|---|
| ![Home in landscape](captures/accueil-paysage.png) | ![Quick settings in landscape](captures/volet-paysage.png) |
| **Activities** | **Keyboard** |
| ![Activities in landscape](captures/activites-paysage.png) | ![Keyboard in landscape](captures/clavier-paysage.png) |
| **PIN entry**: the clock on the left, the keypad on the right | **Power off** |
| ![PIN entry in landscape](captures/code-paysage.png) | ![Power off in landscape](captures/eteindre-paysage.png) |

Screenshots taken on a Librem 5 (PureOS 11, GNOME Shell 43), 720 × 1440, with the wallpaper shipped in the package. The Wi-Fi network name is blurred. The interface itself is in French.

## What it changes

- **Home**: search bar at the top, vertical dock on the left, desktop icons and folders.
- **App drawer**: three columns, vertical scrolling, icons you can move, folders.
- **Activities**: one card per open application, with a cross to close it.
- **Top bar**: one panel for quick settings and notifications, pill tiles laid out like Phosh: two per row when the names do not fit three.
- **French keyboard**: ç key, lighter number and symbol pages.
- **Lock screen**: Phosh-like keypad, "abc" for a password with letters, same top bar as the home screen.
- **Power off screen**: four designs to choose from.
- **Environnement app** (in the drawer, with the settings): dock size, dock shown or hidden on the home screen, search bar shown or hidden and its height (preset or custom size), choice of the power off screen from pictures. Changes apply at once, without restarting.

## How it works

| Gesture or button | Result |
|---|---|
| Swipe up from the bottom edge | back to the home screen; the open app is minimized, not closed |
| Swipe from the right edge to the left | opens Activities |
| Swipe from the left edge to the right | shows the dock over an app or Activities; a touch elsewhere hides it |
| Tap the 9 dots of the dock | opens the drawer with all apps |
| Swipe down from the top edge | opens the panel: quick settings tiles, sliders, notifications |
| Long press on a quick settings tile | opens its page in Settings (Wi-Fi, Bluetooth...) |
| Tap the icons on the right of the top bar | small menu: settings, screenshot, lock, power off |
| Tap "Activités" in the top bar | opens Activities; a second tap goes back home |
| In Activities: tap a card / its cross / empty space | opens the app / closes it / back home |
| In the drawer: long press (0.45 s) on an icon, then drag | moves it; dropped on another icon, makes a folder |
| Long press on an app icon, "Ajouter au bureau" | adds it to the home screen |
| Long press on the power button | power off screen: restart, power off, cancel |

The search bar is the same on the home screen and in Activities: on the home screen it searches apps and content, in Activities the open apps. The drawer has its own search.

All settings of the **Environnement** app are small text files in `~/.config/linux-mobile-shell-3/`.

## Install

Download the packages for your device from the [releases](../../releases), then:

```sh
sudo apt-get install ./linux-mobile-shell-3_0.9.3_arm64.deb
```

On a Librem 5, Phosh starts by default and there is no session chooser. Install "Changer de bureau" (`selecteur-bureau_*_all.deb`, same release), then pick Linux Mobile Shell 3 in it. The app asks for a confirmation in its own window, with no password, then restarts the screen on the chosen desktop. Or:

```sh
sudo bascule-bureau choisir linux-mobile-shell-3 && sudo systemctl reboot
```

Back to Phosh at any time from the app, again without a password, or with `sudo bascule-bureau choisir phosh`. Without a password, the app can only switch the session open on the device to a desktop installed on the system.

- One `.deb` per architecture (arm64 for the Librem 5, amd64 for x86). It contains GNOME Shell 43 and 48 engines and keeps the one that runs on the system (PureOS 11 or PureOS 12 "Dawn").
- It adds a separate session, "Linux Mobile Shell 3": Phosh is neither replaced nor modified.
- It replaces the former package `gnome-mobile-photo` (versions 1.0 to 1.2.1): apt removes it during the install. Its settings are copied to `~/.config/linux-mobile-shell-3/` at the first start.

## Where it was tried

| System | GNOME Shell mobile | Package | Test |
|---|---|---|---|
| PureOS 11, Librem 5 | 43, shipped in the package | `.deb` arm64 | on the phone |
| PureOS 11 | 43, shipped in the package | `.deb` | x86 VM and fresh install |
| PureOS 12 "Dawn" | 48, shipped in the package | `.deb` | fresh install, x86 container |
| Debian 13 with greetd and Phosh (Mobian base) | 48, shipped in the package | `.deb` | fresh install, x86 container |
| Fedora 43 | 49, from the system | `.rpm` | x86 VM |
| postmarketOS v26.06 with systemd | 48, from the system | `.apk` | x86 VM |

On a real phone, only the Librem 5 was tried. Fedora needs its **mobile** GNOME Shell: regular GNOME 49 was not tried.

## Build the packages

```sh
# in a clean PureOS 11, then in a clean PureOS 12 (as root)
sh paquet/construire-moteur.sh 43 /fab
sh paquet/construire-moteur.sh 48 /fab
# both /opt/linux-mobile-shell-3-* folders together in PureOS 12
sh paquet/construire-deb.sh . 0.9.3 /opt/linux-mobile-shell-3-43 /opt/linux-mobile-shell-3-48

sh paquet/construire-rpm.sh . 0.9.3      # Fedora
sh paquet/construire-apk.sh . 0.9.3      # postmarketOS
```

- Sources are taken at fixed commits and checked against `paquet/sources.sha256`.
- `paquet/essai-neuf.sh` installs the `.deb` in a throwaway clean system and checks everything, up to the removal.

## Contents

- `work-43`: extension for GNOME 43. `work-49`: extension for GNOME 48 and 49 (`work-48-autonome` holds what changes for 48).
- `work-48`, `work-48-mobian`: older form for GNOME 48, files to lay over the [V-Shell](https://github.com/G-dH/vertical-workspaces) 51.0 extension. Not used by the packages.
- `claviers`: "Claviers" app 1.2.0, to change the on-screen keyboard and its style, under Phosh and Linux Mobile Shell 3 (MIT license, see its folder).
- `clavier-sailfish-fr`: Sailfish-like French keyboard for phosh-osk-stub.
- `selecteur-bureau`: "Changer de bureau" app 0.3.1, to switch from one desktop to another without a password.
- `paquet`: package building, launcher, session, locking, Environnement app and patches.
- `outils-essai`: watch and drive the desktop in a container.

## Known limits

- "Lock" needs GDM. Behind Phosh, `linux-mobile-shell-3-verrou.service` keeps it in the background.
- On Fedora and postmarketOS, locking was tried with GDM only.
- On Fedora, a moved icon sometimes goes back to its place.
- Right after a desktop switch, SD cards and USB keys are mounted automatically once the system's disk service answers. A network share stuck at session start can delay that (60 s seen on the Librem 5); the interface itself does not wait.

## License

**GPL-3.0**, see [LICENSE](LICENSE).

- Linux is the registered trademark of Linus Torvalds in the U.S. and other countries. GNOME is a trademark of the GNOME Foundation. This project is independent and is neither affiliated with nor endorsed by the GNOME Foundation.

- GNOME Shell is GPL-2.0 or later, and the GNOME project considers its extensions derivative works.
- `extension.js`, `prefs.js` and `metadata.json` in `work-48` and `work-48-mobian` come from [V-Shell](https://github.com/G-dH/vertical-workspaces), © GdH, GPL-3.0, and are modified.
- `paquet/correctifs/mutter-43-gamma-lut.patch` modifies [Mutter](https://gitlab.gnome.org/GNOME/mutter), GPL-2.0 or later. `shell-43-grand-ecran.patch` and `shell-48-sans-verrou.patch` modify [GNOME Shell](https://gitlab.gnome.org/GNOME/gnome-shell), GPL-2.0 or later.

---

## Français

**GNOME Shell 3 for mobile** : une interface de téléphone, en portrait et au doigt, pour **GNOME Shell mobile** (versions 43, 48 et 49).

Projet personnel et **expérimental**. Projet indépendant, ni affilié à la GNOME Foundation, ni soutenu par elle. Les captures, plus haut, ont été prises sur un Librem 5 (PureOS 11) ; le nom du réseau Wi-Fi y est flouté.

### Ce que ça change

- **Accueil** : recherche en haut, dock vertical à gauche, icônes et dossiers du bureau.
- **Tiroir** : trois colonnes, défilement vertical, icônes à déplacer et dossiers.
- **Activités** : une carte par application ouverte, avec une croix pour la fermer.
- **Barre du haut** : un seul volet pour les réglages et les notifications, tuiles arrondies rangées comme dans Phosh : deux par ligne quand les noms ne tiennent pas à trois.
- **Clavier français** : touche ç, pages de chiffres et de signes allégées.
- **Écran verrouillé** : pavé de chiffres façon Phosh, « abc » pour un mot de passe avec des lettres, même barre du haut que l'accueil.
- **Écran Éteindre** : quatre dessins au choix.
- **Appli Environnement** (dans le tiroir, avec les réglages) : taille du dock, dock visible ou caché sur l'accueil, barre de recherche affichée ou non et sa hauteur (taille proposée ou personnalisée), choix de l'écran Éteindre sur image. Les changements s'appliquent tout de suite, sans redémarrer.

### Fonctionnement

| Geste ou bouton | Résultat |
|---|---|
| Glisser du bord bas vers le haut | retour à l'accueil ; l'appli ouverte est réduite, pas fermée |
| Glisser du bord droit vers la gauche | ouvre Activités |
| Glisser du bord gauche vers la droite | montre le dock par-dessus l'appli ou Activités ; un toucher ailleurs le replie |
| Toucher les 9 points du dock | ouvre le tiroir de toutes les applis |
| Glisser du bord haut vers le bas | ouvre le volet : tuiles des réglages, curseurs, notifications |
| Appui long sur une tuile du volet | ouvre sa page dans les Paramètres (Wi-Fi, Bluetooth...) |
| Toucher les icônes à droite de la barre du haut | petit menu : paramètres, capture, verrouiller, éteindre |
| Toucher « Activités » dans la barre du haut | ouvre Activités ; un second toucher revient à l'accueil |
| Dans Activités : toucher une carte / sa croix / le vide | ouvre l'appli / la ferme / retour à l'accueil |
| Dans le tiroir : appui long (0,45 s) sur une icône, puis glisser | la déplace ; posée sur une autre icône, crée un dossier |
| Appui long sur une appli, « Ajouter au bureau » | la met sur l'accueil |
| Appui long sur le bouton marche | écran Éteindre : redémarrer, éteindre, annuler |

La barre de recherche est la même sur l'accueil et dans Activités : sur l'accueil elle cherche les applis et les contenus, dans Activités les applis ouvertes. Le tiroir a sa propre recherche.

Les réglages de l'appli **Environnement** sont de petits fichiers texte dans `~/.config/linux-mobile-shell-3/`.

### Installer

Téléchargez les paquets de votre appareil dans les [versions publiées](../../releases), puis :

```sh
sudo apt-get install ./linux-mobile-shell-3_0.9.3_arm64.deb
```

Sur un Librem 5, Phosh démarre par défaut et il n'y a pas d'écran de choix de session. Installez « Changer de bureau » (`selecteur-bureau_*_all.deb`, même version publiée), puis choisissez-y Linux Mobile Shell 3. L'appli demande une confirmation dans sa propre fenêtre, sans mot de passe, puis relance l'écran sur le bureau choisi. Ou :

```sh
sudo bascule-bureau choisir linux-mobile-shell-3 && sudo systemctl reboot
```

Retour à Phosh à tout moment depuis l'appli, là aussi sans mot de passe, ou avec `sudo bascule-bureau choisir phosh`. Sans mot de passe, l'appli peut seulement faire passer la session ouverte sur l'appareil à un bureau installé sur le système.

- Un `.deb` par architecture (arm64 pour le Librem 5, amd64 pour x86). Il contient les moteurs GNOME Shell 43 et 48 et garde celui qui tourne sur le système (PureOS 11 ou PureOS 12 « Dawn »).
- Il ajoute une session à part, « Linux Mobile Shell 3 » : Phosh n'est ni remplacé ni modifié.
- Il remplace l'ancien paquet `gnome-mobile-photo` (versions 1.0 à 1.2.1) : apt le retire pendant l'installation. Ses réglages sont copiés dans `~/.config/linux-mobile-shell-3/` au premier démarrage.

### Où ça a été essayé

Voir le tableau plus haut. Sur un téléphone réel, seul le Librem 5 a été essayé.

### Construire les paquets

Mêmes commandes que plus haut. `paquet/essai-neuf.sh` installe le `.deb` dans un système vierge jetable et vérifie tout, jusqu'à la désinstallation.

### Contenu

Voir la liste plus haut. La documentation des dossiers est en français.

### Limites connues

- « Verrouiller » demande GDM. Derrière Phosh, `linux-mobile-shell-3-verrou.service` le garde en arrière-plan.
- Sur Fedora et postmarketOS, le verrouillage a été essayé avec GDM seulement.
- Sur Fedora, une icône déplacée revient parfois à sa place.
- Juste après un changement de bureau, les cartes SD et clés USB se montent seules dès que le service de disques du système répond. Un partage réseau bloqué à l'ouverture de session peut retarder ce moment (60 s vu sur le Librem 5) ; l'interface, elle, ne l'attend pas.

### Licence

**GPL-3.0**, voir [LICENSE](LICENSE). Linux est une marque déposée de Linus Torvalds aux États-Unis et dans d'autres pays. GNOME est une marque de la GNOME Foundation ; ce projet est indépendant, ni affilié à la GNOME Foundation, ni soutenu par elle. GNOME Shell est sous GPL-2.0 ou ultérieure ; les fichiers repris de [V-Shell](https://github.com/G-dH/vertical-workspaces) (© GdH, GPL-3.0) et les correctifs de [Mutter](https://gitlab.gnome.org/GNOME/mutter) et de [GNOME Shell](https://gitlab.gnome.org/GNOME/gnome-shell) (GPL-2.0 ou ultérieure) sont modifiés, voir plus haut.
