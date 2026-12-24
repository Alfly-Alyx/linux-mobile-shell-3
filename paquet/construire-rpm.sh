#!/bin/sh
# Paquet Fedora : bureau seul, avec le GNOME Shell mobile de Fedora (pas de moteur).
#   sh construire-rpm.sh <depot> <version>      (il faut rpmbuild : paquet rpm-build)
set -eu
SRC=$(cd "$1" && pwd); VERSION=$2; T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
sh "$SRC/paquet/construire-arbre.sh" "$SRC" "$T/arbre"
# GDM de Fedora sait deja verrouiller : le service prevu pour Phosh ne sert pas ici.
rm -rf "$T/arbre/usr/lib/systemd/system" "$T/arbre/usr/libexec/linux-mobile-shell-3-verrou" "$T/arbre/usr/share/linux-mobile-shell-3" "$T/arbre/opt"
(cd "$T/arbre" && find . -type f | sed 's/^\.//') > "$T/fichiers"
cat > "$T/p.spec" <<FIN
Name: linux-mobile-shell-3
Provides: gnome-mobile-photo
Obsoletes: gnome-mobile-photo
Version: $(echo "$VERSION" | tr '~-' '..' | sed 's/\.rc/~rc/')
Release: 1
Summary: Linux Mobile Shell 3, GNOME Shell 3 for mobile
License: GPL-3.0-or-later
BuildArch: noarch
Requires: gnome-shell, gnome-session, gnome-settings-daemon, abattis-cantarell-fonts, gjs, libadwaita
%description
Detecte la version de GNOME et charge l'extension adaptee. Ajoute une session a part.
%install
cp -a $T/arbre/. %{buildroot}/
%files -f $T/fichiers
FIN
rpmbuild -bb --quiet --define "_topdir $T/rpm" --define "_rpmdir $PWD" --define '_build_name_fmt %%{NAME}-%%{VERSION}-%%{RELEASE}.%%{ARCH}.rpm' "$T/p.spec"
ls "$PWD"/linux-mobile-shell-3-*.rpm
