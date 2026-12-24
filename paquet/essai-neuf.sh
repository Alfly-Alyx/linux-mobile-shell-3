#!/bin/bash
# Essai d'installation sur un systeme vierge, demarre dans un conteneur jetable.
#   sh essai-neuf.sh <modele> <paquet.deb> <moteur attendu : 43|48> [telephone|greetd|gdm]
# <modele> : dossier de /var/lib/machines (PureOS 11 ou 12 minimal). « telephone » : Phosh
# demarre par phosh.service, sans ecran de connexion ; « greetd » : comme Mobian ; « gdm » : GDM normal.
# Le modele n'est jamais modifie. Resultat : une ligne par verification.
set -u
MOD=$1; DEB=$2; V=$3; CAS=${4:-telephone}; C=essai-$MOD; GARDE=phosh.service; [ "$CAS" != greetd ] || GARDE=greetd.service; R=/var/lib/machines/$C; ko=0
dit() { if [ "$1" = 0 ]; then echo "OK   $2"; else echo "KO   $2"; ko=$((ko+1)); fi; }
dans() { sudo systemd-run -q -M "$C" --pipe --wait -p TimeoutStopSec=5 "$@"; }
# « est-vrai » cote conteneur
vrai() { t=$1; shift; echo "$*" | dans sh -s >/dev/null 2>&1; dit $? "$t"; }
demarrer() {
    sudo systemd-run -q --unit "$C" systemd-nspawn -q -b --capability=CAP_IPC_LOCK -D "$R" -M "$C" --resolv-conf=replace-host --bind=/var/cache/essai-apt/$MOD:/var/cache/apt/archives $(ls -d /dev/dri 2>/dev/null | sed 's/^/--bind=/')
    for _ in $(seq 40); do case $(dans systemctl is-system-running 2>/dev/null) in running|degraded) return 0;; esac; sleep 1; done
    echo "conteneur pas demarre"; return 1
}
arreter() { sudo machinectl poweroff "$C" 2>/dev/null; for _ in $(seq 20); do sudo machinectl show "$C" >/dev/null 2>&1 || break; sleep 1; done; sudo machinectl terminate "$C" 2>/dev/null; sleep 1; sudo systemctl reset-failed "$C" 2>/dev/null; }
sudo mkdir -p /var/cache/essai-apt/$MOD/partial
arreter; sudo rm -rf --one-file-system "$R"; sudo cp -a --reflink=auto "/var/lib/machines/$MOD" "$R"
sudo cp "$DEB" "$R/root/p.deb"; echo force-unsafe-io | sudo tee "$R/etc/dpkg/dpkg.cfg.d/essai" >/dev/null   # jetable : pas besoin d'attendre le disque
demarrer || exit 1
trap arreter EXIT
dans sh -c 'dpkg -l | grep ^ii | cut -d" " -f3 | sort > /root/avant; apt-get -q update' >/dev/null
# stdin vide : une question de dpkg ferait echouer l'installation.
dans env DEBIAN_FRONTEND=noninteractive apt-get -qy install /root/p.deb > "/tmp/$C.apt" 2>&1 < /dev/null
dit $? "installation avec apt, sans rien d'autre"
tail -n 4 "/tmp/$C.apt" | sed 's/^/     /'
verifier() {
    vrai "$1 : fichiers conformes (dpkg -V)" 'test -z "$(dpkg -V linux-mobile-shell-3)"'
    vrai "$1 : aucun paquet casse" 'apt-get -q check && test -z "$(dpkg -l | grep -vE "^(ii|rc|hi|Des|Sou|Dés|Sta|\||\+)" )"'
    d=$(dans /usr/libexec/linux-mobile-shell-3-lancer --detecter 2>/dev/null); [ "${d%%|*}" = "$V" ]; dit $? "$1 : moteur $V retenu ($d)"
    if [ "$CAS" != gdm ]; then
        vrai "$1 : gdm3 installe" 'test -x /usr/sbin/gdm3'
        vrai "$1 : pas d'ecran de connexion GDM" '! systemctl -q is-active gdm3 && test "$(systemctl is-enabled gdm3 2>/dev/null)" = masked && ! readlink /etc/systemd/system/display-manager.service | grep gdm'
        vrai "$1 : $GARDE garde le demarrage" "systemctl -q is-enabled $GARDE && systemctl -q is-active $GARDE || test $CAS = telephone"
        vrai "$1 : service du verrouillage actif" 'systemctl -q is-enabled linux-mobile-shell-3-verrou && systemctl -q is-active linux-mobile-shell-3-verrou'
        vrai "$1 : GDM repond (mot de passe)" 'busctl status org.gnome.DisplayManager'
    else
        vrai "$1 : GDM normal garde" 'test "$(systemctl is-enabled gdm3)" != masked && ! systemctl -q is-enabled linux-mobile-shell-3-verrou 2>/dev/null'
    fi
}
verifier "apres installation"
dans sh -c 'id essai >/dev/null 2>&1 || useradd -m -s /bin/bash essai'
dans runuser -u essai -- env HOME=/home/essai XDG_RUNTIME_DIR=/tmp /usr/libexec/linux-mobile-shell-3-lancer --verifier > "/tmp/$C.verif" 2>&1
dit $? "le bureau demarre vraiment (sans ecran)"; grep -v ' retenu' "/tmp/$C.verif" | tail -n 6 | sed 's/^/     /'
O=$(dirname "$0")/../outils-essai/cycles-verrou.sh      # le bureau doit tenir, pas seulement demarrer
bash "$O" "$C" 4 > "/tmp/$C.cycles" 2>&1 < /dev/null; dit $? "4 fois : verrouiller, mauvais code refuse, bon code accepte"; grep -v ^OK "/tmp/$C.cycles" | sed 's/^/     /'
arreter; demarrer && verifier "apres redemarrage"
dans env DEBIAN_FRONTEND=noninteractive apt-get -qy install --reinstall /root/p.deb >/dev/null 2>&1 < /dev/null; dit $? "reinstallation par-dessus"
dans env DEBIAN_FRONTEND=noninteractive apt-get -qy purge linux-mobile-shell-3 >/dev/null 2>&1 < /dev/null; dit $? "desinstallation"
vrai "apres desinstallation : rien ne reste" 'test -z "$(ls -d /opt/linux-mobile-shell-3-* /var/lib/linux-mobile-shell-3 /usr/libexec/linux-mobile-shell-3-* /usr/share/gnome-shell/extensions/linux-mobile-shell-3* /usr/share/wayland-sessions/linux-mobile-shell-3* 2>/dev/null)" && ! systemctl -q is-active linux-mobile-shell-3-verrou'
[ "$CAS" = gdm ] || vrai "apres desinstallation : $GARDE garde le demarrage" "systemctl -q is-enabled $GARDE && ! systemctl -q is-active gdm3"
echo "== $MOD ($CAS) : $ko echec(s)"
exit $ko
