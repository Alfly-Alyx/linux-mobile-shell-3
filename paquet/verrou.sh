#!/bin/sh
# Appele par les scripts du paquet. GDM verifie le mot de passe du verrouillage. Quand un
# autre programme ouvre les sessions (phosh.service sur le Librem 5, greetd sur Mobian,
# sddm, lightdm...), GDM tourne en arriere-plan, sans ecran de connexion, et ce programme
# garde sa place. Avec un GDM normal, GNOME Shell sait deja verrouiller : rien ne change.
# gdm3 peut etre configure par apt avant ou apres nous ; il ne se lance pas a ce
# moment-la : « gdm3 actif » veut donc dire qu'il servait deja avant.
# « attendre » : appele par linux-mobile-shell-3-verrou.service, rend la main quand GDM repond
# (5 s au plus).
if [ "$1" = attendre ]; then
    for i in 1 2 3 4 5 6 7 8 9 10 11 12 13 14 15 16 17 18 19 20 21 22 23 24 25; do
        busctl status org.gnome.DisplayManager >/dev/null 2>&1 && exit 0
        sleep 0.2
    done
    exit 1
fi
[ -d /run/systemd/system ] || exit 0
! systemctl -q is-active gdm3.service 2>/dev/null || exit 0
DM= M=/var/lib/linux-mobile-shell-3/ecran      # note par preinst, avant l'arrivee de gdm3
if systemctl -q is-enabled phosh.service 2>/dev/null; then DM=phosh; else
    L=$(readlink /etc/systemd/system/display-manager.service 2>/dev/null) || L=
    for u in greetd sddm lightdm lxdm slim nodm; do
        ! systemctl -q is-active $u.service 2>/dev/null || { DM=$u; break; }
        case $L in */$u.service) DM=$u ;; esac
    done
    [ -n "$DM" ] || DM=$(cat $M 2>/dev/null) || DM=
fi
[ -n "$DM" ] || exit 0
case $1 in
    activer) systemctl -q mask gdm3.service gdm.service 2>/dev/null
             # L'installation de gdm3 a pu le designer a la place du programme en service.
             L=/etc/systemd/system/display-manager.service; D=/etc/X11/default-display-manager
             case $(readlink $L 2>/dev/null) in */gdm*|/dev/null) rm -f $L ;; esac
             if [ $DM != phosh ]; then
                 [ -e $L ] || ln -s "$(systemctl show -P FragmentPath $DM.service)" $L
                 P=$(command -v $DM) && [ -f $D ] && echo "$P" > $D
             fi
             systemctl daemon-reload; systemctl -q enable linux-mobile-shell-3-verrou.service
             systemctl restart linux-mobile-shell-3-verrou.service || : ;;
esac
exit 0
