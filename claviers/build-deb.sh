#!/bin/sh
# Construit claviers_<version>_all.deb. Licence MIT
set -eu
cd "$(dirname "$0")"
V=$(sed -n 's/^VERSION = "\(.*\)"/\1/p' src/claviers_backend.py)
R=build/claviers_${V}_all
rm -rf build && mkdir -p "$R/DEBIAN"
python3 -I outils/generer_styles.py data/styles >/dev/null
install -Dm755 src/claviers "$R/usr/bin/claviers"
install -Dm644 src/claviers_backend.py "$R/usr/lib/claviers/claviers_backend.py"
install -Dm644 src/claviers_app.py "$R/usr/lib/claviers/claviers_app.py"
install -Dm755 src/claviers-root "$R/usr/libexec/claviers-root"
for f in data/styles/*.json; do install -Dm644 "$f" "$R/usr/share/claviers/styles/$(basename "$f")"; done
install -Dm644 data/io.github.alfly_alyx.Claviers.desktop "$R/usr/share/applications/io.github.alfly_alyx.Claviers.desktop"
install -Dm644 data/io.github.alfly_alyx.Claviers-restaurer.desktop "$R/etc/xdg/autostart/io.github.alfly_alyx.Claviers-restaurer.desktop"
install -Dm644 data/io.github.alfly_alyx.Claviers.policy "$R/usr/share/polkit-1/actions/io.github.alfly_alyx.Claviers.policy"
install -Dm644 data/icons/io.github.alfly_alyx.Claviers.svg "$R/usr/share/icons/hicolor/scalable/apps/io.github.alfly_alyx.Claviers.svg"
install -Dm644 LICENSE "$R/usr/share/doc/claviers/copyright"
SIZE=$(du -sk "$R" | cut -f1)
cat > "$R/DEBIAN/control" <<CTL
Package: claviers
Version: $V
Section: utils
Priority: optional
Architecture: all
Maintainer: Alfly-Alyx <noreply@users.noreply.github.com>
Installed-Size: $SIZE
Depends: python3, python3-gi, python3-gi-cairo, gir1.2-gtk-3.0, gir1.2-handy-1, pkexec | policykit-1, systemd, dbus, libglib2.0-bin, phosh-osk-stub
Conflicts: keyboard-switcher
Description: Changer de clavier visuel et de style de clavier en un clic
 Liste les claviers visuels compatibles avec Phosh (clavier Phosh, Squeekboard),
 les telecharge depuis les depots et les active tout de suite, sans fermer la
 session. Fournit aussi des styles de clavier complets (facon Android, Terminal
 facon Sailfish, pave numerique, programmeur,
 Linux Mobile Shell 3) appliques en un clic, aussi au
 clavier de GNOME Shell quand le bureau GNOME Mobile (maquette) est installe.
CTL
cat > "$R/DEBIAN/postinst" <<'PI'
#!/bin/sh
set -e
if [ "$1" = configure ]; then
  command -v gtk-update-icon-cache >/dev/null && gtk-update-icon-cache -q -f /usr/share/icons/hicolor || true
  command -v update-desktop-database >/dev/null && update-desktop-database -q /usr/share/applications || true
fi
exit 0
PI
chmod 755 "$R/DEBIAN/postinst"
dpkg-deb --root-owner-group --build "$R" "build/claviers_${V}_all.deb" >/dev/null
echo "build/claviers_${V}_all.deb"
