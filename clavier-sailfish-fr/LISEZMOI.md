# Clavier visuel français façon Sailfish OS — Librem 5 (phosh-osk-stub 0.34)

## Ce qui est installé sur le téléphone (18/12/2026)
- `~/clavier-sailfish-fr.sh` : script `installer | retirer [--a-sec] | etat` (sans sudo).
- `~/.local/share/clavier-sailfish-fr/layouts/fr.json` : disposition (remplace la disposition « Français » intégrée).
- `~/.local/share/clavier-sailfish-fr/stylesheet/adwaita-dark.css` : apparence (importe le common.css d'origine puis le surcharge).
- `~/.local/share/applications/sm.puri.OSK0.desktop` : copie du lanceur système avec
  `G_RESOURCE_OVERLAYS=…` → repris par gnome-session au prochain démarrage de session.
- Remplacement à chaud fait une seule fois : le clavier affiché tourne dans l'unité transitoire
  `clavier-sailfish-fr-osk.service` (l'ancienne unité `clavier-terminal-fr-osk-origine.service` a été arrêtée ;
  l'instance de gnome-session, PID 1538, n'a pas été touchée).

## Disposition (4 rangées par niveau, maximum supporté)
- Lettres : `a z e r t y u i o p` / `q s d f g h j k l m` / `⇧ w x c v b n ' ⌫` / `123 🌐 , espace . ↵`
  (⇧, ⌫, 123, 🌐 et ↵ sont ajoutés par le programme, comme dans la disposition d'origine).
- Appui long : à â æ ä, é è ê ë, î ï, ô œ ö, ù û ü, ç, ÿ, ñ ; `'` → ’ « » " ‘ ; `,` → ; : ; `.` → ? ! … @ -
- Maj : majuscules et accents majuscules (un appui = une lettre, appui long sur ⇧ = verrouillage).
- 123 : `1…0` / `@ # € & - + ( ) / *` / `" : ; ! ? ' %` ; appui long : ¹ ² ³ ½ °, $ £ ¥, _ – —, ±, \ , « » “ ”, ¡ ¿, ‰
- ={< : `~ ` | · √ π ÷ × { }` / `[ ] < > = % ^ _ \ §` / `£ $ ¥ ° © ® ™` / `« espace »`

## Apparence
Fond sombre (rgba(10,12,16,0.88)), touches sans fond ni bordure, texte blanc Cantarell Light 22 px,
touches spéciales grisées, Entrée et Maj/123 actifs en bleu Sailfish `#00a6e0`, touche appuyée surlignée en bleu,
bulle d'appui long sombre bordée de bleu. Petit indice d'accent discret en haut à droite des touches (dessiné par le programme).

## Vérifications faites
- Test isolé avant installation : phoc headless + phosh `--unlocked` + clavier dans une session D-Bus privée et une copie
  des réglages dconf (`test-headless.sh`, champ de saisie `champ.py`) : pas de plantage, captures dans `captures/`.
- Après installation : unité active, journal : « Mapped file … fr.json / adwaita-dark.css as a resource overlay », pas d'erreur.
- `retirer --a-sec` vérifié (affichage seulement).

## Captures
- `captures/avant-original-headless.png` : clavier d'origine.
- `captures/apres-fichiers-installes-headless.png` : avec les fichiers installés.
- `captures/apres-headless-maj.png`, `apres-headless-sym1.png`, `apres-headless-sym2.png` : contenu des niveaux Maj, 123, ={<
  (pour ces trois-là, le niveau est affiché à la place du niveau normal : les libellés des touches 123/⇧ ne sont donc pas ceux du vrai niveau).
- Pas de capture sur l'écran réel : l'écran était éteint/verrouillé (la capture de phosh est refusée).

## Retour arrière
    bash ~/clavier-sailfish-fr.sh retirer --a-sec   # montre ce qui serait fait
    bash ~/clavier-sailfish-fr.sh retirer           # supprime le lanceur, relance le clavier d'origine (un remplacement), supprime les fichiers

## Limites
- La disposition remplace « Français » (fr) ; les autres langues et la disposition Terminal restent d'origine.
- Indices d'accent : toujours dessinés par le programme (rendus discrets, pas supprimables par CSS).
- Pas de loupe au-dessus de la touche appuyée comme sous Sailfish (non prévu par phosh-osk-stub) : surlignage bleu à la place.
- La touche 🌐 (menu des dispositions) reste : elle est ajoutée par le programme.
- Si l'unité transitoire s'arrête (plantage), elle n'est pas relancée ; le clavier de gnome-session (sans surcharge) reste
  en mémoire mais ne reprend probablement pas la main tout seul (non testé). Au prochain démarrage de session, c'est le lanceur personnel qui s'applique.
