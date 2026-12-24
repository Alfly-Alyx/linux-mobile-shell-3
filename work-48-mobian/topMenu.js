// Menu du haut (maquette n° 8 d'Alyx, 19/12/2026).
//  - glisser depuis la barre : volet (tuiles, notifications, curseurs en bas) ;
//  - toucher les icones de droite : Parametres, Capture d'ecran, Verrouiller, Eteindre ;
//  - toucher la date : rien.
// Le volet est celui de GNOME, seulement reordonne : ses tuiles restent les siennes.
import Clutter from 'gi://Clutter';
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
import Shell from 'gi://Shell';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as PopupMenu from 'resource:///org/gnome/shell/ui/popupMenu.js';
import {QuickToggle} from 'resource:///org/gnome/shell/ui/quickSettings.js';
import * as LoginManager from 'resource:///org/gnome/shell/misc/loginManager.js';
import * as SystemActions from 'resource:///org/gnome/shell/misc/systemActions.js';
import * as PowerScreen from './powerScreen.js';

const RADIUS = 27;        // coins d'une notification, comme une tuile

export function enable() {
    const undo = [];
    const reset = () => { for (const fn of undo.splice(0).reverse()) { try { fn(); } catch (error) { logError(error, 'topMenu'); } } };
    // GNOME 45 et plus remplit ce menu en differe : attendre qu'il soit pret.
    let tries = 0, timer = 0;
    const start = () => {
        const quick = Main.panel.statusArea.quickSettings;
        if (!quick?._system || !quick._autoRotate || !quick.menu?._grid) return false;
        try { build(undo); } catch (error) { reset(); console.error('LinuxMobileShell3 : menu du haut ignore', error); }
        return true;
    };
    if (!start()) {
        timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 200, () => {
            if (!start() && ++tries < 50) return GLib.SOURCE_CONTINUE;
            timer = 0;
            return GLib.SOURCE_REMOVE;
        });
    }
    return () => { if (timer) GLib.source_remove(timer); timer = 0; reset(); };
}

