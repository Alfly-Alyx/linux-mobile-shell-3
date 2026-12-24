#!/bin/bash
# Clavier visuel français façon Sailfish OS pour Librem 5 (Phosh, phosh-osk-stub 0.34)
# Usage : bash clavier-sailfish-fr.sh installer | retirer [--a-sec] | etat
# Agit uniquement dans le dossier personnel (aucun sudo).
#  - fichiers : ~/.local/share/clavier-sailfish-fr/{layouts/fr.json,stylesheet/adwaita-dark.css}
#  - persistance : copie de sm.puri.OSK0.desktop dans ~/.local/share/applications avec
#    G_RESOURCE_OVERLAYS (lue par gnome-session au prochain démarrage de session)
#  - immédiat : UN remplacement à chaud (unité systemd --user transitoire clavier-sailfish-fr-osk)
# Ne tue jamais l'instance lancée par gnome-session (2 relances en < 60 s fermeraient la session).
set -u
DOSSIER="$HOME/.local/share/clavier-sailfish-fr"
APPS="$HOME/.local/share/applications"
DESK="$APPS/sm.puri.OSK0.desktop"
BIN=/usr/bin/phosh-osk-stub
R=/sm/puri/phosh/osk-stub
OVERLAY="$R/layouts=$DOSSIER/layouts:$R/stylesheet=$DOSSIER/stylesheet"
UNITE=clavier-sailfish-fr-osk
MARQUE='X-Clavier-Sailfish-Fr=true'
ACTION="${1:-etat}"; ASEC="${2:-}"

pid_affiche() { busctl --user status sm.puri.OSK0 2>/dev/null | sed -n 's/^PID=//p'; }
unite_de() { local d; d=$(sed -n 's/^0:://p' "/proc/$1/cgroup" 2>/dev/null); echo "${d##*/}"; }
surcharge_de() { tr '\0' '\n' < "/proc/$1/environ" 2>/dev/null | sed -n 's/^G_RESOURCE_OVERLAYS=//p'; }

