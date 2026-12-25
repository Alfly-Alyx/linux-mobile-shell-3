#!/bin/sh
# Retire le sélecteur. Le bureau par défaut choisi reste celui en place.
set -eu
[ "$(id -u)" -eq 0 ] || { echo "Lance : sudo sh desinstaller.sh" >&2; exit 1; }
rm -f /usr/local/bin/bascule-bureau /usr/local/bin/selecteur-bureau \
      /usr/local/libexec/bascule-bureau-choisir \
      /usr/local/share/applications/selecteur-bureau.desktop \
      /usr/local/share/icons/hicolor/scalable/apps/selecteur-bureau.svg \
      /usr/share/polkit-1/actions/org.local.bascule-bureau.policy
f=/etc/systemd/system/phosh.service.d/90-bascule-bureau.conf
if [ -f "$f" ]; then rm -f "$f"; rmdir "${f%/*}" 2>/dev/null || true; systemctl daemon-reload || true; fi
rm -rf /var/lib/bascule-bureau
echo "Désinstallé."
