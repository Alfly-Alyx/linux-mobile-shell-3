# Claviers - partie sans interface (testable seule)
# Licence MIT
"""Change de clavier visuel (programme) et de style de clavier a chaud sous Phosh.

Principe : gnome-session lance toujours le clavier par defaut (phosh-osk-stub
--allow-replacement). L'appli lance le clavier choisi dans une unite systemd
--user temporaire (claviers-osk.service) qui prend le nom D-Bus sm.puri.OSK0
avec --replace. Pour revenir au clavier d'origine, on arrete l'unite : le
clavier de gnome-session reprend la main. Rien ne ferme la session.
"""
import json
import os
import re
import shlex
import shutil
import subprocess
import time

APP_ID = "io.github.alfly_alyx.Claviers"
VERSION = "1.2.0"
SYS_DIR = os.environ.get("CLAVIERS_SYS_DIR", "/usr/share/claviers")
HELPER = os.environ.get("CLAVIERS_HELPER", "/usr/libexec/claviers-root")
HOME = os.path.expanduser("~")
DATA = os.path.join(os.environ.get("XDG_DATA_HOME", os.path.join(HOME, ".local/share")), "claviers")
CONF = os.path.join(os.environ.get("XDG_CONFIG_HOME", os.path.join(HOME, ".config")), "claviers")
USER_STYLES = os.path.join(DATA, "styles")
OVERLAY = os.path.join(DATA, "overlay")
STATE = os.path.join(CONF, "etat.json")
UNIT = "claviers-osk"
OSK_BUS = "sm.puri.OSK0"
LAYOUT_RES = "/sm/puri/phosh/osk-stub/layouts"
STUB_DESKTOP = "/usr/share/phosh-osk-stub/sm.puri.Phosh.OskStub.desktop"
LEVELS = ("", "shift", "opt", "opt+shift")
MAX_ROWS = 4  # phosh-osk-stub 0.34 plante au-dela de 4 rangees
# Unites laissees par l'ancien script clavier-terminal-fr.sh / keyboard-switcher
OLD_UNIT_PATTERNS = ("clavier-terminal-fr*", "keyboard-switcher*", "clavier-sailfish-fr*")
# Lanceur perso du clavier (ex. clavier Sailfish FR) : lu, jamais modifie
USER_OSK_DESKTOP = os.path.join(HOME, ".local/share/applications/sm.puri.OSK0.desktop")
LAUNCHER_STYLE = "lanceur-perso"
# Copie, pour Phosh, du clavier de Linux Mobile Shell 3. Dans ce bureau, c'est deja « Standard ».
GNOME_STYLE = "gnome-shell-2"

# Programmes de clavier visuel compatibles avec Phosh (depots PureOS crimson)
PROGRAMMES = [
    {
        "id": "phosh-osk-stub",
        "nom": "Clavier Phosh (Stevia)",
        "paquet": "phosh-osk-stub",
        "binaire": "/usr/bin/phosh-osk-stub",
        "args": ["--replace", "--allow-replacement"],
        "base": True,
        "styles": True,
        "resume": "Clavier d'origine du téléphone. Appui long pour les accents, "
                  "barre de raccourcis, glisser sur Espace pour le curseur. "
                  "Accepte les styles de l'onglet Styles.",
    },
    {
        "id": "squeekboard",
        "nom": "Squeekboard",
        "paquet": "squeekboard",
        "binaire": "/usr/bin/squeekboard",
        "args": [],
        "base": False,
        "styles": False,
        "resume": "Clavier historique du Librem 5 (Purism). Touches plus grandes, "
                  "rangée de chiffres séparée, dispositions en fichiers YAML.",
    },
]

# Sous GNOME Shell, le clavier fait partie du bureau : l'appli ne change que son style.
CLAVIER_GNOME = {
    "id": "gnome", "nom": "Clavier de GNOME", "paquet": "gnome-shell", "binaire": "", "args": [],
    "base": True, "styles": True,
    "resume": "Clavier intégré au bureau. Il ne se remplace pas, mais il accepte les styles de "
              "l'onglet Styles. Squeekboard et Stevia se choisissent sous Phosh.",
}


class ClaviersError(Exception):
    pass


def sous_gnome():
    noms = os.environ.get("XDG_CURRENT_DESKTOP", "").split(":")
    return "GNOME" in noms and "Phosh" not in noms


