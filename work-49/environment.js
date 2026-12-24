// Reglages de l'appli Environnement (demande d'Alyx, 24/12/2026). Un petit fichier texte
// par reglage dans ~/.config/linux-mobile-shell-3/ (comme ecran-eteindre depuis le 19/12) :
// rien a compiler, le meme sur toutes les distributions, et un fichier absent ou illisible
// donne le reglage d'origine. Les fichiers sont relus des qu'ils changent.
// Meme texte en 43 et 49 : seuls les imports et les exports changent.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';

const DIR = GLib.build_filenamev([GLib.get_user_config_dir(), 'linux-mobile-shell-3']);
// Le premier choix de chaque liste est celui d'origine.
const CHOICES = {
    'taille-dock': ['normale', 'petite', 'grande'],
    'dock-accueil': ['visible', 'cache'],
    'recherche': ['oui', 'non'],
    'taille-recherche': ['normale', 'petite', 'grande'],
    'ecran-eteindre': ['plasma', 'ubuntu', 'boutons', 'windows'],
};
const SIZES = {petite: 0, normale: 1, grande: 2};
// Taille personnalisee (Alyx, 24/12/2026) : un nombre de pixels, dans ces limites.
const CUSTOM = {'taille-dock': [32, 64], 'taille-recherche': [28, 56]};

let cache = {};
let monitor = null, idle = 0;
const listeners = new Set();

export function get(name) {
    if (Object.hasOwn(cache, name)) return cache[name];
    let value = CHOICES[name][0];
    try {
        const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([DIR, name]));
        const text = new TextDecoder().decode(bytes).trim();
        if (CHOICES[name].includes(text)) value = text;
        else if (CUSTOM[name] && /^[0-9]+$/.test(text)) {
            const [low, high] = CUSTOM[name];
            value = String(Math.max(low, Math.min(high, Number(text))));
        }
    } catch { /* reglage d'origine */ }
    cache[name] = value;
    return value;
}

// Icones du dock : 44 px d'origine (23/12/2026), 40 ou 48.
function size(name, sizes) {
    const value = get(name);
    return Object.hasOwn(SIZES, value) ? sizes[SIZES[value]] : Number(value);
}
export function dockIconSize() { return size('taille-dock', [40, 44, 48]); }
export function dockOnHome() { return get('dock-accueil') !== 'cache'; }
export function searchShown() { return get('recherche') !== 'non'; }
// La meme barre sur l'accueil, dans le tiroir et dans Activites : hauteur et texte.
// 38 px et 14 px d'origine ; la zone d'appui garde 9 px au-dessus et au-dessous.
export function searchHeight() { return size('taille-recherche', [32, 38, 44]); }
// Texte proportionnel a la hauteur : 14 px pour 38 px.
export function searchFont() { return Math.max(11, Math.min(20, Math.round(searchHeight() * 14 / 38))); }
export function searchTarget() { return searchHeight() + 18; }
// Haut du contenu sous la barre (96 px d'origine) ; sans barre, 12 px sous le haut.
export function belowSearch() { return searchShown() ? 21 + searchTarget() + 19 : 12; }

export function connect(callback) {
    listeners.add(callback);
    if (!monitor) {
        try {
            const dir = Gio.File.new_for_path(DIR);
            try { dir.make_directory_with_parents(null); } catch { /* deja la */ }
            monitor = dir.monitor_directory(Gio.FileMonitorFlags.NONE, null);
            monitor.connect('changed', () => {
                if (idle) return;
                // Une ecriture donne plusieurs signaux : un seul releve, juste apres.
                idle = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
                    idle = 0;
                    cache = {};
                    for (const listener of [...listeners]) {
                        try { listener(); } catch (error) { logError(error, 'LinuxMobileShell3 : reglages'); }
                    }
                    return GLib.SOURCE_REMOVE;
                });
            });
        } catch (error) { logError(error, 'LinuxMobileShell3 : reglages'); }
    }
    return () => listeners.delete(callback);
}

export function stop() {
    listeners.clear();
    if (idle) GLib.source_remove(idle);
    idle = 0;
    monitor?.cancel();
    monitor = null;
    cache = {};
}
