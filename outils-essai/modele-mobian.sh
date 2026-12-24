#!/bin/sh
# Dans un Debian 13 vierge : sessions ouvertes par greetd, comme Mobian, avec Phosh.
# Un conteneur n'a pas de terminal virtuel : vt = "none", et un accueil factice.
set -e
export DEBIAN_FRONTEND=noninteractive
apt-get -q update
apt-get -qy install --no-install-recommends phosh greetd libpam-systemd sudo
apt-cache policy phrog | head -n 3
printf '[terminal]\nvt = "none"\n[default_session]\ncommand = "sleep infinity"\nuser = "_greetd"\n' > /etc/greetd/config.toml
id _greetd; systemctl is-enabled greetd.service || systemctl enable greetd.service
ls -l /etc/systemd/system/display-manager.service; cat /etc/X11/default-display-manager || true
echo MODELE_PRET