ecrire_fichiers() {
mkdir -p "$DOSSIER/layouts" "$DOSSIER/stylesheet"
cat > "$DOSSIER/layouts/fr.json" <<'FIN_JSON'
{
  "name": "Français (façon Sailfish)",
  "locale": "fr",
  "levels": [
    {
      "level": "",
      "mode": "default",
      "rows": [
        [["a", "à", "â", "æ", "ä"], ["z"], ["e", "é", "è", "ê", "ë"], ["r"], ["t"], ["y", "ÿ"], ["u", "ù", "û", "ü"], ["i", "î", "ï"], ["o", "ô", "œ", "ö"], ["p"]],
        [["q"], ["s"], ["d"], ["f"], ["g"], ["h"], ["j"], ["k"], ["l"], ["m"]],
        [["w"], ["x"], ["c", "ç"], ["v"], ["b"], ["n", "ñ"], ["'", "’", "«", "»", "\"", "‘"]],
        [[",", ";", ":"], [" "], [".", "?", "!", "…", "@", "-"]]
      ]
    },
    {
      "level": "shift",
      "mode": "latched",
      "rows": [
        [["A", "À", "Â", "Æ", "Ä"], ["Z"], ["E", "É", "È", "Ê", "Ë"], ["R"], ["T"], ["Y", "Ÿ"], ["U", "Ù", "Û", "Ü"], ["I", "Î", "Ï"], ["O", "Ô", "Œ", "Ö"], ["P"]],
        [["Q"], ["S"], ["D"], ["F"], ["G"], ["H"], ["J"], ["K"], ["L"], ["M"]],
        [["W"], ["X"], ["C", "Ç"], ["V"], ["B"], ["N", "Ñ"], ["'", "’", "«", "»", "\"", "‘"]],
        [[",", ";", ":"], [" "], [".", "?", "!", "…", "@", "-"]]
      ]
    },
    {
      "level": "opt",
      "mode": "locked",
      "rows": [
        [["1", "¹", "½", "¼"], ["2", "²"], ["3", "³", "¾"], ["4"], ["5"], ["6"], ["7"], ["8"], ["9"], ["0", "°"]],
        [["@"], ["#"], ["€", "$", "£", "¥"], ["&"], ["-", "_", "–", "—"], ["+", "±"], ["("], [")"], ["/", "\\"], ["*"]],
        [["\"", "«", "»", "“", "”"], [":"], [";"], ["!", "¡"], ["?", "¿"], ["'", "’"], ["%", "‰"]],
        [[",", ";"], [" "], [".", "…"]]
      ]
    },
    {
      "level": "opt+shift",
      "mode": "locked",
      "rows": [
        [["~"], ["`"], ["|"], ["·", "•"], ["√"], ["π", "Π"], ["÷"], ["×"], ["{"], ["}"]],
        [["["], ["]"], ["<", "≤", "‹"], [">", "≥", "›"], ["=", "≠", "≈"], ["%"], ["^"], ["_"], ["\\"], ["§", "¶"]],
        [["£"], ["$", "¢"], ["¥"], ["°"], ["©"], ["®"], ["™"]],
        [["«"], [" "], ["»"]]
      ]
    }
  ]
}
FIN_JSON
cat > "$DOSSIER/stylesheet/adwaita-dark.css" <<'FIN_CSS'
/* Apparence façon Sailfish OS pour phosh-osk-stub 0.34 (Librem 5)
 * Remplace resource:///sm/puri/phosh/osk-stub/stylesheet/adwaita-dark.css
 * common.css (d'origine) est importé, puis les règles ci-dessous le surchargent.
 * Classes utilisées par le programme : pos-key, .sys (effacement, menu),
 * .toggle (Maj, 123, ={<, ABC ; .pressed quand le niveau est actif), .return, .pressed */
@define-color pos_key_fg_color #ffffff;
@define-color pos_key_bg_color rgba(255, 255, 255, 0.06);
@define-color sf_accent #00a6e0;
@define-color sf_fond rgba(10, 12, 16, 0.88);

@import url("resource:///sm/puri/phosh/osk-stub/stylesheet/common.css");

/* fond du clavier : sombre, légèrement translucide */
pos-osk-widget {
  font-family: "Cantarell Light", cantarell, sans-serif;
  color: #ffffff;
  background-color: @sf_fond;
}

/* touches : texte seul, blanc, assez gros, sans fond ni bordure */
pos-key,
pos-key.sys,
pos-key.toggle,
pos-key.return {
  font-family: "Cantarell Light", cantarell, sans-serif;
  font-weight: 300;
  font-size: 22px;
  color: #ffffff;
  background: transparent;
  box-shadow: none;
  border: none;
  border-radius: 8px;
  margin: 1px;
}

/* indice d'appui long (petit caractère) : discret */
pos-key:disabled {
  color: alpha(#ffffff, 0.35);
}

/* touches spéciales : icône/libellé discret */
pos-key.sys,
pos-key.toggle {
  font-size: 16px;
  font-weight: normal;
  color: alpha(#ffffff, 0.65);
}

/* Entrée : couleur d'accent */
pos-key.return {
  color: @sf_accent;
}

/* touche appuyée */
pos-key.pressed,
pos-key.sys.pressed,
pos-key.return.pressed {
  background: alpha(@sf_accent, 0.35);
  color: #ffffff;
}

/* Maj / 123 actifs : texte et fond d'accent */
pos-key.toggle.pressed {
  background: alpha(@sf_accent, 0.22);
  color: @sf_accent;
}

/* bulle d'appui long (accents) */
pos-char-popup {
  color: #ffffff;
  background-color: transparent;
}
pos-char-popup grid {
  padding: 2px;
  background: rgba(10, 12, 16, 0.96);
  border: 2px solid @sf_accent;
  border-radius: 10px;
}
pos-char-popup button {
  font-family: "Cantarell Light", cantarell, sans-serif;
  font-size: 150%;
  color: #ffffff;
  background: transparent;
  border-radius: 8px;
}
pos-char-popup button:hover,
pos-char-popup button:active {
  background: @sf_accent;
  color: #ffffff;
}

/* barre de suggestions et barre de raccourcis dans le même esprit */
pos-completion-bar button {
  background: transparent;
  font-weight: normal;
  color: #ffffff;
}
pos-shortcuts-bar button,
pos-shortcuts-bar button:hover {
  background: transparent;
  color: alpha(#ffffff, 0.85);
}
pos-shortcuts-bar button:active,
pos-completion-bar button:active {
  background: alpha(@sf_accent, 0.35);
}
FIN_CSS
}

remplacer_a_chaud() { # $1 = valeur de G_RESOURCE_OVERLAYS (vide = clavier d'origine), $2 = nom d'unité
    local ancien_pid ancienne_unite np
    ancien_pid=$(pid_affiche); ancienne_unite=$(unite_de "$ancien_pid")
    if [ -n "$1" ]; then
        systemd-run --user --collect --unit="$2" -E "G_RESOURCE_OVERLAYS=$1" "$BIN" --allow-replacement --replace >/dev/null || return 1
    else
        systemd-run --user --collect --unit="$2" "$BIN" --allow-replacement --replace >/dev/null || return 1
    fi
    sleep 3
    np=$(pid_affiche)
    if [ -z "$np" ] || [ "$(unite_de "$np")" != "$2.service" ]; then
        echo "ATTENTION : la nouvelle instance n'a pas pris le relais (PID affiché : ${np:-aucun})."; return 1
    fi
    echo "Clavier affiché : PID $np (unité $2)."
    # l'ancienne instance n'est arrêtée que si c'est une unité transitoire créée par nos scripts
    case "$ancienne_unite" in
        clavier-*.service) [ "$ancienne_unite" != "$2.service" ] && systemctl --user stop "$ancienne_unite" && echo "Ancienne instance arrêtée ($ancienne_unite)." ;;
        *) echo "Ancienne instance (PID $ancien_pid, $ancienne_unite) laissée en place : gérée par gnome-session." ;;
    esac
    return 0
}

case "$ACTION" in
etat)
    P=$(pid_affiche)
    echo "Clavier affiché : PID ${P:-aucun}  unité/scope : $(unite_de "${P:-0}")"
    echo "Surcharge active : $(surcharge_de "${P:-0}")"
    echo "Instances : $(pgrep -u "$(id -u)" -x phosh-osk-stub | tr '\n' ' ')"
    [ -f "$DESK" ] && { echo "Lanceur personnel : $DESK"; grep -E '^Exec=|^X-Clavier' "$DESK"; } || echo "Pas de lanceur personnel (démarrage d'origine)."
    ls -lR "$DOSSIER" 2>/dev/null | grep -v '^total'
    ;;
