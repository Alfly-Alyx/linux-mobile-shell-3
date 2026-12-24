# Genere les styles fournis avec Claviers a partir de fr.json (phosh-osk-stub 0.34)
import copy
import json
import os
import sys

OUT = sys.argv[1]
fr = json.load(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "fr.json"), encoding="utf-8"))
L = {lv["level"]: lv for lv in fr["levels"]}
DIGITS = list("1234567890")


def K(*s):
    return list(s)


def sym(symbol, label, style=None):
    d = {"symbol": symbol, "label": label}
    if style:
        d["style"] = style
    return d


def with_first_popup(row, extras):
    """Ajoute un caractere en tete des appuis longs (juste apres la touche)."""
    out = []
    for key, extra in zip(row, extras):
        k = list(key)
        if extra and extra not in k:
            k.insert(1, extra)
        out.append(k)
    return out


def level(name, mode, rows):
    return {"level": name, "mode": mode, "rows": rows}


def layout(name, levels):
    return {"levels": levels, "locale": "fr", "name": name}


styles = {}

# ---------------------------------------------------------------- Android
base = copy.deepcopy(L[""]["rows"])
shift = copy.deepcopy(L["shift"]["rows"])
r2 = ["@", "#", "€", "_", "&", "-", "+", "(", ")", "/"]
r3 = ["*", "\"", "ç", ":", ";", "!", "?"]
for rows in (base, shift):
    rows[0] = with_first_popup(rows[0], DIGITS)
    rows[1] = with_first_popup(rows[1], r2)
    rows[2] = with_first_popup(rows[2], r3)
    rows[3] = [K(",", ";", "😀", "🙂", "😉", "👍", "❤"), K(" "), K(".", "?", "!", ",", "-", ":", "'", "@", "…")]
styles["android"] = (
    "Façon Android",
    "Chiffres et symboles à l'appui long sur les lettres, comme les claviers Android "
    "(appui long sur « a » = 1, sur « q » = @…). Emoji à l'appui long sur la virgule.",
    layout("Façon Android", [level("", "default", base), level("shift", "latched", shift),
                             copy.deepcopy(L["opt"]), copy.deepcopy(L["opt+shift"])]))

# ---------------------------------------------------------------- Terminal facon Sailfish
TAB = sym("KEY_TAB", "⭾", "sys")
ESC = sym("KEY_ESC", "Échap", "sys")


def term_letters(upper):
    r1 = [K(c) for c in "azertyuiop"]
    r1 = with_first_popup(r1, DIGITS)
    r2 = [TAB] + [K(c) for c in "qsdfghjklm"]
    r3 = [ESC] + [K(c) for c in "wxcvbn"]
    r2[1:] = with_first_popup(r2[1:], ["{", "}", "[", "]", "(", ")", "<", ">", "=", "$"])
    r3[1:] = with_first_popup(r3[1:], ["~", "`", "^", "'", "\"", "&"])
    if upper:
        for row in (r1, r2, r3):
            for k in row:
                if isinstance(k, list):
                    k[0] = k[0].upper()
    r4 = [K("-", "_", "+", "="), K("/", "\\", "~"), K(" "), K("|", "&", ">", "<"), K(".", ":", ";", ",", "*", "?")]
    return [r1, r2, r3, r4]


term_opt = [
    [K(c) for c in "1234567890"],
    [TAB, K("!"), K("@"), K("#"), K("$"), K("%"), K("^"), K("&"), K("*"), K("("), K(")")],
    [ESC, K("-"), K("_"), K("="), K("+"), K("["), K("]"), K("{"), K("}")],
    [K("<"), K("|"), K(" "), K(">"), K(";", ":")],
]
term_optshift = [
    [sym(f"KEY_F{i}", f"F{i}") for i in range(1, 11)],
    [sym("KEY_HOME", "Début", "sys"), sym("KEY_PAGEUP", "PgPréc", "sys"), sym("KEY_UP", "↑", "sys"),
     sym("KEY_PAGEDOWN", "PgSuiv", "sys"), sym("KEY_END", "Fin", "sys"), K("~"), K("`"), K("'"), K("\"")],
    [sym("KEY_LEFT", "←", "sys"), sym("KEY_DOWN", "↓", "sys"), sym("KEY_RIGHT", "→", "sys"),
     sym("KEY_DELETE", "Suppr", "sys"), K("\\"), K("?"), K("!")],
    [K("<"), K(">"), K(" "), K(","), K(".")],
]
styles["terminal-sailfish"] = (
    "Terminal façon Sailfish",
    "Pour le Terminal : Tab et Échap sur le clavier, chiffres à l'appui long sur la rangée du haut, "
    "symboles de programmation partout, F1-F10 et flèches dans les symboles (?123 puis Maj).",
    layout("Terminal façon Sailfish", [level("", "default", term_letters(False)),
                                       level("shift", "latched", term_letters(True)),
                                       level("opt", "locked", term_opt),
                                       level("opt+shift", "locked", term_optshift)]))

