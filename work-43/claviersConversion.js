// Convertit un style de l'appli « Claviers » (format phosh-osk-stub) en disposition du clavier
// de GNOME Shell. Aucune dépendance : sert tel quel en 43, et en 48/49 avec un « export ».

// Touches spéciales des styles -> keyval X11 (GNOME 43 lit la chaîne en hexadécimal).
var TOUCHES = {
    KEY_TAB: '0xff09', KEY_ENTER: '0xff0d', KEY_ESC: '0xff1b', KEY_BACKSPACE: '0xff08', KEY_DELETE: '0xffff',
    KEY_INSERT: '0xff63', KEY_HOME: '0xff50', KEY_LEFT: '0xff51', KEY_UP: '0xff52', KEY_RIGHT: '0xff53',
    KEY_DOWN: '0xff54', KEY_PAGEUP: '0xff55', KEY_PAGEDOWN: '0xff56', KEY_END: '0xff57',
    KEY_F1: '0xffbe', KEY_F2: '0xffbf', KEY_F3: '0xffc0', KEY_F4: '0xffc1', KEY_F5: '0xffc2', KEY_F6: '0xffc3',
    KEY_F7: '0xffc4', KEY_F8: '0xffc5', KEY_F9: '0xffc6', KEY_F10: '0xffc7', KEY_F11: '0xffc8', KEY_F12: '0xffc9',
};
var MODIFICATEURS = {KEY_LEFTCTRL: '0xffe3', KEY_LEFTALT: '0xffe9'};
var NIVEAUX = ['', 'shift', 'opt', 'opt+shift'];
var estLettre = texte => texte.toLowerCase() !== texte.toUpperCase();

function convertirTouche(touche) {
    if (Array.isArray(touche)) {
        let strings = touche.filter(s => typeof s === 'string' && s.length > 0);
        if (!strings.length) return null;
        // Dans les listes d'accents, « % » n'est qu'un repère d'ordre hérité d'Android.
        if (estLettre(strings[0])) strings = strings.filter(s => s !== '%');
        return {strings: strings.filter((s, i) => strings.indexOf(s) === i)};
    }
    if (!touche || typeof touche !== 'object') return null;
    const {symbol, label} = touche;
    if (MODIFICATEURS[symbol]) return {label: label || symbol, action: 'modifier', keyval: MODIFICATEURS[symbol]};
    if (TOUCHES[symbol]) return {label: label || symbol.slice(4), keyval: TOUCHES[symbol]};
    if (typeof symbol === 'string' && symbol.length > 0 && !symbol.startsWith('KEY_')) return {strings: [symbol]};
    return null;
}

var estEspace = touche => touche.strings?.[0] === ' ';
var versNiveau = (level, label, width) => ({action: 'levelSwitch', label, level, width});
var majuscule = (level, width) => ({action: 'levelSwitch', iconName: 'keyboard-shift-symbolic', level, width});
var effacer = width => ({action: 'delete', iconName: 'edit-clear-symbolic', width});
var entree = width => ({iconName: 'keyboard-enter-symbolic', keyval: '0xff0d', width});
var cacher = width => ({action: 'hide', iconName: 'keyboard-hide-symbolic', width});

