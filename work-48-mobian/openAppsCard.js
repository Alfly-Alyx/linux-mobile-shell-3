// Petite carte a droite de l'accueil, a la place des espaces de travail de GNOME Shell 3 :
// apercus des applications ouvertes (3 au plus), la plus recente encadree.
// Un appui ouvre la vue Activites. Visible seulement sur l'accueil et s'il y a des apps ouvertes.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Meta from 'gi://Meta';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {placeBelowSystem} from './mobileLayers-oct08.js';

const CARD_BACKGROUND = 'rgba(39, 43, 53, 0.90)';
const THUMB_W = 40, THUMB_H = 72, MAX_ITEMS = 3;

export class OpenAppsCard {
    constructor(onActivate) {
        this._onActivate = onActivate;
        this._wanted = false;
        this._source = 0;
        this.actor = new St.Button({name: 'mobile-open-apps-card', reactive: true, can_focus: true,
            accessible_name: 'Applications ouvertes', x_expand: false, y_expand: false,
            style: `background-color: ${CARD_BACKGROUND}; border-radius: 10px 0 0 10px; padding: 6px;`});
        this._box = new St.BoxLayout({vertical: true, style: 'spacing: 6px;'});
        this.actor.set_child(this._box);
        this.actor.connect('clicked', () => this._onActivate());
        this.actor._mobileLauncherOverlay = true;
        Main.layoutManager.addChrome(this.actor, {affectsStruts: false, trackFullscreen: false});
        placeBelowSystem(this.actor);
        this._signals = [
            [global.display, global.display.connect('window-created', () => this._queue())],
            [global.display, global.display.connect('notify::focus-window', () => this._queue())],
            [global.window_manager, global.window_manager.connect('destroy', () => this._queue())],
            [global.window_manager, global.window_manager.connect('minimize', () => this._queue())],
            [Main.layoutManager, Main.layoutManager.connect('monitors-changed', () => this._position())],
            [Main.panel, Main.panel.connect('notify::height', () => this._position())],
        ];
        this._rebuild();
    }

    _windows() {
        return global.display.get_tab_list(Meta.TabList.NORMAL, null)
            .filter(w => !w.skip_taskbar && w.get_title() && w.get_compositor_private()).slice(0, MAX_ITEMS);
    }

    _rebuild() {
        this._box.destroy_all_children();
        const windows = this._windows();
        windows.forEach((window, index) => {
            const actor = window.get_compositor_private();
            const frame = new St.Widget({width: THUMB_W, height: THUMB_H, clip_to_allocation: true,
                style: index === 0
                    ? 'border: 2px solid white; border-radius: 4px; background-color: #3f7fc0;'
                    : 'border: 1px solid #888; border-radius: 4px; background-color: #2a4d75;'});
            const [w, h] = [Math.max(1, actor.width), Math.max(1, actor.height)];
            const scale = Math.min((THUMB_W - 4) / w, (THUMB_H - 4) / h);
            const clone = new Clutter.Clone({source: actor, reactive: false,
                width: Math.round(w * scale), height: Math.round(h * scale)});
            clone.set_position(Math.round((THUMB_W - clone.width) / 2), Math.round((THUMB_H - clone.height) / 2));
            frame.add_child(clone);
            // Icone de l'app par-dessus : reste lisible meme si l'apercu d'une fenetre reduite est vide.
            const app = Shell.WindowTracker.get_default().get_window_app(window);
            if (app) {
                const icon = app.create_icon_texture(24);
                icon.set_position(Math.round((THUMB_W - 24) / 2), THUMB_H - 30);
                frame.add_child(icon);
            }
            this._box.add_child(frame);
        });
        this._count = windows.length;
        this._apply();
    }

    _queue() {
        if (this._source) return;
        this._source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._source = 0;
            this._rebuild();
            return GLib.SOURCE_REMOVE;
        });
    }

    _position() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        const [, width] = this.actor.get_preferred_width(-1);
        // Sous la barre de recherche, comme sur la maquette ; la bande de geste du bord droit (8 px) reste libre.
        this.actor.set_position(monitor.x + monitor.width - width, monitor.y + Main.panel.height + 110);
    }

    _apply() {
        this.actor.visible = this._wanted && this._count > 0;
        if (this.actor.visible) this._position();
    }

    setVisible(visible) {
        this._wanted = visible;
        if (visible) this._rebuild(); else this._apply();
    }

    destroy() {
        if (this._source) GLib.source_remove(this._source);
        this._source = 0;
        for (const [object, id] of this._signals) object.disconnect(id);
        this._signals = [];
        Main.layoutManager.removeChrome(this.actor);
        this.actor.destroy();
    }
}
