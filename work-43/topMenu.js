// Menu du haut (maquette n° 8 d'Alyx, 19/12/2026).
//  - glisser depuis la barre : volet (tuiles, notifications, curseurs en bas) ;
//  - toucher les icones de droite : Parametres, Capture d'ecran, Verrouiller, Eteindre ;
//  - toucher la date : rien.
// Le volet est celui de GNOME, seulement reordonne : ses tuiles restent les siennes.
const {Clutter, Gio, GLib, GObject, Shell, St} = imports.gi;
const Main = imports.ui.main;
const PopupMenu = imports.ui.popupMenu;
const {QuickToggle} = imports.ui.quickSettings;
const LoginManager = imports.misc.loginManager;
const SystemActions = imports.misc.systemActions;
const PowerScreen = imports.misc.extensionUtils.getCurrentExtension().imports.powerScreen;

const RADIUS = 27;        // coins d'une notification, comme une tuile

function enable() {
    const undo = [];
    const reset = () => { for (const fn of undo.splice(0).reverse()) { try { fn(); } catch (error) { logError(error, 'topMenu'); } } };
    try { build(undo); } catch (error) { reset(); throw error; }
    return reset;
}

function tools(undo) {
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
    return {connect, hide};
}

// Barre du haut, a droite : son, reseau, batterie (sans pourcentage), alimentation.
// Sert aussi a l'ecran verrouille (lockPad.js).
function dressIcons(undo) {
    const quick = Main.panel.statusArea.quickSettings;
    // Deja faites par l'accueil, qui reste en place sous l'ecran verrouille.
    if (quick._linuxMobileShell3Power) return quick._linuxMobileShell3Power;
    const {connect, hide} = tools(undo);
    // --- icone d'alimentation toujours presente, apres la batterie
    const bar = quick._indicators;
    const power = new St.Icon({style_class: 'system-status-icon', icon_name: 'system-shutdown-symbolic'});
    bar.add_child(power);
    quick._linuxMobileShell3Power = power;
    undo.push(() => { delete quick._linuxMobileShell3Power; power.destroy(); });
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
        const index = bar.get_children().indexOf(quick._volume);
        bar.set_child_below_sibling(quick._volume, quick._network);
        undo.push(() => bar.set_child_at_index(quick._volume, index));
    }
    return power;
}

