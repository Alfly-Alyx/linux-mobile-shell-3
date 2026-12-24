// Trois corrections du clavier de GNOME Shell mobile 43 (Librem 5, 19/12/2026).
const {GLib, GObject, Meta, St} = imports.gi;
const Main = imports.ui.main;
const {Keyboard, KeyboardModel} = imports.ui.keyboard;
const {getInputSourceManager} = imports.ui.status.keyboard;
const {adapt} = imports.misc.extensionUtils.getCurrentExtension().imports.oskFrench;
let undo = [];
function replace(prototype, name, make) {
    const original = prototype[name];
    if (typeof original !== 'function') return;
    prototype[name] = make(original);
    undo.push(() => prototype[name] = original);
}
// Le clavier deja construit garde les anciennes fonctions : on le refait.
function rebuild() {
    const manager = Main.keyboard;
    if (!manager?._keyboard) return;
    manager._keyboard.setCursorLocation(null);
    // GNOME oublie cet abonnement en detruisant le clavier : l'ancien repondait
    // encore des qu'un terminal prenait le focus (« already disposed »).
    const id = GObject.signal_handler_find(Main.inputMethod, {signalId: 'terminal-mode-changed'});
    if (id) Main.inputMethod.disconnect(id);
    // Clavier en train de se fermer (deverrouillage) : sa minuterie survivait a sa destruction.
    manager._keyboard._clearKeyboardRestTimer?.();
    manager._keyboard._clearShowIdle?.();
    manager._keyboard.destroy();
    manager._keyboard = null;
    manager._syncEnabled();
    // La rangee des suggestions nait visible et vide : GNOME la remontre s'il en a.
    manager._keyboard?.setSuggestionsVisible(false);
}
function enable() {
    // 1. Un telephone demande la disposition « fr-mobile ». Seules « us-mobile »
    // et « de-mobile » existent : les autres langues tombaient sur QWERTY.
    replace(KeyboardModel.prototype, '_loadModel', load => function (name) {
        try { return adapt(load.call(this, name)); }
        catch (error) {
            if (!name.endsWith('-mobile')) throw error;
            return adapt(load.call(this, name.slice(0, -'-mobile'.length)));
        }
    });
    // 2. GNOME ferme le clavier quand la fenetre bouge, pour un deplacement a la
    // main. Une appli qui passe en plein ecran bouge aussi : le clavier demande
    // a son ouverture etait annule.
    replace(Keyboard.prototype, '_onFocusWindowMoving', moving => function () {
        const window = this._focusTracker.currentWindow;
        if (window?.get_maximized() !== Meta.MaximizeFlags.BOTH) return moving.call(this);
        if (this._focusWindow === window && !this._keyboardVisible)
            this._focusWindowStartY = window.get_compositor_private()?.y ?? null;
    });
    // Ecran verrouille : le menu des langues ne se fermait pas en touchant ailleurs. Inutile
    // avec une seule langue ; sinon un second appui sur la roue le ferme.
    replace(Keyboard.prototype, '_popupLanguageMenu', popup => function (...args) {
        if (Main.sessionMode.isLocked) {
            if (this._languagePopup?.isOpen) return this._languagePopup.close();
            if (Object.keys(getInputSourceManager().inputSources).length < 2) return undefined;
        }
        return popup.apply(this, args);
    });
    rebuild();
}
// 3. Plus d'icone de clavier dans la barre du haut (retiree a la demande d'Alyx, 24/12/2026).
function disable() {
    for (const step of undo.reverse()) step();
    undo = [];
    rebuild();
}
