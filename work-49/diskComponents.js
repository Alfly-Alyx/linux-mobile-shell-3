// Montage automatique des cartes et cles USB (composants autorunManager et automountManager).
// GNOME les charge pendant son demarrage et attend alors le service de disques de gvfs
// jusqu'a 25 s, ecran fige. Ce service peut rester bloque : sur le Librem 5 (24/12/2026),
// un montage reseau de la session precedente l'a retenu 51 s apres chaque bascule depuis
// Phosh. Notre mode de session ne les charge donc pas : ils sont charges ici, des que le
// service repond, et retires sous l'ecran verrouille comme le fait GNOME.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const NAMES = ['autorunManager', 'automountManager'];
let ready = false, on = [], updatedId = 0, cancel = null;

function sync() {
    const mode = Main.sessionMode;
    const want = ready && !mode.isLocked && !mode.isGreeter ? NAMES : [];
    for (const name of want) {
        if (on.includes(name))
            continue;
        on.push(name);
        Main.componentManager._enableComponent(name)
            .catch(error => console.error(`LinuxMobileShell349 ${name}`, error));
    }
    for (const name of on.filter(n => !want.includes(n))) {
        try {
            Main.componentManager._disableComponent(name);
        } catch (error) {
            console.error(`LinuxMobileShell349 ${name}`, error);
        }
        on = on.filter(n => n !== name);
    }
}

export function start() {
    if (updatedId)
        return;
    updatedId = Main.sessionMode.connect('updated', sync);
    if (ready) {
        sync();
        return;
    }
    // Attente sans bloquer l'interface ; ensuite GNOME obtient le service tout de suite.
    cancel = new Gio.Cancellable();
    Gio.DBus.session.call('org.freedesktop.DBus', '/org/freedesktop/DBus', 'org.freedesktop.DBus',
        'StartServiceByName', new GLib.Variant('(su)', ['org.gtk.vfs.UDisks2VolumeMonitor', 0]),
        null, Gio.DBusCallFlags.NONE, 180000, cancel, (bus, result) => {
            try {
                bus.call_finish(result);
            } catch (error) {
                // Annule : extension coupee. Autre erreur (gvfs absent...) : GNOME ne l'attendra pas.
                if (error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.CANCELLED))
                    return;
            }
            cancel = null;
            ready = true;
            sync();
        });
}

// Extension coupee : les composants deja charges restent, le montage des cartes ne
// depend pas de l'interface mobile.
export function stop() {
    if (updatedId)
        Main.sessionMode.disconnect(updatedId);
    updatedId = 0;
    cancel?.cancel();
    cancel = null;
}