function build(undo) {
    const {quickSettings: quick, dateMenu} = Main.panel.statusArea;
    const replace = (object, name, value) => {
        const own = Object.getOwnPropertyDescriptor(object, name);
        Object.defineProperty(object, name, {value, writable: true, configurable: true, enumerable: true});
        undo.push(() => { delete object[name]; if (own) Object.defineProperty(object, name, own); });
    };
    const {connect, hide} = tools(undo);

    // --- date : plus de calendrier
    replace(dateMenu.menu, 'toggle', () => {});
    replace(dateMenu.menu, 'open', () => {});

    // --- icones de droite : petit menu
    const menu = new PopupMenu.PopupMenu(quick, 1.0, St.Side.TOP);
    menu.actor.add_style_class_name('panel-menu');
    Main.uiGroup.add_actor(menu.actor);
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
    entry('Paramètres', 'emblem-system-symbolic', () =>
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

    // --- icones : les memes sur l'accueil et sur l'ecran verrouille
    dressIcons(undo);
    const battery = quick._system;

    // --- volet : la ligne du haut est vide, la capture d'ecran est dans le petit menu
    hide(battery._systemItem);

    // --- volet : le haut-parleur et le micro coupent et remettent le son. GNOME ne
    // le fait qu'a partir de la version 44 ; ici c'etait une simple image.
    for (const slider of quick._volume.quickSettingsItems) undo.push(muteButton(slider));
    // Meme marge pour la luminosite : les deux curseurs restent alignes.
    for (const {_icon: icon} of quick._brightness.quickSettingsItems) {
        const style = icon.get_style();
        icon.set_style(`${style ?? ''} margin: 0 6px;`);
        undo.push(() => icon.set_style(style));
    }

    // --- volet : tuile Ne pas deranger
    const grid = quick.menu._grid;
    const span = (actor, columns) => grid.layout_manager.child_set_property(grid, actor, 'column-span', columns);
    const settings = new Gio.Settings({schema_id: 'org.gnome.desktop.notifications'});
    const quiet = new QuickToggle({label: 'Ne pas déranger', iconName: 'notifications-disabled-symbolic', toggleMode: true});
    settings.bind('show-banners', quiet, 'checked', Gio.SettingsBindFlags.INVERT_BOOLEAN);
    grid.add_child(quiet);
    undo.push(() => { Gio.Settings.unbind(quiet, 'checked'); quiet.destroy(); });

    // Le moteur 43 n'a pas la traduction de toutes ses tuiles.
    const french = {'Dark Mode': 'Style sombre', 'Dark Style': 'Style sombre', 'Airplane Mode': 'Mode avion',
        'Auto Rotate': 'Rotation auto', 'Night Light': 'Mode nuit', 'Power Mode': 'Mode puissance'};
    for (const tile of grid.get_children().filter(child => child instanceof QuickToggle || child._label)) {
        const label = tile._label;
        if (!label) continue;
        const style = label.get_style();
        label.set_style('font-size: 13px; padding: 0;');
        undo.push(() => { if (tile !== quiet) label.set_style(style); });
        if (french[tile.label]) {
            const english = tile.label;
            tile.label = french[english];
            undo.push(() => { tile.label = english; });
        }
    }

    // --- volet : notifications puis curseurs, dans la meme grille que les tuiles
    const list = quick.menu._messageList;
    hide(list._dndButton.get_parent());
    const header = new St.BoxLayout({style: 'padding: 6px 4px 0 4px;'});
    header.add_child(new St.Label({text: 'Notifications', x_expand: true,
        y_align: Clutter.ActorAlign.CENTER, style: 'font-weight: bold;'}));
    const clear = new St.Button({label: 'Tout effacer', style_class: 'button',
        style: 'border-radius: 16px; padding: 5px 12px; font-size: 13px;'});
    clear.connect('clicked', () => list._sectionList.get_children().forEach(section => section.clear()));
    header.add_child(clear);
    grid.add_child(header);
    span(header, 2);
    undo.push(() => header.destroy());

    // Pas de barre de defilement : la liste defile au doigt.
    const scroll = list._scrollView;
    const policy = scroll.vscrollbar_policy;
    scroll.vscrollbar_policy = St.PolicyType.EXTERNAL;
    undo.push(() => { scroll.vscrollbar_policy = policy; });
    const position = scroll.vscroll.adjustment;
    const most = () => Math.max(0, position.upper - position.page_size);
    // Seuil plus court que celui du volet, qui se ferme en glissant vers le haut.
    const pan = new Clutter.PanGesture({pan_axis: Clutter.PanAxis.Y, begin_threshold: 8, max_n_points: 1});
    pan.connect('may-recognize', () => most() > 0);
    pan.connect('pan-begin', () => position.remove_transition('value'));
    pan.connect('pan-update', (_pan, _x, y) => { position.value = Math.clamp(position.value - y, 0, most()); });
    pan.connect('pan-end', (_pan, _x, velocity) => {
        const target = Math.clamp(position.value - velocity * 250, 0, most());
        const distance = Math.abs(target - position.value);
        if (distance < 1) return;
        position.ease(target, {mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            duration: Math.clamp(3 * distance / Math.abs(velocity), 100, 1000)});
    });
    scroll.add_action(pan);
    undo.push(() => { scroll.remove_action(pan); position.remove_transition('value'); position.value = 0; });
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
    const sliders = [...quick._brightness.quickSettingsItems, ...quick._volume.quickSettingsItems];
    for (const item of [...tiles, quiet, header, list, ...sliders]) grid.set_child_above_sibling(item, null);

    // Poignee du bas.
    const handle = new St.Widget({width: 44, height: 4, x_align: Clutter.ActorAlign.CENTER,
        style: 'background-color: rgba(255,255,255,0.45); border-radius: 2px; margin-top: 12px;'});
    quick.menu.box.add_child(handle);
    undo.push(() => handle.destroy());

    // --- apparence et hauteur des notifications
    const round = message => message.set_style(`border-radius: ${RADIUS}px; margin: 0 0 8px 0;`);
    for (const section of list._sectionList.get_children()) {
        const wrap = holder => round(holder.get_first_child?.() ?? holder);
        section._list.get_children().forEach(wrap);
        connect(section._list, 'actor-added', (_list, holder) => wrap(holder));
    }
    const fit = () => {
        const some = list._sectionList.get_children().some(section => !section.empty && section.visible);
        header.visible = some;
        list.visible = some && list._sectionList.get_children().some(section => section.allowed);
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
    undo.push(() => { list.set_style(oldStyle); list.set_height(-1); list._sync(); });
    let idle = 0;
    const later = () => { idle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { idle = 0; fit(); return GLib.SOURCE_REMOVE; }); };
    undo.push(() => { if (idle) GLib.source_remove(idle); idle = 0; });
    for (const section of list._sectionList.get_children()) connect(section, 'notify::empty', later);
    connect(quick.menu, 'open-state-changed', (_menu, open) => { if (open) fit(); });
    connect(Main.messageTray, 'queue-changed', later);
    phoshTiles(quick, undo);
    fit();
}

// Tuiles comme sous Phosh 0.34 du Librem 5 (feuille common.css) : trois par ligne, en
// pilule, 8 px de marge autour d une icone de 16 px et d un texte 10pt gras, soit 33 px.
// Un appui long ouvre la page des Parametres qui va avec, comme Phosh.
const PANELS = {_network: 'wifi', _bluetooth: 'bluetooth', _nightLight: 'display', _darkMode: 'background',
    _powerProfiles: 'power', _rfkill: 'wifi', _autoRotate: 'display', _location: 'location',
    _thunderbolt: 'thunderbolt', _system: 'power', _brightness: 'display', _volume: 'sound'};
const HOLD = 600;
function panelOf(quick, item) {
    if (item._linuxMobileShell3Panel) return item._linuxMobileShell3Panel;
    for (const [name, panel] of Object.entries(PANELS)) {
        if (quick[name]?.quickSettingsItems?.includes(item)) {
            // Reseau : la tuile filaire ou mobile ouvre sa propre page.
            if (name === '_network') return /Wired/.test(item.constructor.name) ? 'network' : /Modem|Wwan/i.test(item.constructor.name) ? 'wwan' : 'wifi';
            return panel;
        }
    }
    return /DoNotDisturb/.test(item.constructor.name) ? 'notifications' : null;
}
function openPanel(quick, panel) {
    quick.menu.close(true);
    try {
        Gio.Subprocess.new(['gnome-control-center', panel], Gio.SubprocessFlags.NONE);
    } catch (error) { logError(error, 'LinuxMobileShell3 : Parametres'); return; }
    // Parametres deja ouverts mais ranges (glisser vers le haut) : la commande change bien
    // de page, mais la fenetre reste cachee (vu sur le Librem 5, 23/12/2026). On la ramene
    // quand elle a recu la demande, comme un appui sur son icone du dock.
    const app = Shell.AppSystem.get_default().lookup_app('org.gnome.Settings.desktop') ??
        Shell.AppSystem.get_default().lookup_app('gnome-control-center.desktop');
    if (!app?.get_windows().length) return;
    GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
        const window = app.get_windows()[0];
        if (window) Main.activateWindow(window);
        return GLib.SOURCE_REMOVE;
    });
}
// Un seul suivi sur le volet : une tuile grisee (Filaire sans cable, par exemple) ne recoit
// pas les appuis, mais sa page des Parametres reste utile.
function holdToOpen(quick, tiles, undo) {
    let timer = 0, from = null, held = false;
    const stop = () => { if (timer) GLib.source_remove(timer); timer = 0; from = null; };
    const tileAt = (x, y) => [...tiles].find(tile => {
        if (!tile.visible || !tile.mapped) return false;
        const [tx, ty] = tile.get_transformed_position();
        const [w, h] = tile.get_transformed_size();
        return x >= tx && x < tx + w && y >= ty && y < ty + h;
    });
    // Filtre global : une tuile appuyee prend la main sur le pointeur (GNOME 43), et le
    // volet ne verrait plus le relachement.
    const watch = event => {
        if (!quick.menu.isOpen && !timer && !held) return Clutter.EVENT_PROPAGATE;
        const type = event.type(), {EventType} = Clutter;
        if (type === EventType.BUTTON_PRESS || type === EventType.TOUCH_BEGIN) {
            stop();
            held = false;
            from = event.get_coords();
            const tile = tileAt(...from);
            if (!tile) return Clutter.EVENT_PROPAGATE;
            timer = GLib.timeout_add(GLib.PRIORITY_DEFAULT, HOLD, () => {
                timer = 0;
                const panel = Main.sessionMode.isLocked ? null : panelOf(quick, tile);
                if (!panel) return GLib.SOURCE_REMOVE;
                tile.fake_release?.();
                tile._box?.get_first_child?.()?.fake_release?.();
                held = true;                     // le relachement ne bascule pas la tuile
                openPanel(quick, panel);
                return GLib.SOURCE_REMOVE;
            });
        } else if (type === EventType.MOTION || type === EventType.TOUCH_UPDATE) {
            const [x, y] = event.get_coords();
            if (from && Math.hypot(x - from[0], y - from[1]) > 12) stop();
        } else if (type === EventType.BUTTON_RELEASE || type === EventType.TOUCH_END || type === EventType.TOUCH_CANCEL) {
            stop();
            if (held) { held = false; return Clutter.EVENT_STOP; }
        }
        return Clutter.EVENT_PROPAGATE;
    };
    if (Clutter.Event.add_filter) {
        const id = Clutter.Event.add_filter(global.stage, watch);
        undo.push(() => { stop(); Clutter.Event.remove_filter(id); });
    } else {
        const id = quick.menu.actor.connect('captured-event', (_actor, event) => watch(event));
        undo.push(() => { stop(); quick.menu.actor.disconnect(id); });
    }
}
function phoshTiles(quick, undo) {
    const grid = quick.menu._grid;
    const layout = grid.layout_manager;
    const columns = layout.nColumns;
    const gridStyle = grid.get_style();
    undo.push(() => { grid.set_style(gridStyle); layout.nColumns = columns; });
    const done = new Set();
    const tiles = new Set();
    const wide = new Set();
    // Nombre de colonnes calcule comme le GtkFlowBox de Phosh 0.34 (Librem 5) : a la largeur
    // naturelle de la plus large tuile, 2 par ligne au moins, 3 au plus, 12 px entre elles.
    // Phosh passe a 2 quand les noms ne tiennent pas entiers a 3 (Alyx, 24/12/2026 :
    // « celle d'origine de phosh »).
    let perLine = 0;
    const relayout = () => {
        const monitor = Main.layoutManager.primaryMonitor;
        const avail = grid.width > 0 ? grid.width : (monitor ? monitor.width - 32 : 328);
        let natural = 0;
        // Tuile de Phosh : 12 px de marge de chaque cote, icone de 16 px, 6 px, puis le nom entier.
        for (const tile of tiles) {
            if (!tile.visible) continue;
            const inner = tile instanceof QuickToggle ? tile : tile._box?.get_first_child?.();
            const title = inner?._title ?? inner?._label;
            if (title) natural = Math.max(natural, 24 + 16 + 6 + title.get_preferred_width(-1)[1]);
        }
        let n = natural > 0 ? Math.floor(avail / (natural + 12)) : 3;
        if (natural > 0 && n * 12 + (n + 1) * natural <= avail) n++;
        n = Math.min(3, Math.max(2, n));
        for (const child of wide) { try { layout.get_child_meta(grid, child).column_span = n; } catch (error) { wide.delete(child); } }
        if (n === perLine) return;
        perLine = n;
        layout.nColumns = n;
        // 48 et plus relisent ce nombre dans le theme.
        grid.set_style(`${gridStyle ?? ''} n-columns: ${n};`);
    };
    let relayoutIdle = 0;
    const queueRelayout = () => {
        relayoutIdle ||= GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { relayoutIdle = 0; relayout(); return GLib.SOURCE_REMOVE; });
    };
    undo.push(() => { if (relayoutIdle) GLib.source_remove(relayoutIdle); relayoutIdle = 0; });
    const openId = quick.menu.connect('open-state-changed', (_menu, open) => { if (open) relayout(); });
    undo.push(() => quick.menu.disconnect(openId));
    holdToOpen(quick, tiles, undo);
    const fitTile = child => {
        if (done.has(child)) return;
        done.add(child);
        const meta = layout.get_child_meta(grid, child);
        if (meta && meta.column_span >= 2) {
            const span = meta.column_span;
            meta.column_span = perLine || 3;
            wide.add(child);
            undo.push(() => { wide.delete(child); try { meta.column_span = span; } catch (error) { /* detruite */ } });
        }
        // En 48 et plus, une tuile a fleche contient la vraie tuile.
        const inner = child instanceof QuickToggle ? child : child._box?.get_first_child?.();
        if (!(inner instanceof QuickToggle)) return;
        const style = child.get_style();
        child.set_style(`${style ?? ''} min-height: 33px; border-radius: 99px; padding: 0;`);
        undo.push(() => { try { child.set_style(style); } catch (error) { /* detruite */ } });
        if (inner !== child) {
            const innerStyle = inner.get_style();
            inner.set_style(`${innerStyle ?? ''} min-height: 33px; padding: 0;`);
            undo.push(() => { try { inner.set_style(innerStyle); } catch (error) { /* detruite */ } });
        }
        const title = inner._title ?? inner._label;
        if (title) {
            const old = title.get_style();
            title.set_style(`${old ?? ''} font-size: 10pt; font-weight: bold;`);
            undo.push(() => { try { title.set_style(old); } catch (error) { /* detruite */ } });
        }
        // Sous-titre (« Balanced ») : la tuile garde la hauteur de Phosh.
        const subtitle = inner._subtitle;
        if (subtitle) {
            // GNOME le remontre quand le texte change : il reste cache tant qu'on est la.
            const id = subtitle.connect('notify::visible', () => { if (subtitle.visible) subtitle.hide(); });
            subtitle.hide();
            undo.push(() => { try { subtitle.disconnect(id); subtitle.show(); } catch (error) { /* detruite */ } });
        }
        // Fleche du menu : pas de place a trois par ligne, et Phosh n'en a pas. L'appui
        // long ouvre la page des Parametres, ou se trouve la meme liste.
        if (child._menuButton) {
            const shown = child._menuButton.visible;
            child._menuButton.hide();
            undo.push(() => { try { child._menuButton.visible = shown; } catch (error) { /* detruite */ } });
        }
        tiles.add(child);
        undo.push(() => tiles.delete(child));
        // Un nom qui change (reseau, mode d'alimentation) peut changer le nombre de colonnes.
        if (title) {
            const textId = title.connect('notify::text', queueRelayout);
            undo.push(() => { try { title.disconnect(textId); } catch (error) { /* detruite */ } });
        }
        const shownId = child.connect('notify::visible', queueRelayout);
        undo.push(() => { try { child.disconnect(shownId); } catch (error) { /* detruite */ } });
        queueRelayout();
    };
    grid.get_children().forEach(fitTile);
    relayout();
    // Tuiles et curseurs qui arrivent plus tard (Wi-Fi, micro...).
    // 'actor-added' en 43, 'child-added' ensuite.
    const added = GObject.signal_lookup('child-added', grid) ? 'child-added' : 'actor-added';
    const id = grid.connect(added, (_grid, child) => GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
        if (child.get_parent() === grid) fitTile(child);
        return GLib.SOURCE_REMOVE;
    }));
    undo.push(() => grid.disconnect(id));
}