def gnome_accepte_styles():
    """Vrai si le bureau a le module claviersStyles.js, qui pose ce fichier tant qu'il tourne."""
    return os.path.exists(os.path.join(os.environ.get("XDG_RUNTIME_DIR", ""), "claviers-gnome"))


def programmes():
    return [CLAVIER_GNOME] if sous_gnome() else PROGRAMMES


# ---------------------------------------------------------------- outils
def run(cmd, timeout=30, check=False):
    p = subprocess.run(cmd, capture_output=True, text=True, timeout=timeout)
    if check and p.returncode != 0:
        raise ClaviersError((p.stderr or p.stdout).strip() or f"échec : {' '.join(cmd)}")
    return p


def load_state():
    try:
        with open(STATE, encoding="utf-8") as f:
            st = json.load(f)
            if isinstance(st, dict):
                return st
    except (OSError, ValueError):
        pass
    return {}


def save_state(st):
    os.makedirs(CONF, exist_ok=True)
    tmp = STATE + ".tmp"
    with open(tmp, "w", encoding="utf-8") as f:
        json.dump(st, f, ensure_ascii=False, indent=2)
    os.replace(tmp, STATE)


def save_choice(prog_id, style_id):
    """Choix fait sous Phosh ; celui fait sous GNOME est garde a part."""
    st = load_state()
    st.update(programme=prog_id, style=style_id)
    if style_id == GNOME_STYLE:
        # Sans choix fait sous GNOME, le bureau reprend celui de Phosh : il a deja ce clavier.
        st.setdefault("style_gnome", "standard")
    save_state(st)


def current_choice():
    st = load_state()
    if sous_gnome():
        return "gnome", st.get("style_gnome", st.get("style", "standard"))
    defaut = LAUNCHER_STYLE if (not st.get("programme") and launcher_overlays()) else "standard"
    return st.get("programme", "phosh-osk-stub"), st.get("style", defaut)


# ---------------------------------------------------------------- programmes
def programme(pid):
    for p in [*PROGRAMMES, CLAVIER_GNOME]:
        if p["id"] == pid:
            return p
    raise ClaviersError(f"programme inconnu : {pid}")


def is_installed(p):
    if p["id"] == "gnome":
        return True
    if not os.path.exists(p["binaire"]):
        return False
    r = run(["dpkg-query", "-W", "-f=${Status}", p["paquet"]])
    return r.returncode == 0 and "install ok installed" in r.stdout


def candidate_version(p):
    """Version disponible dans les depots (sans telecharger), ou None."""
    r = run(["apt-cache", "policy", p["paquet"]])
    m = re.search(r"Candidat\s*:\s*(\S+)|Candidate:\s*(\S+)", r.stdout)
    if not m:
        return None
    v = m.group(1) or m.group(2)
    return None if v.startswith("(") else v


def installed_version(p):
    r = run(["dpkg-query", "-W", "-f=${Version}", p["paquet"]])
    return r.stdout.strip() if r.returncode == 0 else None


def helper_cmd(action, paquet):
    """Commande root (pkexec) pour installer / retirer un programme de clavier."""
    if paquet == CLAVIER_GNOME["paquet"]:
        raise ClaviersError("Le clavier de GNOME fait partie du bureau.")
    if action not in ("installer", "retirer"):
        raise ClaviersError("action inconnue")
    programme(paquet)  # liste blanche
    if paquet == "phosh-osk-stub" and action == "retirer":
        raise ClaviersError("Le clavier d'origine ne peut pas être retiré.")
    return ["pkexec", HELPER, action, paquet]


# ---------------------------------------------------------------- styles
def _style_dirs():
    return [(os.path.join(SYS_DIR, "styles"), False), (USER_STYLES, True)]


