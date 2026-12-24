#!/bin/sh
# Construit un moteur (GNOME Shell mobile et son Mutter) depuis les sources publiques,
# sans rien reprendre d'une machine existante. A lancer en root dans un systeme vierge
# de la cible : PureOS 11 pour 43, PureOS 12 (Dawn) pour 48.
#   sh construire-moteur.sh 43|48 <dossier-de-travail>
# Resultat : /opt/linux-mobile-shell-3-<version>. Les sources sont prises par commit ; le
# contenu est compare a paquet/sources.sha256 (empreinte des fichiers, pas de l'archive,
# car GitLab peut recompresser ses archives).
set -eu
V=$1; W=$2; ICI=$(cd "$(dirname "$0")" && pwd); P=/opt/linux-mobile-shell-3-$V
G=https://gitlab.gnome.org
mkdir -p "$W"; cd "$W"

prendre() { # $1 = nom, $2 = projet, $3 = commit
    [ ! -d "$1" ] || return 0
    curl -fsSL --retry 3 -o "$1.tgz" "$G/$2/-/archive/$3/$1.tar.gz"
    mkdir "$1.tmp"; tar xzf "$1.tgz" -C "$1.tmp" --strip-components=1
    s=$(cd "$1.tmp" && find . -type f -print0 | LC_ALL=C sort -z | xargs -0 sha256sum | sha256sum | cut -d' ' -f1)
    attendu=$(sed -n "s/  $3\$//p" "$ICI/sources.sha256" 2>/dev/null || :)
    if [ -z "$attendu" ]; then echo "EMPREINTE $s  $3 ($1) : inconnue, a ajouter a sources.sha256"
    elif [ "$s" != "$attendu" ]; then echo "$1 : sources differentes de celles attendues" >&2; exit 1; fi
    mv "$1.tmp" "$1"
}
controle_son() { # sous-projet absent des archives de GitLab
    [ -f "$1/subprojects/gvc/meson.build" ] || { mkdir -p "$1/subprojects/gvc"; cp -a gvc/. "$1/subprojects/gvc/"; }
}
# Mutter 43 en « release » retire ses g_assert(), dont certains contiennent le vrai travail
# (clutter-gesture.c) : memoire liberee encore utilisee, arret du bureau. Mutter 48 est corrige.
TYPE=release; [ "$V" != 43 ] || TYPE='debugoptimized -Dc_args=-g0'
compiler() { # $1 = dossier, puis les options de meson
    d=$1; shift
    [ -f "$d/build/build.ninja" ] || meson setup "$d/build" "$d" --prefix="$P" --libdir=lib --buildtype=$TYPE "$@" > "$d-config.log" 2>&1 \
        || { tail -25 "$d-config.log"; exit 1; }
    ninja -C "$d/build" > "$d-ninja.log" 2>&1 || { grep -A8 'FAILED\|error:' "$d-ninja.log" | head -40; exit 1; }
    ninja -C "$d/build" install > "$d-install.log" 2>&1 || { tail -20 "$d-install.log"; exit 1; }
    echo "$d : installe"
}

case $V in
43) MUTTER=913655c03539fb03ff691dc5192acb03c7f0c011 SHELL_=105051d4a12b7652ece8636a8975bc8bb00399e0
    GVC=8e7a5a4c3e51007ce6579292642517e3d3eb9c50 API=11 PM=verdre/mutter PS=verdre/gnome-shell PLUS='gnupg openssh-client valac libsecret-1-dev libsystemd-dev libgcrypt20-dev libp11-kit-dev libgtk-4-dev libadwaita-1-dev libgirepository1.0-dev' ;;
48) MUTTER=7cb1e9bc53bd98532bd9a9d00ddcb613cd3774af SHELL_=61a896f58df1d4838d81cff2914605f4e23b9060
    GVC=5f9768a2eac29c1ed56f1fbb449a77a3523683b6 API=16 PM=World/MobileShell/mutter-mobile PS=World/MobileShell/gnome-shell-mobile PLUS= ;;
*)  echo "version inconnue : $V" >&2; exit 1 ;;
esac

export DEBIAN_FRONTEND=noninteractive
apt-get -q update
apt-get -qy build-dep --no-install-recommends mutter gnome-shell gnome-settings-daemon
apt-get -qy install --no-install-recommends build-essential meson ninja-build curl ca-certificates git patch desktop-file-utils libgtk-3-bin libglib2.0-bin gjs $PLUS

prendre mutter $PM $MUTTER
prendre shell $PS $SHELL_
prendre gvc GNOME/libgnome-volume-control $GVC
controle_son shell
for d in mutter shell; do for c in "$ICI/correctifs/$d-$V"-*.patch; do
    [ -f "$c" ] && [ ! -f "$d/.fait-${c##*/}" ] || continue
    patch -d $d -p1 < "$c"; touch "$d/.fait-${c##*/}"
done; done

export PKG_CONFIG_PATH=$P/lib/pkgconfig LD_LIBRARY_PATH=$P/lib:$P/lib/mutter-$API
export GI_TYPELIB_PATH=$P/lib/girepository-1.0:$P/lib/mutter-$API
export XDG_DATA_DIRS=$P/share:/usr/local/share:/usr/share
if [ "$V" = 43 ]; then     # PureOS 11 n'a pas gcr 4
    S=9ceaad29284ba919b9216e2888c18ec67240c2c93b3a4856bc5488bbc1f3a383
    [ -f gcr.txz ] || curl -fsSL --retry 3 -o gcr.txz https://download.gnome.org/sources/gcr/4.1/gcr-4.1.0.tar.xz
    echo "$S  gcr.txz" | sha256sum -c -
    [ -d gcr ] || { mkdir gcr; tar xJf gcr.txz -C gcr --strip-components=1; }
    compiler gcr -Dgtk_doc=false
    compiler mutter -Dtests=false -Dprofiler=false
    compiler shell -Dtests=false -Dextensions_app=false -Dman=false
else     # Mutter 48 mobile exige son gnome-settings-daemon (il n'y gere plus le bouton marche)
    prendre reglages World/MobileShell/gnome-settings-daemon-mobile 7dbef7eb2f73b6d838c37bcc1354ae1f629943d8
    controle_son reglages
    compiler reglages
    compiler mutter -Dtests=disabled -Dcogl_tests=false -Dclutter_tests=false -Dmutter_tests=false -Dinstalled_tests=false -Dprofiler=false -Ddocs=false
    compiler shell -Dtests=false -Dextensions_app=false -Dman=false
fi
glib-compile-schemas "$P/share/glib-2.0/schemas"
"$P/bin/gnome-shell" --version
find "$P" -type f \( -name '*.so*' -o -perm -100 \) -exec strip --strip-unneeded {} + 2>/dev/null || :
# Modules de GNOME Shell : presents ici, sinon la liste serait incomplete.
apt-get -qy install --no-install-recommends gir1.2-malcontent-0 gir1.2-modemmanager-1.0 gir1.2-gudev-1.0 $(apt-cache show --no-all-versions gnome-shell \
    | sed -n 's/^Depends: //p' | tr ',' '\n' | sed 's/^ *//; s/ .*//' | grep '^gir1\.2-' | grep -v '^gir1\.2-mutter')
sh "$ICI/preparer-listes.sh" "$(dirname "$ICI")" "$P"
echo "moteur pret : $P"
