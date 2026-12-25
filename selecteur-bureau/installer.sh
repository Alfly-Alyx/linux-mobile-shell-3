#!/bin/sh
# Installe le sélecteur de bureau dans /usr/local (à lancer en root).
set -eu
cd "$(dirname "$0")"
[ "$(id -u)" -eq 0 ] || { echo "Lance : sudo sh installer.sh" >&2; exit 1; }
install -Dm755 bascule-bureau /usr/local/bin/bascule-bureau
install -Dm755 selecteur-bureau /usr/local/bin/selecteur-bureau
install -Dm755 bascule-bureau-choisir /usr/local/libexec/bascule-bureau-choisir
install -Dm644 selecteur-bureau.desktop /usr/local/share/applications/selecteur-bureau.desktop
install -Dm644 selecteur-bureau.svg /usr/local/share/icons/hicolor/scalable/apps/selecteur-bureau.svg
install -Dm644 org.local.bascule-bureau.policy /usr/share/polkit-1/actions/org.local.bascule-bureau.policy
mkdir -p /var/lib/bascule-bureau
echo "Installé. Appli « Changer de bureau », ou commande : bascule-bureau aide"