def list_styles():
    """Liste des styles : standard + fournis + importes."""
    out = [{"id": "standard", "nom": "Standard", "description":
            "Le clavier d'origine, sans modification.", "fichier": None, "perso": False}]
    seen = {"standard"}
    ov = launcher_overlays()
    if ov and not (sous_gnome() and not launcher_layout_file(ov)):
        out.append({"id": LAUNCHER_STYLE, "nom": launcher_style_name(ov),
                    "description": "Le clavier installé à part sur ce téléphone (son lanceur "
                    "personnel). Claviers le lance tel quel, avec sa disposition et son apparence.",
                    "fichier": launcher_layout_file(ov), "perso": False, "overlays": ov})
        seen.add(LAUNCHER_STYLE)
    for d, perso in _style_dirs():
        meta = {}
        try:
            with open(os.path.join(d, "styles.json"), encoding="utf-8") as f:
                meta = {m["id"]: m for m in json.load(f).get("styles", [])}
        except (OSError, ValueError, KeyError, TypeError):
            meta = {}
        try:
            names = sorted(os.listdir(d))
        except OSError:
            continue
        for fn in names:
            if not fn.endswith(".json") or fn == "styles.json":
                continue
            sid = fn[:-5]
            if sid in seen or (sid == GNOME_STYLE and not perso and sous_gnome()):
                continue
            path = os.path.join(d, fn)
            try:
                data = load_layout(path)
            except ClaviersError:
                continue
            m = meta.get(sid, {})
            out.append({"id": sid, "nom": m.get("nom") or data.get("name") or sid,
                        "description": m.get("description", "Style importé." if perso else ""),
                        "fichier": path, "perso": perso})
            seen.add(sid)
    return out


def launcher_overlays():
    """Valeur G_RESOURCE_OVERLAYS du lanceur perso ~/.local/share/applications/sm.puri.OSK0.desktop."""
    try:
        with open(USER_OSK_DESKTOP, encoding="utf-8") as f:
            for line in f:
                if line.startswith("Exec="):
                    try:
                        words = shlex.split(line[5:].strip())
                    except ValueError:
                        return None
                    for w in words:
                        if w.startswith("G_RESOURCE_OVERLAYS="):
                            return w.split("=", 1)[1] or None
                    return None
    except OSError:
        pass
    return None


def _overlay_dir(ov, res):
    for part in ov.split(":"):
        if "=" in part:
            k, v = part.split("=", 1)
            if k.rstrip("/") == res:
                return v
    return None


def launcher_layout_file(ov):
    d = _overlay_dir(ov, LAYOUT_RES)
    if d:
        for name in input_layout_names():
            f = os.path.join(d, name + ".json")
            if os.path.exists(f):
                return f
    return None


def launcher_style_name(ov):
    if "sailfish" in ov.lower():
        return "Sailfish FR (installé à part)"
    f = launcher_layout_file(ov)
    if f:
        try:
            with open(f, encoding="utf-8") as fh:
                n = json.load(fh).get("name")
                if n:
                    return f"{n} (installé à part)"
        except (OSError, ValueError):
            pass
    return "Clavier installé à part"


def style(sid):
    for s in list_styles():
        if s["id"] == sid:
            return s
    raise ClaviersError(f"style introuvable : {sid}")


def load_layout(path):
    try:
        with open(path, encoding="utf-8") as f:
            data = json.load(f)
    except (OSError, ValueError) as e:
        raise ClaviersError(f"fichier illisible : {e}")
    validate_layout(data)
    return data


def validate_layout(data):
    """Verifie qu'une disposition est utilisable par phosh-osk-stub 0.34."""
    if not isinstance(data, dict) or not isinstance(data.get("levels"), list):
        raise ClaviersError("ce n'est pas une disposition de clavier Phosh (pas de « levels »)")
    found = set()
    for lv in data["levels"]:
        if not isinstance(lv, dict):
            raise ClaviersError("niveau invalide")
        name = lv.get("level")
        if name not in LEVELS:
            raise ClaviersError(f"niveau inconnu : {name!r}")
        found.add(name)
        rows = lv.get("rows")
        if not isinstance(rows, list) or not rows:
            raise ClaviersError(f"niveau {name!r} : pas de rangées")
        if len(rows) > MAX_ROWS:
            raise ClaviersError(f"niveau {name!r} : {len(rows)} rangées, le clavier "
                                f"en accepte {MAX_ROWS} au plus (au-delà il plante)")
        for row in rows:
            if not isinstance(row, list) or not row:
                raise ClaviersError(f"niveau {name!r} : rangée vide ou invalide")
            for key in row:
                if isinstance(key, list):
                    if not key or not all(isinstance(k, str) and k for k in key):
                        raise ClaviersError(f"niveau {name!r} : touche invalide {key!r}")
                elif isinstance(key, dict):
                    if not (key.get("symbol") or key.get("label")):
                        raise ClaviersError(f"niveau {name!r} : touche spéciale sans symbole")
                else:
                    raise ClaviersError(f"niveau {name!r} : touche invalide {key!r}")
    if "" not in found:
        raise ClaviersError("il manque le niveau de base")


