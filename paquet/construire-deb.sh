#!/bin/sh
# Construit LE paquet unique linux-mobile-shell-3 (ancien nom : gnome-mobile-photo) : bureau + detection + moteurs.
# Moteurs de l'architecture visee (arm64 pour le Librem 5) :
#   sh construire-deb.sh <dossier-source> <version> [moteur...]
# <dossier-source> : copie du depot (work-43, work-48-autonome, work-49, paquet).
# <moteur> : dossiers faits par construire-moteur.sh, linux-mobile-shell-3-43 et linux-mobile-shell-3-48.
#   Les deux vont dans le meme paquet : 43 sert sur PureOS 11, 48 sur PureOS 12 (Dawn).
# Sans moteur, le paquet est « all » et utilise le GNOME Shell du systeme.
# ETAT : voir DOCUMENTATION.md, section 6.3.
set -eu
SRC=$1; VERSION=$2; shift 2
ARCH=all; [ $# -eq 0 ] || ARCH=$(dpkg --print-architecture)
TMP=$(mktemp -d); trap 'rm -rf "$TMP"' EXIT
ROOT=$TMP/debian/linux-mobile-shell-3
mkdir -p "$ROOT/DEBIAN"
sh "$SRC/paquet/construire-arbre.sh" "$SRC" "$ROOT" "$@"

# Bibliotheques des moteurs en « Recommends » : apt les installe, mais elles ne
# bloquent pas un passage a Dawn (le lanceur ecarte un moteur devenu incompatible).
# Chaque moteur apporte sa liste, relevee sur son systeme (preparer-listes.sh). apt
# ignore les noms qui n'existent pas sur le systeme ou l'on installe.
RECO=$(cat "$ROOT"/opt/linux-mobile-shell-3-*/share/linux-mobile-shell-3/recommande 2>/dev/null \
    | sed '/^gdm3/d' | LC_ALL=C sort -u | paste -sd, | sed 's/,/, /g')
{
    echo "Package: linux-mobile-shell-3"
    echo "Version: $VERSION"
    echo "Architecture: $ARCH"
    echo "Section: gnome"
    echo "Priority: optional"
    echo "Maintainer: Alfly-Alyx <175247362+Alfly-Alyx@users.noreply.github.com>"
    echo "Homepage: https://github.com/Alfly-Alyx/linux-mobile-shell-3"
    # Ancien nom (versions 1.0 a 1.2.1) : apt le retire en installant celui-ci.
    echo "Provides: gnome-mobile-photo"
    echo "Conflicts: gnome-mobile-photo"
    echo "Replaces: gnome-mobile-photo"
    # gdm3 verifie le mot de passe du verrouillage. « Depends » : il est ainsi configure
    # avant nous. Un autre ecran de connexion deja en service garde sa place (verrou.sh).
    echo "Depends: fonts-cantarell, gnome-session-bin, gnome-settings-daemon, libglib2.0-bin, gdm3, gjs, gir1.2-adw-1"
    [ -z "$RECO" ] || echo "Recommends: $RECO"
    echo "Description: Linux Mobile Shell 3, GNOME Shell 3 for mobile"
    echo " Detecte la version de GNOME utilisable et charge l'extension adaptee."
    echo " Ajoute une session a part : Phosh n'est ni remplace ni modifie."
} > "$ROOT/DEBIAN/control"
# Verrouillage : l'ecran de connexion de GDM est masque AVANT que GDM arrive.
VERROU=$(sed '1d;/^#/d;/^if \[ "\$1" = attendre/,/^fi/d;/^case \$1/,$d' "$SRC/paquet/verrou.sh")
{ echo '#!/bin/sh'; echo "$VERROU"; echo 'mkdir -p ${M%/*}; echo $DM > $M'; echo 'systemctl -q mask gdm3.service gdm.service 2>/dev/null || :'; } > "$ROOT/DEBIAN/preinst"
cat > "$ROOT/DEBIAN/prerm" <<'FIN'
#!/bin/sh
if [ "$1" = remove ] && [ -d /run/systemd/system ]; then
    systemctl -q disable --now linux-mobile-shell-3-verrou.service 2>/dev/null || :
fi
FIN
cat > "$ROOT/DEBIAN/postinst" <<'FIN'
#!/bin/sh
set -e
if [ "$1" = configure ]; then
    /usr/libexec/linux-mobile-shell-3-verrou activer
    glib-compile-schemas /usr/share/glib-2.0/schemas
    echo "Bureau retenu sur ce systeme :"
    /usr/libexec/linux-mobile-shell-3-lancer --detecter || echo "aucun ; Phosh n'est pas touche."
fi
FIN
cat > "$ROOT/DEBIAN/postrm" <<'FIN'
#!/bin/sh
set -e
if [ "$1" = remove ] && command -v glib-compile-schemas >/dev/null; then
    glib-compile-schemas /usr/share/glib-2.0/schemas
fi
[ "$1" != purge ] || rm -rf /var/lib/linux-mobile-shell-3
FIN
chmod 755 "$ROOT/DEBIAN/preinst" "$ROOT/DEBIAN/postinst" "$ROOT/DEBIAN/prerm" "$ROOT/DEBIAN/postrm"
dpkg-deb --root-owner-group --build "$ROOT" "linux-mobile-shell-3_${VERSION}_${ARCH}.deb"
