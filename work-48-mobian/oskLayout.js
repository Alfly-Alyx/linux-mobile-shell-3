// Clavier francais d'Alyx pour GNOME 48 et 49 (meme fichier). La classe qui lit la
// disposition n'est pas exportee : on ajuste ce qu'elle lit pendant que le clavier
// construit ses touches, et seulement pendant cet appel.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Keyboard} from 'resource:///org/gnome/shell/ui/keyboard.js';
import {adapt} from './oskFrench.js';

function refresh() {
    Main.keyboard?.keyboardActor?._updateKeys?.();
}

export function enable() {
    const original = Keyboard.prototype._updateLayout;
    if (typeof original !== 'function') return () => {};   // version inconnue : clavier d'origine
    Keyboard.prototype._updateLayout = function (...args) {
        const parse = JSON.parse;
        JSON.parse = (...text) => adapt(parse(...text));
        try {
            return original.apply(this, args);
        } finally {
            JSON.parse = parse;
        }
    };
    refresh();
    return () => {
        Keyboard.prototype._updateLayout = original;
        refresh();
    };
}
