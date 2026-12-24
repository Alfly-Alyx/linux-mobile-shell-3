import * as ParentalControls from 'resource:///org/gnome/shell/misc/parentalControlsManager.js';

// Applis de bureau qui ne vont pas sur un telephone (point 19, 23/12/2026) : elles ne
// sont plus montrees dans le tiroir ni la recherche. Rien n'est desinstalle ; elles
// restent lancables par une autre appli. Chacune a son remplacant deja installe.
const HIDDEN = new Set([
    'org.gnome.Terminal.desktop',        // Console
    'nm-connection-editor.desktop',      // Parametres, Reseau
    'vim.desktop',                       // Editeur de texte
    'vlc.desktop',                       // µPlayer
    'x11vnc.desktop',                    // serveur VNC, sans menu utile au telephone
    'yelp.desktop',                      // ouverte par le bouton Aide des applis
    'org.gnome.Dictionary.desktop',      // Dialect, Wike
]);

export function create() {
    const manager = ParentalControls.getDefault();
    const own = Object.prototype.hasOwnProperty.call(manager, 'shouldShowApp');
    const show = manager.shouldShowApp;
    manager.shouldShowApp = function (appInfo) {
        if (appInfo && HIDDEN.has(appInfo.get_id?.())) return false;
        return show.call(this, appInfo);
    };
    manager.emit('app-filter-changed');
    return () => {
        if (own) manager.shouldShowApp = show; else delete manager.shouldShowApp;
        manager.emit('app-filter-changed');
    };
}
