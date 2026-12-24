#!/bin/sh
# Range tous les fichiers du bureau dans un dossier, comme ils seront installes.
#   sh construire-arbre.sh <depot> <racine> [moteur...]
# Sert aux trois paquets : construire-deb.sh, construire-rpm.sh et construire-apk.sh.
# <moteur> : dossiers faits par construire-moteur.sh (linux-mobile-shell-3-43, linux-mobile-shell-3-48).
set -eu
SRC=$1; ROOT=$2; shift 2
EXT=$ROOT/usr/share/gnome-shell/extensions
mkdir -p "$EXT" "$ROOT/usr/share/glib-2.0/schemas" "$ROOT/opt" \
    "$ROOT/usr/libexec" "$ROOT/usr/share/applications" \
    "$ROOT/usr/share/gnome-session/sessions" "$ROOT/usr/share/wayland-sessions"

uuids=
for v in 43 48 49; do
    cible=$EXT/linux-mobile-shell-3-$v@alfly-alyx.github.io; mkdir -p "$cible"
    sh "$SRC/paquet/assembler-extension.sh" "$SRC" $v "$cible"
    uuids="$uuids${uuids:+, }'linux-mobile-shell-3-$v@alfly-alyx.github.io'"
done

for m in "$@"; do
    for l in modules recommande; do
        [ -s "$m/share/linux-mobile-shell-3/$l" ] || { echo "$m : liste $l absente, voir preparer-listes.sh" >&2; exit 1; }
    done
    cp -a "$m" "$ROOT/opt/"
done

install -m 755 "$SRC/paquet/linux-mobile-shell-3-lancer" "$ROOT/usr/libexec/linux-mobile-shell-3-lancer"
install -D -m 755 "$SRC/paquet/ecran-eteindre" "$ROOT/usr/bin/ecran-eteindre"
# Appli Environnement (24/12/2026) : reglages du dock, de la recherche, de l'ecran Eteindre.
install -D -m 755 "$SRC/paquet/linux-mobile-shell-3-environnement" "$ROOT/usr/bin/linux-mobile-shell-3-environnement"
install -D -m 644 "$SRC/paquet/io.github.alfly_alyx.LinuxMobileShell3.Environnement.desktop" "$ROOT/usr/share/applications/io.github.alfly_alyx.LinuxMobileShell3.Environnement.desktop"
for f in "$SRC"/paquet/apercus/eteindre-*.png; do
    install -D -m 644 "$f" "$ROOT/usr/share/linux-mobile-shell-3/apercus/${f##*/}"
done
install -D -m 644 "$SRC/paquet/linux-mobile-shell-3.json" "$ROOT/usr/share/gnome-shell/modes/linux-mobile-shell-3.json"
install -D -m 644 "$SRC/paquet/gdm-verrou.conf" "$ROOT/usr/share/linux-mobile-shell-3/gdm-verrou.conf"
install -D -m 644 "$SRC/paquet/linux-mobile-shell-3-verrou.service" "$ROOT/usr/lib/systemd/system/linux-mobile-shell-3-verrou.service"

install -D -m 644 "$SRC/work-43/fond-maquette-bleu.png" \
    "$ROOT/usr/share/backgrounds/linux-mobile-shell-3/fond-maquette-bleu.png"

# Reglages limites a NOTRE session (suffixe :LinuxMobileShell3) : Phosh et un
# GNOME ordinaire gardent les leurs.
OVR=$ROOT/usr/share/glib-2.0/schemas/90_linux-mobile-shell-3.gschema.override
cat > "$OVR" <<FIN
[org.gnome.shell:LinuxMobileShell3]
enabled-extensions=[$uuids]

[org.gnome.mutter:LinuxMobileShell3]
dynamic-workspaces=false
experimental-features=['scale-monitor-framebuffer']

[org.gnome.desktop.wm.preferences:LinuxMobileShell3]
num-workspaces=1

[org.gnome.desktop.background:LinuxMobileShell3]
picture-uri='file:///usr/share/backgrounds/linux-mobile-shell-3/fond-maquette-bleu.png'
picture-uri-dark='file:///usr/share/backgrounds/linux-mobile-shell-3/fond-maquette-bleu.png'
picture-options='zoom'