# ---------------------------------------------------------------- Pave numerique
num = [
    [K("1"), K("2"), K("3"), K("+", "±"), K("-", "−")],
    [K("4"), K("5"), K("6"), K("*", "×"), K("/", "÷")],
    [K("7"), K("8"), K("9"), K("(", "["), K(")", "]")],
    [K(",", ";"), K("0"), K(" "), K(".", ":"), K("=", "%", "€")],
]
num_shift = [
    [K("!"), K("@"), K("#"), K("$"), K("%")],
    [K("^"), K("&"), K("|"), K("~"), K("\\")],
    [K("<"), K(">"), K("{"), K("}"), K("_")],
    [K("'"), K("\""), K(" "), K("?"), K("€")],
]
styles["pave-numerique"] = (
    "Pavé numérique",
    "Grosses touches de chiffres comme une calculatrice. La touche des symboles (?123) "
    "affiche les lettres AZERTY ; Maj donne les symboles.",
    layout("Pavé numérique", [level("", "default", num), level("shift", "latched", num_shift),
                              level("opt", "locked", copy.deepcopy(L[""]["rows"])),
                              level("opt+shift", "locked", copy.deepcopy(L["shift"]["rows"]))]))

# ---------------------------------------------------------------- Programmeur
pbase = copy.deepcopy(L[""]["rows"])
pshift = copy.deepcopy(L["shift"]["rows"])
for rows in (pbase, pshift):
    rows[0] = with_first_popup(rows[0], DIGITS)
    rows[1] = with_first_popup(rows[1], ["{", "}", "[", "]", "(", ")", "<", ">", "=", "$"])
    rows[2] = with_first_popup(rows[2], ["*", "&", "|", "!", "~", "`", "\""])
    rows[3] = [K(",", ";"), K("-", "_", "=", "+"), K(" "), K("/", "\\", "|"), K(".", ":", "!", "?", "#", "@")]
styles["programmeur"] = (
    "Programmeur",
    "Comme le clavier standard, avec - _ / \\ directement à côté d'Espace, chiffres à l'appui long "
    "sur la rangée du haut et accolades, crochets, parenthèses à l'appui long sur la rangée du milieu.",
    layout("Programmeur", [level("", "default", pbase), level("shift", "latched", pshift),
                           copy.deepcopy(L["opt"]), copy.deepcopy(L["opt+shift"])]))

# ---------------------------------------------------------------- Linux Mobile Shell 3
# Meme disposition que oskFrench.js dans la maquette GNOME (choix d'Alyx, 19/12/2026) :
# c cedille sur la page des lettres ; les pages de signes ne repetent pas ce qu'elle a deja.
_connus = {k[0]: k for lv in ("opt", "opt+shift") for r in L[lv]["rows"] for k in r}
_EN_PLUS = {";": [","], ":": [".", "…"]}


def touches(texte):
    return [K(*_connus.get(c, [c]), *_EN_PLUS.get(c, [])) for c in texte]


gbase = copy.deepcopy(L[""]["rows"])
gshift = copy.deepcopy(L["shift"]["rows"])
gbase[2].append(K("ç"))
gshift[2].append(K("Ç"))
styles["gnome-shell-2"] = (
    "Linux Mobile Shell 3",
    "Le clavier de Linux Mobile Shell 3 : touche ç à côté de l'apostrophe, pages de chiffres et de signes "
    "allégées. Virgule à l'appui long sur « ; », point à l'appui long sur « : ».",
    layout("Linux Mobile Shell 3", [
        level("", "default", gbase), level("shift", "latched", gshift),
        level("opt", "locked", [touches("1234567890"), touches("@#€%&-+()_"), touches("*\":;!?"), touches("/ ")]),
        level("opt+shift", "locked", [touches("`~|•√Π÷×¶∆"), touches("£¥$¢^°={}\\"), touches("©®™℅[]"),
                                      touches("< >")])]))

os.makedirs(OUT, exist_ok=True)
meta = []
for sid, (nom, desc, data) in styles.items():
    with open(os.path.join(OUT, sid + ".json"), "w", encoding="utf-8") as f:
        json.dump(data, f, ensure_ascii=False)
    meta.append({"id": sid, "nom": nom, "description": desc})
with open(os.path.join(OUT, "styles.json"), "w", encoding="utf-8") as f:
    json.dump({"styles": meta}, f, ensure_ascii=False, indent=2)
print("\n".join(sorted(styles)))
