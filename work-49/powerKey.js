// Bouton marche, comme Android (Alyx, 22/12/2026) : appui court, l'ecran s'eteint et se
// verrouille, ou se rallume ; appui long, l'ecran Eteindre / Redemarrer / Annuler.
// GNOME mobile 48 et 49 gerent deja ce bouton (Main.powerManager) : on n'y change que
// l'appui long. GNOME 43 ne voit que l'appui : on prend alors le clavier jusqu'au
// relachement pour mesurer sa duree.
// Meme texte en 43, 48 et 49 : seuls les imports et l'export changent.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PowerScreen from './powerScreen.js';

const LONG = 600;                  // ms, comme le menu d'Android
const KEYCODE = 124;               // KEY_POWER du noyau (116) + 8, le meme partout
const OFF = 3, ON = 0;             // PowerSaveMode de Mutter

function setScreen(mode) {
    Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig', '/org/gnome/Mutter/DisplayConfig',
        'org.freedesktop.DBus.Properties', 'Set',
        new GLib.Variant('(ssv)', ['org.gnome.Mutter.DisplayConfig', 'PowerSaveMode', new GLib.Variant('i', mode)]),
        null, Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
            try { bus.call_finish(result); } catch (error) { logError(error, 'powerKey'); }
        });
}

export function create() {
    const undo = [];
    const screen = PowerScreen.create();
    undo.push(() => screen.destroy());

    const manager = Main.powerManager;
    if (manager?._showInteractivePowerMenu) {
        // 48 et 49 : leur propre menu (le volet des reglages) remplace par notre ecran,
        // et 2 s d'appui ramenees a 0,6 s.
        const menu = manager._showInteractivePowerMenu;
        manager._showInteractivePowerMenu = () => screen.open();
        undo.push(() => { manager._showInteractivePowerMenu = menu; });
        const event = manager.powerButtonEvent;
        manager.powerButtonEvent = function (...args) {
            const done = event.apply(this, args);
            if (this._powerHoldId && args[0]?.type() === Clutter.EventType.KEY_PRESS) {
                GLib.source_remove(this._powerHoldId);
                this._powerHoldId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LONG, () => {
                    delete this._powerPressHappened;
                    delete this._powerHoldId;
                    this._showInteractivePowerMenu();
                    return GLib.SOURCE_REMOVE;
                });
            }
            return done;
        };
        undo.push(() => { manager.powerButtonEvent = event; });
        return () => undo.splice(0).reverse().forEach(fn => fn());
    }

    // 43 : etat de l'ecran tenu a jour par Mutter.
    let screenOn = true;
    const watch = Gio.DBus.session.signal_subscribe('org.gnome.Mutter.DisplayConfig', 'org.freedesktop.DBus.Properties',
        'PropertiesChanged', '/org/gnome/Mutter/DisplayConfig', null, Gio.DBusSignalFlags.NONE, (...args) => {
            const mode = args[5].deep_unpack()[1].PowerSaveMode;
            if (mode !== undefined) screenOn = mode.unpack() === ON;
        });
    undo.push(() => Gio.DBus.session.signal_unsubscribe(watch));

    const short = () => {
        if (!screenOn) {
            try { Main.screenShield._wakeUpScreen(); } catch (error) { /* absent */ }
            setScreen(ON);
            return;
        }
        if (!Main.sessionMode.isLocked) Main.screenShield.lock(false);
        setScreen(OFF);
    };

    // held : touche encore enfoncee. Tenue, elle se repete ; ces repetitions ne comptent pas.
    let holder = null, grab = null, timer = 0, held = false, last = 0;
    const finish = long => {
        if (timer) GLib.source_remove(timer);
        timer = 0;
        if (grab) Main.popModal(grab);
        grab = null;
        holder?.destroy();
        holder = null;
        if (long === true) screen.open(); else if (long === false) short();
    };
    undo.push(() => finish(null));
    const pressed = () => {
        // Un relachement parti vers une application n'est jamais vu : sans repetition
        // depuis 0,7 s, la touche a forcement ete lachee.
        const now = GLib.get_monotonic_time();
        const repeat = held && now - last < 700000;
        last = now;
        if (holder || repeat) return;
        held = true;
        if (!screenOn) { short(); return; }       // ecran eteint : on rallume tout de suite
        holder = new Clutter.Actor({reactive: true, width: 1, height: 1, opacity: 0});
        Main.uiGroup.add_child(holder);
        holder.connect('key-release-event', (_actor, event) => {
            if (event.get_key_code() === KEYCODE) { held = false; finish(false); }
            return Clutter.EVENT_STOP;
        });
        try {
            grab = Main.pushModal(holder);
        } catch (error) {
            logError(error, 'powerKey');
            finish(false);
            return;
        }
        global.stage.set_key_focus(holder);
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LONG, () => { timer = 0; finish(true); return GLib.SOURCE_REMOVE; });
    };
    // gnome-settings-daemon prend la touche (power-button-action « nothing » : il n'en fait rien).
    const id = global.display.connect('accelerator-activated', (display, action) => {
        if (action !== 0 && action === display.get_keybinding_action(KEYCODE, 0)) pressed();
    });
    undo.push(() => global.display.disconnect(id));
    // Sans gnome-settings-daemon, la touche arrive directement au bureau. Un filtre la voit
    // aussi sous l'ecran verrouille, qui garde les evenements pour lui.
    const direct = event => {
        const type = event.type();
        // Seulement les touches : get_key_code() sur un toucher remplit le journal d'alertes.
        if (type !== Clutter.EventType.KEY_PRESS && type !== Clutter.EventType.KEY_RELEASE) return Clutter.EVENT_PROPAGATE;
        if (event.get_key_code() !== KEYCODE) return Clutter.EVENT_PROPAGATE;
        if (type === Clutter.EventType.KEY_RELEASE) {
            held = false;
            if (holder) finish(false);
            return Clutter.EVENT_STOP;
        }
        if (type !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
        pressed();
        return Clutter.EVENT_STOP;
    };
    if (Clutter.Event.add_filter) {
        const filter = Clutter.Event.add_filter(global.stage, direct);
        undo.push(() => Clutter.Event.remove_filter(filter));
    } else {
        const captured = global.stage.connect('captured-event', (_stage, event) => direct(event));
        undo.push(() => global.stage.disconnect(captured));
    }
    return () => undo.splice(0).reverse().forEach(fn => fn());
}
