// Ecran Eteindre / Redemarrer (choix d'Alyx, 19/12/2026) : 'plasma' par defaut,
// 'ubuntu', 'boutons' ou 'windows' si ~/.config/linux-mobile-shell-3/ecran-eteindre le dit.
// Le reglage est relu a chaque ouverture.
// Meme texte en 43, 48 et 49 : seuls les imports et l'export changent.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {EndSessionDialog} from 'resource:///org/gnome/shell/ui/endSessionDialog.js';
import {BackgroundManager} from 'resource:///org/gnome/shell/ui/background.js';

const SHUTDOWN = 1, RESTART = 2;     // types de EndSessionDialog, les memes en 43, 48 et 49
const FADE = 200;

// Assombrissement du style plasma, le meme que l'ecran du code (lockPad.js CODE_BRIGHTNESS),
// 0,88 avant le 23/12/2026.
const DARK = 0.75;

export function create() {
    const undo = [];
    let screen = null, grab = null, wanted = null, timer = 0;

    const stopTimer = () => { if (timer) GLib.source_remove(timer); timer = 0; };
    const release = () => { if (grab) Main.popModal(grab); grab = null; };
    const close = () => {
        stopTimer();
        wanted = null;
        release();
        const old = screen;
        screen = null;
        old?.ease({opacity: 0, duration: FADE, mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD, onStopped: () => old.destroy()});
    };
    // Demande directe a gnome-session : GNOME Shell 48 croit l'arret impossible avec
    // gnome-session 50 (postmarketOS), dont CanShutdown repond autrement.
    const run = (type, method) => {
        if (wanted) return;
        wanted = type;
        screen.get_children().forEach(child => child.hide());
        screen.set_style('background-color: black;');
        // Rien ne s'est passe : on rend l'ecran.
        timer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => { timer = 0; close(); return GLib.SOURCE_REMOVE; });
        Gio.DBus.session.call('org.gnome.SessionManager', '/org/gnome/SessionManager', 'org.gnome.SessionManager',
            method, null, null, Gio.DBusCallFlags.NONE, -1, null, (bus, result) => {
                try { bus.call_finish(result); } catch (error) { logError(error, 'powerScreen'); if (screen) close(); }
            });
    };

    // Le choix est deja fait sur notre ecran : GNOME ne le redemande pas. S'il
    // signale un travail non enregistre, sa propre fenetre s'affiche.
    // On passe par la classe : en 43, GNOME ne donne pas acces a l'objet.
    const dialog = EndSessionDialog.prototype;
    if (dialog.OpenAsync) {
        const original = dialog.OpenAsync;
        dialog.OpenAsync = function (parameters, invocation) {
            const [type, , , inhibitors] = parameters;
            if (wanted === null || type !== wanted || inhibitors.length) {
                if (screen) close();
                return original.call(this, parameters, invocation);
            }
            invocation.return_value(null);
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
                this._dbusImpl.emit_signal(type === SHUTDOWN ? 'ConfirmedShutdown' : 'ConfirmedReboot', null);
                return GLib.SOURCE_REMOVE;
            });
            return undefined;
        };
        undo.push(() => { dialog.OpenAsync = original; });
    }

    const round = (text, icon, clicked, size, look) => {
        const column = new St.Widget({layout_manager: new Clutter.BoxLayout({orientation: Clutter.Orientation.VERTICAL, spacing: 12})});
        column.add_child(new St.Bin({
            x_align: Clutter.ActorAlign.CENTER, x_expand: true,
            style: `width: ${size}px; height: ${size}px; border-radius: ${size / 2}px; ${look}`,
            child: new St.Icon({icon_name: icon, icon_size: Math.round(size * 0.44)}),
        }));
        column.add_child(new St.Label({text, x_align: Clutter.ActorAlign.CENTER, x_expand: true}));
        const actor = new St.Button({child: column, can_focus: true, accessible_name: text,
            style: 'width: 120px; color: white; font-size: 16px; font-family: Cantarell;'});
        actor.connect('clicked', clicked);
        return actor;
    };
    const flat = (text, clicked, look) => {
        const actor = new St.Button({label: text, can_focus: true, x_align: Clutter.ActorAlign.CENTER, x_expand: true,
            style: `font-size: 17px; font-family: Cantarell; ${look}`});
        actor.connect('clicked', clicked);
        return actor;
    };
    const row = (spacing, ...children) => {
        const box = new St.Widget({x_align: Clutter.ActorAlign.CENTER, x_expand: true,
            layout_manager: new Clutter.BoxLayout({spacing})});
        children.forEach(child => box.add_child(child));
        return box;
    };

    const column = (spacing, style, ...children) => {
        const box = new St.Widget({style, reactive: Boolean(style), x_expand: true, y_expand: true,
            x_align: style ? Clutter.ActorAlign.CENTER : Clutter.ActorAlign.FILL, y_align: Clutter.ActorAlign.CENTER,
            layout_manager: new Clutter.BoxLayout({orientation: Clutter.Orientation.VERTICAL, spacing})});
        children.forEach(child => box.add_child(child));
        return box;
    };
    const RING = 'border: 1px solid rgba(255,255,255,0.55); background-color: rgba(255,255,255,0.08);';
    // Facon Windows Mobile : un rideau avec l'heure, a tirer vers le bas pour eteindre.
    const curtain = (off, restart, cancel) => {
        const {width, height, index} = Main.layoutManager.primaryMonitor;
        const rest = Math.round(height * 0.46), enough = Math.round(height * 0.22);
        const layer = new St.Widget({x_expand: true, y_expand: true});
        const bottom = row(40, round('Redémarrer', 'view-refresh-symbolic', restart, 64, RING),
            round('Annuler', 'window-close-symbolic', cancel, 64, RING));
        bottom.set_size(width, -1);
        bottom.layout_manager.homogeneous = true;
        bottom.set_position(0, Math.round(height * 0.76));
        layer.add_child(bottom);

        const sheet = new St.Widget({reactive: true, clip_to_allocation: true, width, height, y: rest - height,
            translation_y: -rest, layout_manager: new Clutter.BinLayout()});
        const paper = new Clutter.Actor({x_expand: true, y_expand: true});
        const manager = new BackgroundManager({container: paper, monitorIndex: index, controlPosition: false});
        sheet.add_child(paper);
        // Voile sombre : l'heure reste lisible sur un fond clair.
        sheet.add_child(new St.Widget({x_expand: true, y_expand: true, style: 'background-color: rgba(0,0,0,0.35);'}));
        const now = GLib.DateTime.new_now_local();
        const label = (text, align, style) => new St.Label({text, x_expand: true, x_align: align, style: `font-family: Cantarell; color: white; ${style}`});
        const PULL = 'Glisser vers le bas pour éteindre';
        const hint = label(PULL, Clutter.ActorAlign.CENTER, 'font-size: 18px; padding-top: 34px;');
        const texts = new St.Widget({x_expand: true, y_expand: true, y_align: Clutter.ActorAlign.END,
            layout_manager: new Clutter.BoxLayout({orientation: Clutter.Orientation.VERTICAL})});
        texts.add_child(label(now.format('%H:%M'), Clutter.ActorAlign.START, 'font-size: 60px; font-weight: 300; padding-left: 26px;'));
        texts.add_child(label(now.format('%A %-d %B'), Clutter.ActorAlign.START, 'font-size: 18px; padding-left: 30px;'));
        texts.add_child(hint);
        texts.add_child(new St.Icon({icon_name: 'go-down-symbolic', icon_size: 24, x_expand: true,
            x_align: Clutter.ActorAlign.CENTER, style: 'color: white; padding: 10px 0 18px 0;'}));
        sheet.add_child(texts);
        layer.add_child(sheet);

        let idle = 0, from = null, moved = 0;
        const stopIdle = () => { if (idle) GLib.source_remove(idle); idle = 0; };
        const startIdle = () => {
            stopIdle();
            idle = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 10, () => { idle = 0; cancel(); return GLib.SOURCE_REMOVE; });
        };
        const slide = (target, done) => sheet.ease({translation_y: target, duration: FADE,
            mode: Clutter.AnimationMode.EASE_OUT_QUAD, onComplete: () => done?.()});
        sheet.connect('event', (_sheet, event) => {
            const type = event.type(), {EventType} = Clutter;
            if (type === EventType.BUTTON_PRESS || type === EventType.TOUCH_BEGIN) {
                if (from !== null) return Clutter.EVENT_STOP;
                stopIdle();
                sheet.remove_all_transitions();
                from = event.get_coords()[1];
                moved = 0;
            } else if (from === null) {
                return Clutter.EVENT_PROPAGATE;
            } else if (type === EventType.MOTION || type === EventType.TOUCH_UPDATE) {
                moved = Math.clamp(event.get_coords()[1] - from, -rest, height - rest);
                sheet.translation_y = moved;
                hint.text = moved > enough ? 'Relâcher pour éteindre' : PULL;
            } else if (type === EventType.BUTTON_RELEASE || type === EventType.TOUCH_END || type === EventType.TOUCH_CANCEL) {
                from = null;
                if (type !== EventType.TOUCH_CANCEL && moved > enough) {
                    sheet.reactive = false;
                    slide(height - rest, () => {
                        const parent = layer.get_parent();
                        off();
                        parent?.add_child(label('Arrêt…', Clutter.ActorAlign.CENTER, 'font-size: 17px;'));
                        parent?.get_last_child().set({y_expand: true, y_align: Clutter.ActorAlign.CENTER});
                    });
                } else if (type !== EventType.TOUCH_CANCEL && moved < -enough / 2) {
                    slide(-rest, cancel);
                } else {
                    hint.text = PULL;
                    slide(0);
                    startIdle();
                }
            } else {
                return Clutter.EVENT_PROPAGATE;
            }
            return Clutter.EVENT_STOP;
        });
        layer.connect('destroy', () => { stopIdle(); manager.destroy(); });
        slide(0);
        startIdle();
        return [0.96, layer];
    };
    const looks = {
        windows: curtain,
        plasma: (off, restart, cancel) => {
            const choices = row(36, round('Redémarrer', 'view-refresh-symbolic', restart, 76, RING),
                round('Éteindre', 'system-shutdown-symbolic', off, 76, RING));
            const quit = row(0, round('Annuler', 'window-close-symbolic', cancel, 76, RING));
            const {width, height} = Main.layoutManager.primaryMonitor;
            if (width >= height) return [DARK, column(48, null, choices, quit)];
            // En portrait, Annuler en bas de l'ecran (Alyx, 22/12/2026).
            const page = new St.Widget({x_expand: true, y_expand: true,
                layout_manager: new Clutter.BoxLayout({orientation: Clutter.Orientation.VERTICAL})});
            page.add_child(new St.Widget({y_expand: true}));
            page.add_child(choices);
            page.add_child(new St.Widget({y_expand: true}));
            quit.set_style(`padding-bottom: ${Math.round(height * 0.07)}px;`);
            page.add_child(quit);
            return [DARK, page];
        },
        ubuntu: (off, restart, cancel) => {
            const bar = 'width: 260px; height: 50px; border-radius: 8px;';
            const text = (label, style) => new St.Label({text: label, x_align: Clutter.ActorAlign.CENTER, x_expand: true,
                style: `font-family: Cantarell; ${style}`});
            return [0.66, column(12, 'background-color: #f4f4f4; border-radius: 12px; padding: 22px 20px;',
                text('Alimentation', 'color: #222222; font-size: 21px;'),
                text('Veux-tu vraiment éteindre ?', 'color: #555555; font-size: 16px; padding-bottom: 8px;'),
                flat('Éteindre', off, `${bar} background-color: #c01c28; color: white;`),
                flat('Redémarrer', restart, `${bar} background-color: #d5d5d8; color: #222222;`),
                flat('Annuler', cancel, `${bar} background-color: #d5d5d8; color: #222222;`))];
        },
        boutons: (off, restart, cancel) => [0.66, column(44, null,
            row(28, round('Éteindre', 'system-shutdown-symbolic', off, 104, 'background-color: #c01c28;'),
                round('Redémarrer', 'view-refresh-symbolic', restart, 104, 'background-color: #4a4b52;')),
            flat('Annuler', cancel, 'padding: 13px 40px; border-radius: 25px; background-color: rgba(255,255,255,0.14); color: white;'))],
    };
    const chosen = () => {
        try {
            const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([GLib.get_user_config_dir(), 'linux-mobile-shell-3', 'ecran-eteindre']));
            const name = new TextDecoder().decode(bytes).trim();
            if (Object.hasOwn(looks, name)) return looks[name];
        } catch { /* pas de reglage */ }
        return looks.plasma;
    };

    const open = () => {
        if (screen) return;
        const [dark, buttons] = chosen()(
            () => run(SHUTDOWN, 'Shutdown'),
            () => run(RESTART, 'Reboot'), close);
        screen = new St.Widget({name: 'mobile-power-screen', reactive: true, opacity: 0,
            layout_manager: new Clutter.BinLayout()});
        screen.add_constraint(new Clutter.BindConstraint({source: Main.uiGroup, coordinate: Clutter.BindCoordinate.ALL}));
        // Fond d'ecran du bureau sous le voile, et non l'heure ou l'application (Alyx, 20/12/2026).
        const paper = new Clutter.Actor({x_expand: true, y_expand: true, clip_to_allocation: true});
        const manager = new BackgroundManager({container: paper, monitorIndex: Main.layoutManager.primaryIndex, controlPosition: false});
        screen.connect('destroy', () => manager.destroy());
        screen.add_child(paper);
        screen.add_child(new St.Widget({x_expand: true, y_expand: true, style: `background-color: rgba(16,18,23,${dark});`}));
        // Toucher a cote des boutons annule, comme dans Plasma Mobile.
        const outside = new St.Button({x_expand: true, y_expand: true});
        outside.connect('clicked', () => { if (wanted === null) close(); });
        screen.add_child(outside);
        screen.add_child(buttons);
        screen.connect('key-press-event', (_screen, event) => {
            if (event.get_key_symbol() !== Clutter.KEY_Escape) return Clutter.EVENT_PROPAGATE;
            if (wanted === null) close();
            return Clutter.EVENT_STOP;
        });
        Main.uiGroup.add_child(screen);
        grab = Main.pushModal(screen);
        screen.ease({opacity: 255, duration: FADE, mode: Clutter.AnimationMode.EASE_IN_OUT_QUAD});
    };
    undo.push(() => { stopTimer(); release(); screen?.destroy(); screen = null; });
    return {open, destroy: () => undo.splice(0).reverse().forEach(fn => fn())};
}