installer)
    command -v systemd-run >/dev/null || { echo "ERREUR : systemd-run absent."; exit 1; }
    [ -x "$BIN" ] || { echo "ERREUR : $BIN absent."; exit 1; }
    "$BIN" --version 2>&1 | grep -q '0\.34' || echo "ATTENTION : version de phosh-osk-stub différente de 0.34 : $("$BIN" --version 2>&1)"
    ecrire_fichiers
    python3 -c "import json,sys; json.load(open(sys.argv[1]))" "$DOSSIER/layouts/fr.json" || { echo "ERREUR : JSON invalide."; exit 1; }
    mkdir -p "$APPS" "$DOSSIER/sauvegarde"
    if [ -f "$DESK" ] && ! grep -q "^$MARQUE" "$DESK"; then
        cp -p "$DESK" "$DOSSIER/sauvegarde/sm.puri.OSK0.desktop.$(date +%Y%m%d-%H%M%S)"
        echo "Lanceur existant sauvegardé dans $DOSSIER/sauvegarde/"
    fi
    sed -e "s|^Exec=.*|Exec=env G_RESOURCE_OVERLAYS=$OVERLAY $BIN --allow-replacement|" /usr/share/applications/sm.puri.OSK0.desktop > "$DESK"
    echo "$MARQUE" >> "$DESK"
    echo "Lanceur persistant écrit : $DESK"
    if [ "$(surcharge_de "$(pid_affiche)")" = "$OVERLAY" ]; then
        echo "Le clavier affiché utilise déjà la disposition Sailfish : pas de remplacement à chaud."
    else
        systemctl --user is-active -q "$UNITE" && { echo "ERREUR : l'unité $UNITE tourne déjà sans la surcharge ; voir « etat »."; exit 1; }
        remplacer_a_chaud "$OVERLAY" "$UNITE" || { echo "Lancez « bash $0 retirer » si le clavier ne s'affiche plus."; exit 1; }
    fi
    echo "OK : clavier français façon Sailfish installé."
    ;;
retirer)
    if [ "$ASEC" = "--a-sec" ]; then
        echo "[à sec] Rien n'est modifié. « retirer » ferait :"
        [ -f "$DESK" ] && grep -q "^$MARQUE" "$DESK" && echo "  - supprimer $DESK"
        ls "$DOSSIER"/sauvegarde/sm.puri.OSK0.desktop.* >/dev/null 2>&1 && echo "  - remettre le lanceur sauvegardé : $(ls -t "$DOSSIER"/sauvegarde/sm.puri.OSK0.desktop.* | head -n1)"
        P=$(pid_affiche)
        if [ -n "$(surcharge_de "${P:-0}")" ]; then
            echo "  - lancer le clavier d'origine (unité $UNITE-origine, --replace) à la place du PID $P ($(unite_de "$P"))"
            case "$(unite_de "$P")" in clavier-*.service) echo "  - puis arrêter $(unite_de "$P")";; esac
        else
            echo "  - pas de remplacement à chaud (le clavier affiché n'a pas de surcharge)"
        fi
        [ -d "$DOSSIER" ] && echo "  - supprimer $DOSSIER (fr.json, adwaita-dark.css)"
        exit 0
    fi
    if [ -f "$DESK" ] && grep -q "^$MARQUE" "$DESK"; then
        rm -f "$DESK"; echo "Retiré : $DESK"
        S=$(ls -t "$DOSSIER"/sauvegarde/sm.puri.OSK0.desktop.* 2>/dev/null | head -n1)
        [ -n "$S" ] && cp -p "$S" "$DESK" && echo "Lanceur précédent remis : $DESK"
    fi
    if [ -n "$(surcharge_de "$(pid_affiche)")" ]; then
        systemctl --user stop "$UNITE-origine" 2>/dev/null
        remplacer_a_chaud "" "$UNITE-origine"
    fi
    rm -rf "$DOSSIER"
    echo "OK : clavier d'origine rétabli."
    ;;
*) echo "Usage : bash $0 installer | retirer [--a-sec] | etat"; exit 1 ;;
esac
