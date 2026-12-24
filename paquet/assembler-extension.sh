#!/bin/sh
# Met dans <cible> l'extension d'une version de GNOME, sans les outils d'essai.
#   sh assembler-extension.sh <depot> 43|48|49 <cible>
# 48 et 49 ont le meme code (work-49) : work-48-autonome n'a que ce qui change.
set -eu
SRC=$1; V=$2; C=$3
mkdir -p "$C"
case $V in
    43) cp "$SRC"/work-43/*.js "$SRC/work-43/metadata.json" "$C/" ;;
    48) cp "$SRC"/work-49/*.js "$C/"; cp "$SRC"/work-48-autonome/* "$C/" ;;
    49) cp "$SRC"/work-49/*.js "$SRC/work-49/metadata.json" "$C/" ;;
esac
rm -f "$C/devProbe.js"      # outil de test des VM : jamais livre