// Largeurs par quarts de touche : c'est le pas de la grille de GNOME.
// Un libellé long (« Échap », « PgPréc ») serait coupé sur une touche simple.
var largeur = touche => { const n = touche.label?.length ?? 0; return n > 5 ? 1.75 : n > 3 ? 1.5 : 1; };
var somme = ligne => ligne.reduce((total, touche) => total + largeur(touche), 0);
function convertirNiveau(source, numero, noms) {
    const lignes = source.rows.map(r => r.map(convertirTouche).filter(Boolean)).filter(r => r.length);
    let bas = lignes.length && lignes[lignes.length - 1].some(estEspace) ? lignes.pop() : [{strings: [' ']}];
    while (lignes.length < 2) lignes.push([]);

    const maj = numero === 0 ? largeur => majuscule(1, largeur)
        : numero === 1 ? largeur => majuscule(0, largeur)
            : numero === 2 ? largeur => versNiveau(3, noms.suite, largeur) : largeur => versNiveau(2, noms.retour, largeur);
    const autre = largeur => numero < 2 ? versNiveau(2, noms.symboles, largeur) : versNiveau(0, noms.base, largeur);
    const plusLongue = Math.max(...lignes.map(r => r.length), bas.length);

    // Peu de touches (pavé numérique) : grosses touches alignées, commandes dans une colonne à droite.
    if (plusLongue <= 6) {
        const commandes = [effacer, entree, maj];
        const colonnes = lignes.map((ligne, i) => [...ligne.map(t => ({...t, width: 2})),
            ...i < 3 ? [commandes[i](2)] : []]);
        for (let i = lignes.length; i < 3; i++) colonnes[colonnes.length - 1].push(commandes[i](2));
        return {level: source.level, mode: source.mode,
            rows: [...colonnes, [...bas.map(t => ({...t, width: estEspace(t) ? 1.5 : 2})), autre(1.5), cacher(1)]]};
    }

    const milieu = lignes[lignes.length - 1];
    const total = Math.max(10, ...lignes.slice(0, -1).map(somme), somme(milieu) + 2.5, somme(bas) + 5);
    const cols = Math.ceil(total);
    // Majuscule et Effacer se partagent la place que les lettres laissent.
    const cote = Math.min(2, Math.floor((cols - somme(milieu)) / 2 * 4) / 4);
    const rows = lignes.slice(0, -1).map(r => r.map(t => ({...t, width: largeur(t)})));
    rows.push([maj(cote), ...milieu.map(t => ({...t, width: largeur(t)})), effacer(cote)]);
    const espace = cols - 4 - (somme(bas) - 1);
    rows.push([autre(1.5), cacher(1), ...bas.map(t => ({...t, width: estEspace(t) ? espace : largeur(t)})), entree(1.5)]);
    return {level: source.level, mode: source.mode, rows};
}

// Renvoie {locale, name, levels} avec toujours quatre niveaux (GNOME les numérote 0 à 3),
// ou lève une erreur si le style n'est pas utilisable.
function convertir(style) {
    if (!Array.isArray(style?.levels)) throw new Error('style sans « levels »');
    const trouve = {};
    for (const niveau of style.levels) {
        if (NIVEAUX.includes(niveau?.level) && Array.isArray(niveau.rows) && niveau.rows.every(Array.isArray))
            trouve[niveau.level] = niveau;
    }
    if (!trouve['']) throw new Error('style sans niveau de base');
    trouve['shift'] ??= trouve[''];
    trouve['opt'] ??= trouve[''];
    trouve['opt+shift'] ??= trouve['opt'];
    // Un pavé numérique a ses lettres derrière la touche des symboles.
    const lettres = niveau => niveau.rows.flat().filter(t => Array.isArray(t) && typeof t[0] === 'string' && estLettre(t[0])).length > 9;
    const inverse = !lettres(trouve['']) && lettres(trouve['opt']);
    const noms = inverse ? {base: '123', symboles: 'ABC', suite: '⇧', retour: '⇧'}
        : {base: 'ABC', symboles: '?123', suite: '=/<', retour: '?123'};
    return {locale: style.locale ?? '', name: style.name ?? '',
        levels: NIVEAUX.map((level, i) => ({...convertirNiveau(trouve[level], i, noms), level}))};
}

// Vrai si le style fournit Tab et Échap : il peut alors remplacer le clavier du Terminal.
function pourTerminal(style) {
    const symboles = style.levels.flatMap(n => n.rows.flat()).map(t => t?.symbol);
    return symboles.includes('KEY_TAB') && symboles.includes('KEY_ESC');
}
