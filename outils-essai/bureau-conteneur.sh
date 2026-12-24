#!/bin/bash
# Ouvre le bureau dans un conteneur d'essai, sans ecran, et l'observe.
#   bureau-conteneur.sh <conteneur demarre> ouvrir
#   bureau-conteneur.sh <conteneur> js '<code>'        (Shell.Eval, mode non protege)
#   bureau-conteneur.sh <conteneur> image <sortie.png>
# Essais seulement : --unsafe-mode n'est jamais dans la session installee.
# Tout passe par des fichiers : systemd-run remplace lui-meme les $variables.
C=$1; A=$2; shift 2
H=/var/lib/machines/$C/home/essai
U=$(sudo systemd-run -q -M "$C" --pipe --wait id -u essai | tr -d '\r\n')
user() { sudo systemd-run -q -M "$C" --pipe --wait --uid=essai -E HOME=/home/essai -E XDG_RUNTIME_DIR=/run/user/$U -E DBUS_SESSION_BUS_ADDRESS=unix:path=/run/user/$U/bus-essai "$@"; }
case $A in
ouvrir)
    sudo tee "$H/ouvrir.sh" > /dev/null <<'FIN'
export XDG_RUNTIME_DIR=/run/user/$(id -u); cd
dbus-daemon --session --address=unix:path=$XDG_RUNTIME_DIR/bus-essai --fork --nopidfile
export DBUS_SESSION_BUS_ADDRESS=unix:path=$XDG_RUNTIME_DIR/bus-essai
sed -n '/^env_moteur()/,/^}/p' /usr/libexec/linux-mobile-shell-3-lancer > moteur.sh; . ./moteur.sh
m=$(/usr/libexec/linux-mobile-shell-3-lancer --detecter 2>/dev/null); m=${m#*|}; env_moteur "$m"
export XDG_CURRENT_DESKTOP=LinuxMobileShell3:GNOME XDG_SESSION_TYPE=wayland XDG_SESSION_CLASS=user
echo "moteur : $m" > bureau.log
exec $m/bin/gnome-shell --headless --no-x11 --unsafe-mode --mode=linux-mobile-shell-3 --virtual-monitor ${TAILLE:-720x1440} >> bureau.log 2>&1
FIN
    sudo chmod a+rx "$H"
    # Sans terminal, logind classe la session « background » et refuse de la deverrouiller.
    printf '%s\n' '@include common-account' 'session required pam_unix.so' 'session required pam_systemd.so class=user type=wayland' |
        sudo tee "/var/lib/machines/$C/etc/pam.d/bureau-essai" > /dev/null
    sudo systemd-run -q -M "$C" --unit bureau-essai -p PAMName=bureau-essai -p User=essai -E LANG=C.UTF-8 -E TAILLE=${TAILLE:-720x1440} -E LMS3_VERROU=${VERROU:-0} bash /home/essai/ouvrir.sh ;;
fermer) sudo systemd-run -q -M "$C" --pipe --wait sh -c 'systemctl stop bureau-essai; systemctl reset-failed bureau-essai; pkill -u essai; true' 2>/dev/null ;;
user) sudo tee "$H/cmd.sh" >/dev/null; user sh /home/essai/cmd.sh ;;
js) user gdbus call --session -d org.gnome.Shell -o /org/gnome/Shell -m org.gnome.Shell.Eval "${1//\$/\$\$}" ;;
image)
    user gdbus call --session -d org.gnome.Shell.Screenshot -o /org/gnome/Shell/Screenshot -m org.gnome.Shell.Screenshot.Screenshot false false /home/essai/vue.png >&2
    sudo cp "$H/vue.png" "$1"; sudo chmod a+r "$1" ;;
esac
