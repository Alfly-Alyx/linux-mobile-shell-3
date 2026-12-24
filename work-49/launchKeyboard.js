// Une appli qui s'ouvre ne fait plus sortir le clavier toute seule (Alyx, 23/12/2026 :
// la Calculatrice s'ouvrait cachee par lui). Toucher ensuite son champ l'ouvre comme avant.
// Meme texte en 43, 48 et 49 : seuls les imports et l'export changent.
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Keyboard} from 'resource:///org/gnome/shell/ui/keyboard.js';

const QUIET = 2000000;            // µs apres l'apparition d'une fenetre

export function create() {
    let shown = 0;
    const ids = [global.window_manager.connect('map', (_wm, actor) => {
        if (!actor.meta_window?.skip_taskbar) shown = GLib.get_monotonic_time();
    })];
    const open = Keyboard.prototype.open;
    Keyboard.prototype.open = function (...args) {
        // Le champ de recherche du bureau, lui, est a nous : il garde son clavier.
        const ours = global.stage.key_focus instanceof St.Widget || global.stage.key_focus?.get_parent?.() instanceof St.Entry;
        if (!ours && !Main.sessionMode.isLocked && GLib.get_monotonic_time() - shown < QUIET) return undefined;
        return open.apply(this, args);
    };
    return () => {
        Keyboard.prototype.open = open;
        ids.forEach(id => global.window_manager.disconnect(id));
    };
}