[org.gnome.settings-daemon.plugins.power:LinuxMobileShell3]
power-button-action='nothing'
sleep-inactive-ac-type='nothing'
sleep-inactive-battery-type='nothing'
FIN
# Les moteurs lisent d'abord leurs propres schemas.
for m in "$ROOT"/opt/linux-mobile-shell-3-*/share/glib-2.0/schemas; do
    [ -d "$m" ] || continue
    cp "$OVR" "$m/"; glib-compile-schemas "$m"
done

cat > "$ROOT/usr/share/applications/io.github.alfly_alyx.LinuxMobileShell3.desktop" <<'FIN'
[Desktop Entry]
Type=Application
Name=Linux Mobile Shell 3
Exec=/usr/libexec/linux-mobile-shell-3-lancer
X-GNOME-Autostart-Phase=DisplayServer
X-GNOME-Provides=panel;windowmanager;
X-GNOME-Autostart-Notify=true
X-GNOME-AutoRestart=false
NoDisplay=true
FIN
# Un seul composant obligatoire : les services org.gnome.SettingsDaemon.* ont
# leur fichier dans /etc/xdg/autostart (OnlyShowIn=GNOME) et demarrent sans nous.
# Les exiger ferait echouer la session si une mise a jour en retirait un.
cat > "$ROOT/usr/share/gnome-session/sessions/linux-mobile-shell-3.session" <<FIN
[GNOME Session]
Name=Linux Mobile Shell 3
RequiredComponents=io.github.alfly_alyx.LinuxMobileShell3;
FIN
cat > "$ROOT/usr/share/wayland-sessions/linux-mobile-shell-3.desktop" <<'FIN'
[Desktop Entry]
Name=Linux Mobile Shell 3
Comment=GNOME Shell 3 for mobile ; Phosh reste disponible
Exec=/usr/libexec/linux-mobile-shell-3-lancer --ouvrir
TryExec=/usr/libexec/linux-mobile-shell-3-lancer
Type=Application
DesktopNames=LinuxMobileShell3;GNOME;
FIN
# A partir de GNOME 49, gnome-session ne demarre plus rien lui-meme : il faut des unites
# systemd. Les notres ne servent qu'a notre session ; celles de GNOME ne changent pas.
U=$ROOT/usr/lib/systemd/user
mkdir -p "$U/gnome-session@linux-mobile-shell-3.target.d"
{ echo '[Unit]'; echo 'Requires=io.github.alfly_alyx.LinuxMobileShell3.service'
  for s in A11ySettings Keyboard MediaKeys Power Rfkill Sharing Smartcard UsbProtection \
      Color Datetime Housekeeping PrintNotifications ScreensaverProxy Sound Wwan; do
      echo "Wants=org.gnome.SettingsDaemon.$s.target"
  done
  echo 'Wants=gcr-ssh-agent.socket user-dirs-update-gtk.service evolution-alarm-notify.service'
} > "$U/gnome-session@linux-mobile-shell-3.target.d/linux-mobile-shell-3.conf"
cat > "$U/io.github.alfly_alyx.LinuxMobileShell3.service" <<'FIN'
# Copie de org.gnome.Shell@wayland.service (GNOME 49) avec notre lanceur.
[Unit]
Description=Linux Mobile Shell 3
OnFailure=gnome-session-shutdown.target
OnFailureJobMode=replace-irreversibly
CollectMode=inactive-or-failed
RefuseManualStart=on
RefuseManualStop=on
After=gnome-session-manager.target
Requisite=gnome-session-initialized.target
PartOf=gnome-session-initialized.target
Before=gnome-session-initialized.target

[Service]
Slice=session.slice
Type=notify
# C'est gnome-shell, lance par le lanceur, qui annonce qu'il est pret.
NotifyAccess=all
ExecStart=/usr/libexec/linux-mobile-shell-3-lancer
ExecStopPost=-/bin/sh -c 'systemctl --user unset-environment GNOME_SETUP_DISPLAY WAYLAND_DISPLAY DISPLAY XAUTHORITY'
Restart=no
TimeoutStartSec=90
TimeoutStopSec=5
FIN
install -D -m 755 "$SRC/paquet/verrou.sh" "$ROOT/usr/libexec/linux-mobile-shell-3-verrou"