// Le moteur 43 n'a pas ces traductions, et PulseAudio donne les sorties en anglais.
const SOUND = {'Sound Output': 'Sortie du son', 'Sound Input': 'Entrée du son', 'Analog Output': 'Sortie analogique',
    'Analog Input': 'Entrée analogique', 'Handset': 'Écouteur', 'Speaker': 'Haut-parleur', 'Speakers': 'Haut-parleurs',
    'Headphones': 'Casque', 'Headset': 'Casque avec micro', 'Microphone': 'Micro', 'Internal Microphone': 'Micro interne',
    'Headset Microphone': 'Micro du casque', 'Digital Microphone': 'Micro interne'};

function muteButton(slider) {
    const icon = slider._icon;
    const box = icon.get_parent();
    const button = new St.Button({can_focus: true, style: 'padding: 8px 6px;', accessible_name: 'Couper le son'});
    box.remove_child(icon);
    button.set_child(icon);
    box.insert_child_at_index(button, 0);
    button.connect('clicked', () => {
        const stream = slider.stream;
        if (!stream) return;
        const silent = stream.is_muted || stream.volume === 0;
        if (silent && stream.volume === 0) {      // rien a entendre : remettre un quart
            stream.volume = slider._control.get_vol_max_norm() / 4;
            stream.push_volume();
        }
        stream.change_is_muted(!silent);
    });
    const OFF = ['audio-volume-muted-symbolic', 'microphone-sensitivity-muted-symbolic'];
    const off = slider._hasHeadphones === undefined ? OFF[1] : OFF[0];
    let on = OFF.includes(slider.iconName) ? null : slider.iconName;
    const sync = () => {
        if (!OFF.includes(slider.iconName)) on = slider.iconName;
        slider.iconName = slider.stream?.is_muted ? off : on;
    };
    const translate = (_menu, open) => {
        if (!open) return;
        for (const label of [slider.menu._headerTitle, ...[...slider._deviceItems.values()].map(item => item.label)])
            if (SOUND[label?.text]) label.text = SOUND[label.text];
    };
    const ids = [slider.connect('stream-updated', sync), slider.connect('notify::icon-name', sync)];
    const menuId = slider.menu.connect('open-state-changed', translate);
    sync();
    return () => {
        ids.forEach(id => slider.disconnect(id));
        slider.menu.disconnect(menuId);
        slider.iconName = on;
        button.set_child(null);
        box.insert_child_at_index(icon, 0);
        button.destroy();
    };
}
