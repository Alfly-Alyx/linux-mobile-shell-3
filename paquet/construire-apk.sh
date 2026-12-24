#!/bin/sh
# Paquet postmarketOS : bureau seul, avec le GNOME Shell mobile du systeme.
#   sh construire-apk.sh <depot> <version>      (il faut apk-tools 3 : « apk mkpkg »)
set -eu
SRC=$(cd "$1" && pwd); VERSION=$(echo "$2" | tr '~' '_'); T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
sh "$SRC/paquet/construire-arbre.sh" "$SRC" "$T/arbre"
rm -rf "$T/arbre/usr/lib/systemd/system" "$T/arbre/usr/libexec/linux-mobile-shell-3-verrou" "$T/arbre/usr/share/linux-mobile-shell-3" "$T/arbre/opt"
printf '#!/bin/sh\nglib-compile-schemas /usr/share/glib-2.0/schemas\n' > "$T/apres"
apk mkpkg --info name:linux-mobile-shell-3 --info "version:$VERSION-r0" --info arch:noarch --info license:GPL-3.0-or-later \
    --info "description:Bureau mobile GNOME Shell selon la maquette" \
    --info "depends:gnome-shell gnome-session gnome-settings-daemon font-cantarell gjs libadwaita" \
    --script "post-install:$T/apres" --script "post-upgrade:$T/apres" --script "post-deinstall:$T/apres" \
    --files "$T/arbre" --output "$PWD/linux-mobile-shell-3-$VERSION-r0.apk"
ls "$PWD"/linux-mobile-shell-3-*.apk