function build(undo) {
    const {quickSettings: quick, dateMenu} = Main.panel.statusArea;
    const replace = (object, name, value) => {
        const own = Object.getOwnPropertyDescriptor(object, name);
        Object.defineProperty(object, name, {value, writable: true, configurable: true, enumerable: true});
        undo.push(() => { delete object[name]; if (own) Object.defineProperty(object, name, own); });
    };
    const connect = (object, signal, handler) => {
        const id = object.connect(signal, handler);
        undo.push(() => object.disconnect(id));
    };
    const hide = actor => {
        if (!actor) return;
        const visible = actor.visible;
        actor.hide();
        // GNOME reaffiche certains elements quand leur etat change.
        connect(actor, 'notify::visible', () => { if (actor.visible) actor.hide(); });
        undo.push(() => { actor.visible = visible; });
    };

    // --- date : plus de calendrier
    replace(dateMenu.menu, 'toggle', () => {});
    replace(dateMenu.menu, 'open', () => {});

    // --- icones de droite : petit menu
    const menu = new PopupMenu.PopupMenu(quick, 1.0, St.Side.TOP);
    menu.actor.add_style_class_name('panel-menu');
    Main.uiGroup.add_child(menu.actor);
    menu.actor.hide();
    Main.panel.menuManager.addMenu(menu);
    undo.push(() => { Main.panel.menuManager.removeMenu(menu); menu.destroy(); });
    const actions = SystemActions.getDefault();
    const entry = (label, icon, run) => {
        const item = new PopupMenu.PopupImageMenuItem(label, icon);
        item.set_style('padding: 14px 18px; spacing: 14px; font-size: 16px;');
        item.connect('activate', run);
        menu.addMenuItem(item);
        return item;
    };
    entry('Paramètres', 'org.gnome.Settings-symbolic', () =>
        Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop')?.activate());
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    // Attendre que le menu soit ferme, sinon il serait sur l'image.
    let shot = 0;
    entry("Capture d'écran", 'camera-photo-symbolic', () => {
        shot ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
            shot = 0;
            Main.screenshotUI.open().catch(logError);
            return GLib.SOURCE_REMOVE;
        });
    });
    undo.push(() => { if (shot) GLib.source_remove(shot); shot = 0; });
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    const lock = entry('Verrouiller', 'system-lock-screen-symbolic', () => actions.activateLockScreen());
    menu.addMenuItem(new PopupMenu.PopupSeparatorMenuItem());
    const powerScreen = PowerScreen.create();
    undo.push(() => powerScreen.destroy());
    entry('Éteindre…', 'system-shutdown-symbolic', () => powerScreen.open());
    connect(menu, 'open-state-changed', (_menu, open) => {
        if (!open) return;
        actions.forceUpdate();
        // Sans GDM (Librem 5), GNOME ne sait pas verrouiller : entree grisee.
        lock.setSensitive(LoginManager.canLock() && actions.canLockScreen && Boolean(Main.screenShield));
    });
    // Demande d'Alyx : le menu s'ouvre contre le bord droit, sous l'icone d'alimentation.
    const pointer = menu._boxPointer;
    const place = pointer.setPosition;
    pointer.setPosition = () => place.call(pointer, Main.panel, 0.0);
    // Le bouton de GNOME appelle menu.toggle() ; le glissement appelle menu.open().
    replace(quick.menu, 'toggle', () => {
        if (quick.menu.isOpen) quick.menu.close();
        else menu.toggle();
    });

    // --- icone d'alimentation toujours presente, apres la batterie
    const bar = quick._indicators;
    const power = new St.Icon({style_class: 'system-status-icon', icon_name: 'system-shutdown-symbolic'});
    bar.add_child(power);
    undo.push(() => power.destroy());
    const battery = quick._system;
    const toggle = battery._systemItem.powerToggle;
    const syncBattery = () => { battery.visible = toggle.visible; };
    connect(toggle, 'notify::visible', syncBattery);
    connect(battery, 'notify::visible', syncBattery);
    syncBattery();
    undo.push(() => { battery.visible = true; });
    // Le pourcentage ne tient pas a cote de la date : seule l'icone reste.
    hide(battery._percentageLabel);
    // Ordre : son, reseau, batterie, alimentation.
    if (quick._network) {
        const index = bar.get_children().indexOf(quick._volumeOutput);
        bar.set_child_below_sibling(quick._volumeOutput, quick._network);
        undo.push(() => bar.set_child_at_index(quick._volumeOutput, index));
    }

    // --- volet : la ligne du haut est vide, la capture d'ecran est dans le petit menu
    hide(battery._systemItem);

    // --- volet : tuile Ne pas deranger
    const grid = quick.menu._grid;
    const span = (actor, columns) => grid.layout_manager.child_set_property(grid, actor, 'column-span', columns);
    // GNOME 49 a deja cette tuile ; avant, on l'ajoute.
    const native = quick._doNotDisturb?.quickSettingsItems?.[0] ?? null;
    let quiet = native;
    if (!native) {
        const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
        quiet = new QuickToggle({title: 'Ne pas déranger', iconName: 'notifications-disabled-symbolic', toggleMode: true});
        settings.bind('show-banners', quiet, 'checked', Gio.SettingsBindFlags.INVERT_BOOLEAN);
        grid.add_child(quiet);
        undo.push(() => { Gio.Settings.unbind(quiet, 'checked'); quiet.destroy(); });
    }

    // Memes textes, marges et police que sur GNOME 43.
    const restyle = (actor, style) => {
        if (!actor) return;
        const old = actor.get_style();
        actor.set_style(`${old ?? ''} ${style}`);
        undo.push(() => actor.set_style(old));
    };
    restyle(quick.menu.box, 'font-family: Cantarell; margin-left: 6px; margin-right: 6px;');
    restyle(menu.box, 'font-family: Cantarell;');
    for (const tile of grid.get_children())
        restyle(tile._title, 'font-size: 13px;');
    // Le bouton de la barre ne doit pas rester en surbrillance quand le volet est ouvert.
    restyle(quick, 'background-color: transparent; box-shadow: none;');

    // --- volet : notifications puis curseurs, dans la meme grille que les tuiles
    const list = quick.menu._messageList;
    const view = list._messageView;                       // GNOME 48 et plus
    const sections = () => list._sectionList?.get_children() ?? [];
    const controls = list._dndButton?.get_parent();
    if (controls) hide(controls);
    const header = new St.BoxLayout({style: 'padding: 6px 4px 0 4px;'});
    header.add_child(new St.Label({text: 'Notifications', x_expand: true,
        y_align: Clutter.ActorAlign.CENTER, style: 'font-weight: bold;'}));
    const clear = new St.Button({label: 'Tout effacer', style_class: 'button',
        style: 'border-radius: 16px; padding: 5px 12px; font-size: 13px;'});
    clear.connect('clicked', () => view ? view.clear() : sections().forEach(section => section.clear()));
    header.add_child(clear);
    grid.add_child(header);
    span(header, 2);
    undo.push(() => header.destroy());

    // Pas de barre de defilement : la liste defile au doigt.
    const scroll = list._scrollView;
    const policy = scroll.vscrollbar_policy;
    scroll.vscrollbar_policy = St.PolicyType.EXTERNAL;
    undo.push(() => { scroll.vscrollbar_policy = policy; });
    const position = scroll.vadjustment;
    connect(quick.menu, 'open-state-changed', (_menu, open) => { if (open) position.value = 0; });

    const box = list.get_parent();
    box.remove_child(list);
    grid.add_child(list);
    span(list, 2);
    undo.push(() => { grid.remove_child(list); box.add_child(list); });

    const order = grid.get_children();
    undo.push(() => order.filter(item => item !== quiet && item !== header && item !== list)
        .forEach((item, index) => grid.set_child_at_index(item, index)));
    const tiles = [quick._nightLight, quick._darkMode, quick._powerProfiles, quick._rfkill, quick._autoRotate]
        .flatMap(indicator => indicator?.quickSettingsItems ?? []);
    const sliders = [...quick._brightness.quickSettingsItems, ...quick._volumeOutput.quickSettingsItems];
    for (const item of [...tiles, quiet, header, list, ...sliders]) grid.set_child_above_sibling(item, null);

    // Poignee du bas.
    const handle = new St.Widget({width: 44, height: 4, x_align: Clutter.ActorAlign.CENTER,
        style: 'background-color: rgba(255,255,255,0.45); border-radius: 2px; margin-top: 12px;'});
    (quick.menu._innerBox ?? quick.menu.box).add_child(handle);
    undo.push(() => handle.destroy());

    // --- apparence et hauteur des notifications
    const round = message => message.set_style(`border-radius: ${RADIUS}px; margin: 0 0 8px 0;`);
    const wrap = holder => round(holder.get_first_child?.() ?? holder);
    if (view) {
        restyle(view, 'padding: 0; margin: 0;');
        restyle(scroll, 'padding: 0; margin: 0;');
        restyle(scroll.get_child?.() ?? null, 'padding: 0; margin: 0;');
        // Un groupe de notifications garde sa pile : on n'arrondit que ses messages.
        const each = holder => {
            const message = holder.get_first_child?.();
            if (!message) return;
            if (message.add_style_class_name && !message.get_children().some(child => child.get_first_child?.()?.has_style_class_name?.('message')))
                message.set_style(`border-radius: ${RADIUS}px;`);
        };
        view.get_children().forEach(each);
        connect(view, 'child-added', (_view, holder) => each(holder));
    } else {
        for (const section of sections()) {
            section._list.get_children().forEach(wrap);
            connect(section._list, 'child-added', (_list, holder) => wrap(holder));
        }
    }
    const filled = () => view ? !view.empty : sections().some(section => !section.empty && section.visible);
    const fit = () => {
        const some = filled();
        header.visible = some;
        list.visible = some;
        if (!list.visible) return;
        // La liste prend la place restante et defile : les curseurs restent a l'ecran.
        list.set_style('max-height: none; margin: 0; padding: 0;');
        const area = Main.layoutManager.getWorkAreaForMonitor(Main.layoutManager.primaryIndex);
        const [, whole] = quick.menu.box.get_preferred_height(area.width);
        const [, own] = list.get_preferred_height(area.width);
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const room = Math.max(64, (area.height - 24 * scale - (whole - own)) / scale);
        list.set_style(`max-height: ${Math.floor(room)}px; margin: 0; padding: 0;`);
        list.set_height(own > room * scale ? room * scale : -1);
    };
    const oldStyle = list.get_style();
    undo.push(() => { list.set_style(oldStyle); list.set_height(-1); list.show(); list._sync?.(); });
    let idle = 0;
    const later = () => { idle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { idle = 0; fit(); return GLib.SOURCE_REMOVE; }); };
    undo.push(() => { if (idle) GLib.source_remove(idle); idle = 0; });
    if (view) connect(view, 'notify::empty', later);
    for (const section of sections()) connect(section, 'notify::empty', later);
    connect(quick.menu, 'open-state-changed', (_menu, open) => { if (open) fit(); });
    connect(Main.messageTray, 'queue-changed', later);
    fit();
}