def import_style(path, nom=None):
    data = load_layout(path)
    base = re.sub(r"[^a-z0-9-]+", "-", (nom or data.get("name") or
                                        os.path.splitext(os.path.basename(path))[0]).lower()).strip("-") or "style"
    sid = base
    existing = {s["id"] for s in list_styles()}
    i = 2
    while sid in existing:
        sid = f"{base}-{i}"
        i += 1
    os.makedirs(USER_STYLES, exist_ok=True)
    dest = os.path.join(USER_STYLES, sid + ".json")
    with open(dest, "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    if nom:
        meta_path = os.path.join(USER_STYLES, "styles.json")
        try:
            with open(meta_path, encoding="utf-8") as f:
                meta = json.load(f)
        except (OSError, ValueError):
            meta = {"styles": []}
        meta.setdefault("styles", []).append({"id": sid, "nom": nom, "description": "Style importé."})
        with open(meta_path, "w", encoding="utf-8") as f:
            json.dump(meta, f, ensure_ascii=False, indent=2)
    return sid


def delete_style(sid):
    s = style(sid)
    if not s["perso"]:
        raise ClaviersError("Seuls les styles importés peuvent être supprimés.")
    os.remove(s["fichier"])
    if current_choice()[1] == sid:
        apply("gnome" if sous_gnome() else "phosh-osk-stub", "standard")


def input_layout_names():
    """Noms des dispositions lues par phosh-osk-stub pour les sources de saisie (fr, us, fr+oss...)."""
    names = []
    r = run(["gsettings", "get", "org.gnome.desktop.input-sources", "sources"])
    for kind, ident in re.findall(r"\('(\w+)',\s*'([^']+)'\)", r.stdout):
        if kind == "xkb":
            names.append(ident)
            names.append(ident.split("+")[0])
    if not names:
        names = ["fr"]
    out = []
    for n in names:
        if n not in out:
            out.append(n)
    return out


def write_overlay(sid):
    """Prepare le dossier lu par phosh-osk-stub a la place de ses dispositions."""
    shutil.rmtree(OVERLAY, ignore_errors=True)
    os.makedirs(OVERLAY, exist_ok=True)
    data = load_layout(style(sid)["fichier"])
    for name in input_layout_names():
        with open(os.path.join(OVERLAY, name + ".json"), "w", encoding="utf-8") as f:
            json.dump(data, f, ensure_ascii=False)
    return OVERLAY


# ---------------------------------------------------------------- bascule a chaud
def _systemctl(*args, timeout=20):
    return run(["systemctl", "--user", *args], timeout=timeout)


def osk_owner_pid():
    r = run(["busctl", "--user", "status", OSK_BUS], timeout=10)
    m = re.search(r"^PID=(\d+)", r.stdout, re.M)
    return int(m.group(1)) if m else None


def unit_main_pid():
    r = _systemctl("show", "-p", "MainPID", "--value", UNIT + ".service")
    try:
        return int(r.stdout.strip() or 0)
    except ValueError:
        return 0


def stop_unit():
    _systemctl("stop", UNIT + ".service")
    _systemctl("reset-failed", UNIT + ".service")


def cleanup_old_units():
    """Arrete les claviers temporaires laisses par les anciens essais."""
    r = _systemctl("list-units", "--plain", "--no-legend", "--all", *OLD_UNIT_PATTERNS)
    for line in r.stdout.splitlines():
        unit = line.split()[0] if line.split() else ""
        if unit.endswith(".service"):
            _systemctl("stop", unit)
            _systemctl("reset-failed", unit)


def _wait_owner(predicate, timeout=6.0):
    end = time.time() + timeout
    while time.time() < end:
        pid = osk_owner_pid()
        if pid and predicate(pid):
            return pid
        time.sleep(0.3)
    return None


def apply_gnome(style_id):
    """Enregistre le style ; claviersStyles.js, dans GNOME Shell, le prend aussitot."""
    if not gnome_accepte_styles():
        raise ClaviersError("Le clavier de ce bureau GNOME n'accepte pas les styles.")
    s = style(style_id)
    st = load_state()
    st["style_gnome"] = style_id
    st.pop("fichier", None)
    if style_id == LAUNCHER_STYLE:
        load_layout(s["fichier"])   # refuse un fichier illisible avant d'enregistrer
        st["fichier"] = s["fichier"]
    save_state(st)
    return f"Clavier de GNOME, style {s['nom']}."


def apply(prog_id, style_id="standard", delai=40):
    """Active a chaud le programme et le style demandes. Renvoie un message."""
    if sous_gnome():
        if prog_id != "gnome":
            raise ClaviersError(f"{programme(prog_id)['nom']} ne marche que sous Phosh.")
        return apply_gnome(style_id)
    p = programme(prog_id)
    if not is_installed(p):
        raise ClaviersError(f"{p['nom']} n'est pas installé.")
    if style_id != "standard":
        if not p["styles"]:
            raise ClaviersError(f"Les styles ne s'appliquent pas à {p['nom']}.")
        style(style_id)
    cleanup_old_units()
    stop_unit()
    if p["base"] and style_id == "standard" and not launcher_overlays():
        # le clavier lance par gnome-session reprend le nom D-Bus
        save_choice(prog_id, style_id)
        shutil.rmtree(OVERLAY, ignore_errors=True)
        if not _wait_owner(lambda pid: True):
            raise ClaviersError("Aucun clavier n'a repris la main. Fermez puis rouvrez la session.")
        return f"{p['nom']} actif, style Standard."
    cmd = ["systemd-run", "--user", "--collect", "--quiet", f"--unit={UNIT}",
           f"--description=Clavier visuel choisi dans Claviers ({p['nom']})"]
    if style_id == LAUNCHER_STYLE:
        ov = launcher_overlays()
        if not ov:
            raise ClaviersError("Le clavier installé à part n'existe plus.")
        cmd.append(f"--setenv=G_RESOURCE_OVERLAYS={ov}")
    elif style_id != "standard":
        cmd.append(f"--setenv=G_RESOURCE_OVERLAYS={LAYOUT_RES}={write_overlay(style_id)}")

    cmd += [p["binaire"], *p["args"]]
    run(cmd, check=True)
    # Juste apres l'ouverture de session, le clavier peut mettre environ 25 s a s'ouvrir.
    pid = _wait_owner(lambda pid: pid == unit_main_pid(), timeout=delai)
    if not pid:
        stop_unit()
        _wait_owner(lambda pid: True, timeout=4)
        raise ClaviersError(f"{p['nom']} n'a pas pris la main ; le clavier précédent est revenu.")
    save_choice(prog_id, style_id)
    s = style(style_id)["nom"] if style_id != "standard" else "Standard"
    return f"{p['nom']} actif" + (f", style {s}." if p["styles"] else ".")


def restore(wait=30):
    """Au demarrage de la session : remet le choix enregistre."""
    if sous_gnome() or not load_state().get("programme"):
        return "rien à faire"
    prog_id, style_id = current_choice()
    if prog_id == "phosh-osk-stub" and style_id == "standard" and not launcher_overlays():
        return "rien à faire"
    # attendre que gnome-session ait lance le clavier d'origine
    end = time.time() + wait
    while time.time() < end and not osk_owner_pid():
        time.sleep(1)
    # En cas d'echec, le clavier d'origine reste la et le choix est garde pour la prochaine session.
    return apply(prog_id, style_id, delai=180)


def reset_all():
    """Remet tout d'origine (clavier, style, fichiers de l'appli)."""
    if not sous_gnome():
        cleanup_old_units()
        stop_unit()
    shutil.rmtree(OVERLAY, ignore_errors=True)
    try:
        os.remove(STATE)
    except OSError:
        pass
    return "Clavier d'origine remis."


def status():
    prog_id, style_id = current_choice()
    return {
        "programme": prog_id,
        "style": style_id,
        **({"styles_acceptes": gnome_accepte_styles()} if sous_gnome() else
           {"unite_active": unit_main_pid() > 0, "proprietaire_pid": osk_owner_pid()}),
    }
