// Clavier francais choisi par Alyx le 19/12/2026 : c cedille a la place de la
// 2e touche Maj ; chiffres en grille alignee, sans ce qui est deja sur la page
// des lettres (' , . emoji, langue). Restent espace, effacer, entree et masquer.
// Meme texte en 43, 48 et 49 (la derniere ligne change) : les niveaux sont
// numerotes en 43 et nommes ensuite, et les icones n'ont pas le meme nom.
// Chaque rangee fait 11,5 unites ; GNOME n'accepte que des multiples de 0,5.
const DIGITS = ['1234567890', '@#€%&-+()_', '*":;!?', '/'];
const SIGNS = ['`~|•√Π÷×¶∆', '£¥$¢^°={}\\', '©®™℅[]', '<>'];
// La virgule et le point servent dans un nombre : appui long sur le signe voisin.
const EXTRA = {';': [','], ':': ['.', '…']};

// Rend une disposition inconnue telle quelle : une mise a jour de GNOME ne casse rien.
function adaptModel(model) {
    const [lower, upper, digits, signs] = model?.levels ?? [];
    if (model?.locale !== 'fr' || !signs) return model;
    const isShift = key => key?.action === 'levelSwitch' && key.iconName?.endsWith('-shift-symbolic');
    for (const level of [lower, upper])
        if (level.rows?.length !== 4 || !isShift(level.rows[2].at(-1)) || !isShift(level.rows[2][0])) return model;

    const known = new Map([...digits.rows, ...signs.rows].flat().filter(k => k.strings?.length).map(k => [k.strings[0], k]));
    const keys = (text, width = 1) => [...text].map(t =>
        ({strings: [...known.get(t)?.strings ?? [t], ...EXTRA[t] ?? []], width}));
    const action = (name, width) => ({...lower.rows.flat().find(k => k.action === name), width});
    const enter = () => ({...lower.rows[1].at(-1), width: 1.5});
    const named = typeof lower.rows[2][0].level === 'string';
    const go = (label, index, width) =>
        ({action: 'levelSwitch', label, level: named ? model.levels[index].level : index, width});

    lower.rows[2].splice(-1, 1, {strings: ['ç'], width: 1.5});
    upper.rows[2].splice(-1, 1, {strings: ['Ç'], width: 1.5});
    const page = (signs_, other, last) => [
        [...keys(signs_[0]), action('delete', 1.5)],
        [...keys(signs_[1]), enter()],
        [other, ...keys(signs_[2], 1.5)],
        [go('ABC', 0, 2), ...last, action('hide', 2)]];
    digits.rows = page(DIGITS, go('=/<', 3, 2.5), [...keys('/', 1.5), ...keys(' ', 6)]);
    const [less, more] = keys('<>', 1.5);
    signs.rows = page(SIGNS, go('?123', 2, 2.5), [less, ...keys(' ', 4.5), more]);
    return model;
}
export const adapt = adaptModel;
