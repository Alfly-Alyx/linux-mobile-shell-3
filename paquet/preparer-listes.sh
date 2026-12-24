#!/bin/sh
# Note dans un moteur ce qu'il attend du systeme. A lancer la ou il a ete construit.
#   sh preparer-listes.sh <depot> /opt/linux-mobile-shell-3-<version>
# modules    : fichiers .typelib exiges ; le lanceur refuse le moteur s'il en manque un.
# recommande : paquets a installer, un par ligne.
set -eu
SRC=$1; M=$2; V=${M##*-}; ICI=$SRC/paquet; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
sh "$ICI/assembler-extension.sh" "$SRC" "$V" "$T/ext"
mkdir -p "$M/share/linux-mobile-shell-3" "$T/debian"
sh "$ICI/lister-modules.sh" "$M" "$T/ext" > "$M/share/linux-mobile-shell-3/modules" 2> "$T/manque"
! grep ABSENT "$T/manque" >&2 || { echo "modules absents : liste incomplete" >&2; exit 1; }
printf 'Source: linux-mobile-shell-3\n\nPackage: linux-mobile-shell-3\nArchitecture: any\n' > "$T/debian/control"
set -- "-l$M/lib" "-l$M/lib/gnome-shell"
for l in "$M"/lib/mutter-*; do [ -d "$l" ] && set -- "$@" "-l$l"; done
find "$M" -type f \( -perm -100 -o -name '*.so*' \) \
    -exec sh -c 'for f; do [ "$(head -c4 "$f" | tail -c3)" = ELF ] && echo "$f"; done; :' _ {} + > "$T/elf"
(cd "$T" && xargs dpkg-shlibdeps -O --ignore-missing-info "$@" < "$T/elf") \
    | sed -n 's/^shlibs:Depends=//p' | tr ',' '\n' | sed 's/^ *//' | grep -v '^libmutter-' > "$T/reco"
[ -s "$T/reco" ] || { echo "dependances introuvables" >&2; exit 1; }
# Modules utilises par le JavaScript (dpkg-shlibdeps ne les voit pas) : ceux du
# gnome-shell de la distribution, sauf Mutter (fourni), puis les paquets de chaque
# module exige, car certains viennent d'habitude avec Mutter.
apt-cache show --no-all-versions gnome-shell | sed -n 's/^Depends: //p' | tr ',' '\n' \
    | sed 's/^ *//' | grep '^gir1\.2-' | grep -v '^gir1\.2-mutter' >> "$T/reco"
while read -r n; do
    f=$(ls /usr/lib/*/girepository-1.0/"$n".typelib /usr/lib/girepository-1.0/"$n".typelib 2>/dev/null | head -1)
    [ -z "$f" ] || dpkg -S "$f" 2>/dev/null | sed 's/:.*//' | grep -v '^gir1\.2-mutter'
done < "$M/share/linux-mobile-shell-3/modules" | sort -u | while read -r p; do grep -q "^$p\b" "$T/reco" || echo "$p"; done > "$T/plus"
cat "$T/plus" >> "$T/reco"
printf '%s\n' gsettings-desktop-schemas dconf-gsettings-backend gstreamer1.0-pipewire adwaita-icon-theme >> "$T/reco"
LC_ALL=C sort -u "$T/reco" > "$M/share/linux-mobile-shell-3/recommande"
echo "$(wc -l < "$M/share/linux-mobile-shell-3/modules") modules, $(wc -l < "$M/share/linux-mobile-shell-3/recommande") paquets"
