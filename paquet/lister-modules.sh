#!/bin/sh
# Liste tous les modules (.typelib) dont un moteur a besoin, meme indirectement.
#   sh lister-modules.sh /opt/linux-mobile-shell-3-43 [dossier-extension...]
# Sortie : une ligne « Nom-Version » par module fourni par le systeme.
set -eu
m=$1; shift
T=$(mktemp -d); trap 'rm -rf "$T"' EXIT
# Le JavaScript est dans libgnome-shell.so en 43, dans une autre bibliotheque ensuite.
for f in "$m"/lib/gnome-shell/*.so $(find "$m/share" -name '*.gresource'); do
    for r in $(gresource list "$f" 2>/dev/null | grep '\.js$'); do gresource extract "$f" "$r" >> "$T/tout.js" 2>/dev/null; echo >> "$T/tout.js"; done
done
for d in "$@"; do cat "$d"/*.js >> "$T/tout.js"; done
# Noms importes, puis versions exigees par GNOME Shell (misc/dependencies.js).
tr '\n' ' ' < "$T/tout.js" | grep -oE '(const|let|var) *\{[^}]*\} *= *imports\.gi\b|imports\.gi\.[A-Z][A-Za-z0-9]*|gi://[A-Z][A-Za-z0-9]*' \
    | sed -E 's/.*imports\.gi\.//; s/(const|let|var) *\{//; s/\} *=.*//; s,gi://,,; s/[A-Za-z0-9]+ *: *[A-Za-z0-9_]+/&/g; s/ *:[^,]*//g' \
    | tr ', ' '\n\n' | grep -E '^[A-Z][A-Za-z0-9]*$' | grep -vxE 'versions|WebKit2?' | sort -u > "$T/noms"
tr '\n' ' ' < "$T/tout.js" | grep -oE "'[A-Z][A-Za-z0-9]*' *: *\{? *(version: *)?'[0-9.]+'" | sed -E "s/'([A-Za-z0-9]*)'[^']*'([0-9.]+)'/\1 \2/" | sort -u > "$T/versions"
grep -oE "imports\.gi\.versions\.[A-Za-z0-9]+ *= *'[0-9.]+'" "$T/tout.js" | sed -E "s/.*versions\.([A-Za-z0-9]+) *= *'([0-9.]+)'/\1 \2/" | sort -u >> "$T/versions" || :
cat > "$T/l.js" <<'FIN'
const r=imports.gi.GIRepository.Repository.get_default(); const [n,ver]=ARGV; let m='';
try { r.require(n, ver||null, 0); } catch(e) { m=e.message; }
if (!r.is_registered(n, ver||null)) printerr(`ABSENT ${n}-${ver||'?'} : ${m}`);
else { print(`${n}-${r.get_version(n)}`); for (const d of r.get_dependencies(n)||[]) print(d); }
FIN
types=$m/lib/girepository-1.0:$m/lib/gnome-shell/girepository-1.0 libs=$m/lib
for d in "$m"/lib/mutter-* "$m"/lib/gnome-shell; do types=$types:$d libs=$libs:$d; done
# Un processus par module : Gtk 3 et Gtk 4 ne se chargent pas ensemble.
export LD_LIBRARY_PATH="$libs" GI_TYPELIB_PATH="$types"
while read -r n; do echo "$n $(sed -n "s/^$n //p" "$T/versions" | tail -1)"; done < "$T/noms" | sed 's/ *$//' \
    | xargs -P 4 -L 1 gjs "$T/l.js" | sort -u | while read -r n; do
    find "$m" -name "$n.typelib" | grep -q . || echo "$n"
done
