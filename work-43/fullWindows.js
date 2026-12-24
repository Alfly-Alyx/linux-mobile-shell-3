// Sur un telephone, chaque application occupe tout l'ecran. Mutter n'agrandit
// seul que les fenetres deja presque aussi grandes que lui : la calculatrice
// restait flottante (Librem 5, 19/12/2026). Les boites de dialogue et les
// fenetres de taille fixe gardent leur taille.
const {GLib, Meta} = imports.gi;
const Main = imports.ui.main;
let createdId = 0;
const pending = new Set();
function isPhoneScreen() {
    const m = Main.layoutManager.primaryMonitor;
    return Main.layoutManager.monitors.length === 1 && m && Math.min(m.width, m.height) <= 540;
}
function fit(window) {
    if (isPhoneScreen() && window.get_window_type() === Meta.WindowType.NORMAL &&
        !window.get_transient_for() && !window.skip_taskbar && window.can_maximize())
        window.maximize(Meta.MaximizeFlags.BOTH);
}
function enable() {
    createdId = global.display.connect('window-created', (_display, window) => {
        // Type et taille fixe ne sont connus qu'une fois la fenetre prete.
        const id = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            pending.delete(id);
            if (window.get_compositor_private()) fit(window);
            return GLib.SOURCE_REMOVE;
        });
        pending.add(id);
    });
    for (const actor of global.get_window_actors()) fit(actor.meta_window);
}
function disable() {
    if (createdId) global.display.disconnect(createdId);
    createdId = 0;
    for (const id of pending) GLib.source_remove(id);
    pending.clear();
}
