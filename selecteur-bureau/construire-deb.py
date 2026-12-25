#!/usr/bin/env python3
"""Construit selecteur-bureau_<version>_all.deb sans dpkg (marche sous Windows).

Un .deb est une archive « ar » contenant : debian-binary, control.tar.gz, data.tar.gz.
Les fichiers sont installés dans /usr (et non /usr/local comme installer.sh).
"""
import gzip
import hashlib
import io
import os
import re
import tarfile
import time

ICI = os.path.dirname(os.path.abspath(__file__))
NOM = "selecteur-bureau"
VERSION = re.search(r"^VERSION=(\S+)", open(os.path.join(ICI, "bascule-bureau"), encoding="utf-8").read(), re.M).group(1)
MAINTENANT = int(time.time())


def lire(nom):
    return open(os.path.join(ICI, nom), "rb").read().replace(b"\r\n", b"\n")


# chemin dans le paquet -> (contenu, mode)
data = {
    "usr/bin/bascule-bureau": (lire("bascule-bureau"), 0o755),
    "usr/bin/selecteur-bureau": (lire("selecteur-bureau"), 0o755),
    "usr/libexec/bascule-bureau-choisir": (lire("bascule-bureau-choisir"), 0o755),
    "usr/share/applications/selecteur-bureau.desktop": (lire("selecteur-bureau.desktop"), 0o644),
    "usr/share/polkit-1/actions/org.local.bascule-bureau.policy": (
        lire("org.local.bascule-bureau.policy").replace(b"/usr/local/", b"/usr/"), 0o644),
    "usr/share/icons/hicolor/scalable/apps/selecteur-bureau.svg": (lire("selecteur-bureau.svg"), 0o644),
    f"usr/share/doc/{NOM}/LISEZ-MOI.md": (lire("LISEZ-MOI.md"), 0o644),
}

taille_ko = sum(len(c) for c, _ in data.values()) // 1024 + 1
control = f"""Package: {NOM}
Version: {VERSION}
Architecture: all
Maintainer: Alfly-Alyx <175247362+Alfly-Alyx@users.noreply.github.com>
Installed-Size: {taille_ko}
Depends: python3, python3-gi, gir1.2-gtk-3.0, pkexec | policykit-1, libglib2.0-bin
Recommends: systemd
Section: admin
Priority: optional
Description: Changer de bureau en un toucher
 Détecte les bureaux installés (GNOME Shell, Phosh, Plasma Mobile...),
 les affiche en liste et fait de celui choisi le bureau lancé par défaut.
 Indépendant de tout bureau. Gestionnaires pris en charge : GDM, LightDM,
 SDDM, tinydm, greetd avec connexion automatique, et Phosh lancé directement
 par phosh.service (Librem 5). Si le bureau choisi ne
 démarre pas, le précédent est remis automatiquement.
""".encode()

postinst = (b"#!/bin/sh\nset -e\nmkdir -p /var/lib/bascule-bureau\n"
            # 0.2.0 : le reglage s'appelait 90-... ; le bureau choisi est conserve.
            b"d=/etc/systemd/system/phosh.service.d\n"
            b"if [ -f $d/90-bascule-bureau.conf ]; then\n"
            b"    mv -f $d/90-bascule-bureau.conf $d/zz-bascule-bureau.conf\n"
            b"    sed -i 's/90-bascule-bureau/zz-bascule-bureau/g' /var/lib/bascule-bureau/fin-bureau || true\n"
            b"    systemctl daemon-reload || true\nfi\n"
            b"if command -v gtk-update-icon-cache >/dev/null 2>&1; then gtk-update-icon-cache -q -t /usr/share/icons/hicolor || true; fi\n"
            b"exit 0\n")
postrm = b"#!/bin/sh\nset -e\nif [ \"$1\" = purge ]; then rm -rf /var/lib/bascule-bureau; fi\nexit 0\n"
# Désinstallation : Phosh doit revenir si c'est phosh.service qui lançait le bureau choisi.
prerm = (b"#!/bin/sh\nset -e\nif [ \"$1\" = remove ]; then\n"
         b"    f=/etc/systemd/system/phosh.service.d/zz-bascule-bureau.conf\n"
         b"    if [ -f $f ]; then rm -f $f; rmdir ${f%/*} 2>/dev/null || true; systemctl daemon-reload || true; fi\n"
         b"fi\nexit 0\n")
md5sums = "".join(f"{hashlib.md5(c).hexdigest()}  {p}\n" for p, (c, _) in sorted(data.items())).encode()


def tar_gz(entrees):
    """entrees : liste (chemin, contenu|None pour dossier, mode)."""
    buf = io.BytesIO()
    with gzip.GzipFile(fileobj=buf, mode="wb", mtime=MAINTENANT) as gz:
        with tarfile.open(fileobj=gz, mode="w", format=tarfile.GNU_FORMAT) as tar:
            for chemin, contenu, mode in entrees:
                ti = tarfile.TarInfo("./" + chemin if chemin else ".")
                ti.uid = ti.gid = 0
                ti.uname = ti.gname = "root"
                ti.mtime = MAINTENANT
                ti.mode = mode
                if contenu is None:
                    ti.type = tarfile.DIRTYPE
                    tar.addfile(ti)
                else:
                    ti.size = len(contenu)
                    tar.addfile(ti, io.BytesIO(contenu))
    return buf.getvalue()


# dossiers parents, dans l'ordre
dossiers = sorted({os.path.dirname(p)[: i] for p in data for i in
                   [m.end() for m in re.finditer(r"/|$", os.path.dirname(p))]} - {""})
data_tar = tar_gz([("", None, 0o755)] + [(d, None, 0o755) for d in dossiers]
                  + [(p, c, m) for p, (c, m) in sorted(data.items())])
control_tar = tar_gz([("", None, 0o755), ("control", control, 0o644), ("md5sums", md5sums, 0o644),
                      ("postinst", postinst, 0o755), ("prerm", prerm, 0o755), ("postrm", postrm, 0o755)])


def membre_ar(nom, contenu):
    entete = f"{nom:<16}{MAINTENANT:<12}{0:<6}{0:<6}{'100644':<8}{len(contenu):<10}`\n".encode()
    assert len(entete) == 60
    return entete + contenu + (b"\n" if len(contenu) % 2 else b"")


sortie = os.path.join(ICI, f"{NOM}_{VERSION}_all.deb")
with open(sortie, "wb") as f:
    f.write(b"!<arch>\n")
    f.write(membre_ar("debian-binary", b"2.0\n"))
    f.write(membre_ar("control.tar.gz", control_tar))
    f.write(membre_ar("data.tar.gz", data_tar))
print(sortie)
