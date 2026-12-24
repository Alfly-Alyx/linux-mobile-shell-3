const Env = imports.misc.extensionUtils.getCurrentExtension().imports.environment;
const {placeBelowSystem, isSystemSurface} = imports.misc.extensionUtils.getCurrentExtension().imports.mobileLayers;
const {addSearchMargin, searchWidth} = imports.misc.extensionUtils.getCurrentExtension().imports.touchTargets;
// Local portrait layout adjustments for the user's reference photograph.
// These only change the guest GNOME Shell presentation.
const Main = imports.ui.main;
const Clutter = imports.gi.Clutter;
const St = imports.gi.St;
const Shell = imports.gi.Shell;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Activities = imports.misc.extensionUtils.getCurrentExtension().imports.activitiesView;
const AppDisplay = imports.ui.appDisplay;
const BoxPointer = imports.ui.boxpointer;
const {AppMenu} = imports.ui.appMenu;
const PopupMenu = imports.ui.popupMenu;
const HomeFolders = imports.misc.extensionUtils.getCurrentExtension().imports.homeFolders;
const AppFavorites = imports.ui.appFavorites;
const {releaseButton} = imports.misc.extensionUtils.getCurrentExtension().imports.compat43;
const {OpenAppsCard} = imports.misc.extensionUtils.getCurrentExtension().imports.openAppsCard;
const AppFolderFix = imports.misc.extensionUtils.getCurrentExtension().imports.appFolderFix;
const PanelStyle = imports.misc.extensionUtils.getCurrentExtension().imports.panelStyle;
const ActivityLine = imports.misc.extensionUtils.getCurrentExtension().imports.activityLine;
const TopMenu = imports.misc.extensionUtils.getCurrentExtension().imports.topMenu;
// Alyx 18/12/2026 : un seul bureau, aucune vignette a droite de l'accueil
// (la carte ressemblait a un selecteur de bureaux). Mettre true pour la remettre.
const SHOW_OPEN_APPS_CARD = false;

let restore = [];
let sessionSync = null;
let activitiesShowId = 0;
let cancelOverviewRoute = null;
let startupHomePending = false;
let drawerRequested = false;
let launcherRequested = false;
let folders = null;
let CombinedEdgeClass = null;
// Matched to the visible gray/anthracite tones in the user's reference photo.
// A small transparent component lets each distribution's wallpaper show through.
const LAUNCHER_BACKGROUND = 'rgba(39, 43, 53, 0.90)';
// Largeur du lanceur : la place que laissent les colonnes du bureau (Alyx, 23/12/2026),
// calculee par homeFolders.launcherWidth.
const SEARCH_BACKGROUND = 'rgba(70, 69, 63, 0.90)';
function replace(object, name, value) {
    const own = Object.hasOwn(object, name);
    const previous = object[name];
    restore.push(() => { if (own) object[name] = previous; else delete object[name]; });
    object[name] = value;
}

// The home launcher and search are visible only on the empty desktop.
// Activities uses the native window picker without either launcher.
function addSessionLauncher() {
    const dock = new St.BoxLayout({name: 'mobile-home-launcher', vertical: true, reactive: true,
        style: `background-color: ${LAUNCHER_BACKGROUND}; border-radius: 0 10px 10px 0; padding: 8px 7px; spacing: 8px;`});
    dock._mobileLauncherOverlay = true;
    Main.layoutManager.addChrome(dock, {affectsStruts: false, trackFullscreen: false});
    restore.push(() => { Main.layoutManager.removeChrome(dock); dock.destroy(); });
    placeBelowSystem(dock);
    // Dock shown over an app: a tap anywhere else folds it. Mutter sends
    // clicks on app windows straight to the app, so the stage handlers never
    // see them; a transparent layer under the dock catches them instead.
    const catcher = new St.Widget({name: 'mobile-launcher-catcher', reactive: true});
    Main.layoutManager.addChrome(catcher, {affectsStruts: false, trackFullscreen: false});
    restore.push(() => { Main.layoutManager.removeChrome(catcher); catcher.destroy(); });
    catcher.hide();
    let catcherPress = false;
    const foldLauncher = () => { catcherPress = false; launcherRequested = false; sync(); };
    catcher.connect('button-press-event', () => { catcherPress = true; return Clutter.EVENT_STOP; });
    catcher.connect('button-release-event', () => { if (catcherPress) foldLauncher(); return Clutter.EVENT_STOP; });
    catcher.connect('touch-event', (_actor, event) => {
        const type = event.type();
        if (type === Clutter.EventType.TOUCH_BEGIN) catcherPress = true;
        else if (type === Clutter.EventType.TOUCH_END && catcherPress) foldLauncher();
        else if (type === Clutter.EventType.TOUCH_CANCEL) catcherPress = false;
        return Clutter.EVENT_STOP;
    });
    const homeSearch = new St.Entry({
        name: 'mobile-home-search', can_focus: true,
        hint_text: 'Rechercher…',
        style: `background-color: ${SEARCH_BACKGROUND}; color: white; border: 1px solid rgba(19, 25, 24, 0.9); border-radius: 20px; padding: 3px 10px; min-height: 0; font-size: ${Env.searchFont()}px;`,
    });
    homeSearch.get_hint_actor()?.set_style('color: rgba(255, 255, 255, 0.7);');
    homeSearch.set_primary_icon(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 20}));
    const searchTarget = new St.Widget({name: 'mobile-home-search-target', reactive: true});
    searchTarget.add_child(homeSearch);
    Main.layoutManager.addChrome(searchTarget, {affectsStruts: false, trackFullscreen: false});
    restore.push(() => { Main.layoutManager.removeChrome(searchTarget); searchTarget.destroy(); });
    placeBelowSystem(searchTarget);
    restore.push(addSearchMargin(homeSearch, searchTarget));
    // Appli Environnement : taille du dock et de la recherche, dock sur l'accueil.
    restore.push(Env.connect(() => {
        homeSearch.set_style(`background-color: ${SEARCH_BACKGROUND}; color: white; border: 1px solid rgba(19, 25, 24, 0.9); border-radius: 20px; padding: 3px 10px; min-height: 0; font-size: ${Env.searchFont()}px;`);
        sync();   // defini plus bas, appele seulement apres un changement
        folders?._position?.();
    }));
    let forwardingSearch = false;
    homeSearch.clutter_text.connect('text-changed', () => {
        const text = homeSearch.get_text();
        if (!text || forwardingSearch) return;
        forwardingSearch = true;
        // GNOME rend le focus d'avant en quittant le tiroir : sans ceci, le
        // clavier restait ouvert sur l'accueil.
        global.stage.set_key_focus(null);
        Main.overview.showApps();
        const search = Main.overview.searchEntry;
        search.set_text(text);
        search.grab_key_focus();
        search.clutter_text.set_cursor_position(-1);
        homeSearch.set_text('');
        forwardingSearch = false;
    });
    // Toucher ailleurs que la recherche ou le clavier ferme le clavier.
    const leaveSearch = global.stage.connect('captured-event', (_stage, event) => {
        const type = event.type();
        if (type !== Clutter.EventType.TOUCH_BEGIN && type !== Clutter.EventType.BUTTON_PRESS)
            return Clutter.EVENT_PROPAGATE;
        if (global.stage.get_key_focus() !== homeSearch.clutter_text) return Clutter.EVENT_PROPAGATE;
        const target = global.stage.get_event_actor(event);
        if (!target || !(searchTarget.contains(target) || Main.layoutManager.keyboardBox.contains(target)))
            global.stage.set_key_focus(null);
        return Clutter.EVENT_PROPAGATE;
    });
    restore.push(() => global.stage.disconnect(leaveSearch));
    const favoriteScroll = new St.ScrollView({hscrollbar_policy: St.PolicyType.NEVER,
        vscrollbar_policy: St.PolicyType.EXTERNAL, overlay_scrollbars: true,
        enable_mouse_scrolling: true});
    const favoriteList = new St.BoxLayout({vertical: true, style: 'spacing: 8px;'});
    favoriteScroll.add_actor(favoriteList);
    dock.add_child(favoriteScroll);
    const showApps = new St.Button({name: 'mobile-drawer-button', can_focus: true,
        accessible_name: 'Applications', style: 'padding: 8px;'});
    showApps.set_child(new St.Icon({icon_name: 'view-app-grid-symbolic', icon_size: 44}));
    showApps.connect('clicked', toggleDrawer);
    dock.add_child(showApps);
    const favorites = AppFavorites.getAppFavorites();
    const apps = Shell.AppSystem.get_default();
    const openAppsCard = new OpenAppsCard(() => showActivities());
    restore.push(() => openAppsCard.destroy());
    function position() {
        const monitor = Main.layoutManager.primaryMonitor;
        const barWidth = searchWidth(monitor.width);
        const LAUNCHER = HomeFolders.launcherWidth(monitor.width);
        // Icones du lanceur comme celles du tiroir (48) quand la place le permet.
        // Dock un peu plus petit (Alyx, 23/12/2026) : icones de 44 px au lieu de 48 ; la
        // largeur suit toujours la place restante.
        // Taille reglable dans l'appli Environnement (24/12/2026), 44 d'origine.
        const iconSize = LAUNCHER >= 80 ? Env.dockIconSize() : Math.min(40, Env.dockIconSize());
        for (const button of [showApps, ...favoriteList.get_children()]) {
            const icon = button.get_child();
            if (icon && icon.icon_size !== iconSize) icon.icon_size = iconSize;
        }
        const [, natural] = favoriteList.get_preferred_height(iconSize + 16);
        // Barre centree : le dock est a cote d'elle, pas dessous, et peut prendre toute
        // la hauteur. 80 = bouton des applis et marges ; iconSize + 24 = une icone et son espace.
        const beside = (monitor.width - barWidth) / 2 > LAUNCHER;
        const room = monitor.height - Main.panel.height - (beside ? 80 : 190);
        favoriteScroll.set_height(Math.min(natural, Math.max(iconSize + 16, beside ? Math.floor((room + 8) / (iconSize + 24)) * (iconSize + 24) - 8 : room)));
        const [, height] = dock.get_preferred_height(LAUNCHER);
        dock.set_position(monitor.x, monitor.y + Math.max(Main.panel.height, Math.round((monitor.height - height) / 2)));
        dock.set_width(LAUNCHER);
        searchTarget.set_position(monitor.x + Math.round((monitor.width - barWidth) / 2), monitor.y + Main.panel.height + 21);
        searchTarget.set_size(barWidth, Env.searchTarget());
        homeSearch.set_position(0, 9);
        homeSearch.set_size(barWidth, Env.searchHeight());
        dock.queue_relayout();
        searchTarget.queue_relayout();
        Main.uiGroup.queue_relayout();
    }
    function rebuild() {
        favoriteList.destroy_all_children();
        const list = [...favorites.getFavorites()];
        for (const app of list) {
            const button = new St.Button({can_focus: true, style_class: 'dash-item-container',
                accessible_name: app.get_name(), style: 'padding: 8px;'});
            button.set_child(app.create_icon_texture(44));
            attachLauncherMenu(button, app);
            favoriteList.add_child(button);
        }
        position();
    }
    let dockDestroyed = false;
    dock.connect('destroy', () => { dockDestroyed = true; });
    // Appli en cours de lancement : le dock se replie tout de suite, sans attendre sa
    // fenetre (Alyx, 23/12/2026 : plusieurs secondes sur le Librem 5).
    const launching = new Set();
    let launchTimer = 0;
    const stopLaunch = () => { if (launchTimer) GLib.source_remove(launchTimer); launchTimer = 0; launching.clear(); };
    // Arrivee et depart du dock en glissant depuis le bord gauche (Alyx, 23/12/2026).
    let dockWanted = dock.visible;
    const slideDock = wanted => {
        if (wanted === dockWanted) return;
        dockWanted = wanted;
        dock.remove_transition('translation-x');
        const away = -(dock.width || 80);
        if (wanted) {
            dock.translation_x = away;
            dock.show();
            dock.ease({translation_x: 0, duration: 180, mode: Clutter.AnimationMode.EASE_OUT_QUAD});
        } else if (dock.visible) {
            dock.ease({translation_x: away, duration: 160, mode: Clutter.AnimationMode.EASE_IN_QUAD,
                onStopped: finished => { if (finished && !dockWanted) { dock.hide(); dock.translation_x = 0; } }});
        }
    };
    const sync = () => {
        if (dockDestroyed) return;
        const workspace = global.workspace_manager.get_active_workspace();
        // Une fenetre compte des que son contenu est a l'ecran (premiere image dessinee),
        // pas avant : le Store ouvre une fenetre vide bien avant de s'afficher.
        const visibleWindow = workspace.list_windows().some(window =>
            !window.skip_taskbar && !window.minimized && !undrawn.has(window) &&
            (drawn.has(window) || window.showing_on_its_workspace()));
        const atHome = !visibleWindow && !Main.overview.visible && !Activities.isVisible() && !Main.sessionMode.isLocked;
        if (visibleWindow) stopLaunch();
        // Alyx 18/12 : le dock se retracte quand le tiroir d applis est ouvert.
        // Dock et barre de recherche partent ensemble, quand la fenetre de l'appli arrive
        // (Alyx, 23/12/2026 : au lancement, trop tot pour l'un, trop tard pour l'autre).
        // Dock cache sur l'accueil (appli Environnement) : le glisser depuis la gauche le montre.
        const shown = ((atHome && Env.dockOnHome()) || launcherRequested) &&
            (!Activities.isVisible() || launcherRequested) && !Main.sessionMode.isLocked;
        slideDock(shown);
        if (shown && launcherRequested)
            placeBelowSystem(dock);
        catcher.visible = shown && launcherRequested && (!atHome || !Env.dockOnHome());
        if (catcher.visible) {
            const monitor = Main.layoutManager.primaryMonitor;
            catcher.set_position(monitor.x, monitor.y + Main.panel.height);
            catcher.set_size(monitor.width, monitor.height - Main.panel.height);
            if (catcher.get_parent() === dock.get_parent()) dock.get_parent().set_child_below_sibling(catcher, dock);
        }
        searchTarget.visible = atHome && !drawerRequested && Env.searchShown();
        folders?.setVisible(atHome && !drawerRequested);
        openAppsCard.setVisible(SHOW_OPEN_APPS_CARD && atHome && !drawerRequested);
        position();
    };
    let syncSource = 0;
    const queueSync = () => {
        if (dockDestroyed) return;
        if (!syncSource) syncSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            syncSource = 0; sync(); return GLib.SOURCE_REMOVE;
        });
    };
    const signals = [];
    restore.push(() => { if (syncSource) GLib.source_remove(syncSource); for (const [object, id] of signals) object.disconnect(id); });
    // Un par un : si une connexion echoue, les precedentes sont deja annulables.
    const watch = (object, name, handler) => signals.push([object, object.connect(name, handler)]);
    watch(favorites, 'changed', rebuild);
    watch(apps, 'app-state-changed', (_apps, app) => {
        if (app.state === Shell.AppState.STARTING) {
            launching.add(app);
            if (launchTimer) GLib.source_remove(launchTimer);
            // Une appli qui ne s'ouvre jamais rend le dock.
            launchTimer = GLib.timeout_add_seconds(GLib.PRIORITY_DEFAULT, 15, () => { launchTimer = 0; launching.clear(); sync(); return GLib.SOURCE_REMOVE; });
        } else {
            launching.delete(app);
        }
        queueSync();
    });
    restore.push(stopLaunch);
    watch(Main.overview, 'showing', sync);
    watch(Main.overview, 'hidden', sync);
    watch(Main.layoutManager, 'monitors-changed', position);
    watch(Main.panel, 'notify::height', position);
    watch(Main.sessionMode, 'updated', sync);
    watch(global.display, 'notify::focus-window', () => {
        const window = global.display.focus_window;
        if (window && !window.skip_taskbar) {
            const hadOverlay = launcherRequested;
            launcherRequested = false;
            if (hadOverlay && Activities.isVisible()) Activities.hide();
        }
        queueSync();
    });
    watch(global.workspace_manager, 'active-workspace-changed', queueSync);
    for (const name of ['destroy', 'minimize', 'unminimize'])
        watch(global.window_manager, name, queueSync);
    // Une fenetre qui arrive : tout de suite, sans attendre que l'appli laisse du temps libre
    // (la Calculatrice gardait la barre de recherche une demi-seconde par-dessus elle).
    // Meme regle pour toutes les applis, sans delai : dock et recherche partent a la premiere
    // image de la fenetre (Alyx, 23/12/2026 : trop tot pour le Store, trop tard pour la
    // Calculatrice quand on suivait la creation de la fenetre).
    const drawn = new WeakSet(), undrawn = new WeakSet();
    // Jamais pendant le dessin de l'image (le signal en vient) : changer l'accueil a ce
    // moment-la recalcule la mise en page au milieu d'un dessin. Juste apres, avant le
    // reste du travail de GNOME (priorite haute), donc sans retard visible.
    let soon = 0;
    const syncSoon = () => {
        if (soon || dockDestroyed) return;
        soon = GLib.idle_add(GLib.PRIORITY_HIGH, () => { soon = 0; sync(); return GLib.SOURCE_REMOVE; });
    };
    restore.push(() => { if (soon) GLib.source_remove(soon); soon = 0; });
    watch(global.display, 'window-created', (_display, window) => {
        if (window.skip_taskbar) return;
        undrawn.add(window);
        const actor = window.get_compositor_private();
        let fallback = 0;
        const done = () => {
            if (fallback) GLib.source_remove(fallback);
            fallback = 0;
            if (!undrawn.has(window)) return;
            undrawn.delete(window);
            drawn.add(window);
            syncSoon();
        };
        // Securite : une fenetre qui ne previent jamais compte au bout de 3 s.
        fallback = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 3000, () => { fallback = 0; done(); return GLib.SOURCE_REMOVE; });
        if (actor) actor.connect('first-frame', done);
        else window.connect('shown', done);
    });
    watch(global.window_manager, 'map', syncSoon);
    let outsidePress = null;
    const dismiss = global.stage.connect('captured-event', (_stage, event) => {
        const type = event.type();
        const touch = [Clutter.EventType.TOUCH_BEGIN, Clutter.EventType.TOUCH_UPDATE,
            Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL].includes(type);
        const rawSequence = touch ? event.get_event_sequence() : null;
        const sequence = rawSequence?.get_slot ? rawSequence.get_slot() : rawSequence;
        const begin = type === Clutter.EventType.TOUCH_BEGIN ||
            (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 1);
        if (outsidePress) {
            if (begin) return Clutter.EVENT_STOP;
            const owned = outsidePress.touch === touch && (!touch || sequence === outsidePress.sequence);
            if (owned) {
                if ([Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL,
                    Clutter.EventType.BUTTON_RELEASE].includes(type)) outsidePress = null;
                return Clutter.EVENT_STOP;
            }
        }
        { const grab = global.stage.get_grab_actor?.(); if (grab && isSystemSurface(grab)) return Clutter.EVENT_PROPAGATE; }
        if (!launcherRequested || drawerRequested || !begin) return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        let source = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        if (isSystemSurface(source)) return Clutter.EVENT_PROPAGATE;
        while (source) {
            if (source._mobileLauncherOverlay) return Clutter.EVENT_PROPAGATE;
            source = source.get_parent();
        }
        launcherRequested = false;
        sync();
        // The first outside tap only folds this temporary overlay. The next
        // tap follows the underlying view's normal card/background behavior.
        outsidePress = {touch, sequence};
        return Clutter.EVENT_STOP;
    });
    restore.push(() => global.stage.disconnect(dismiss));
    sessionSync = queueSync;
    restore.push(() => sessionSync = null);
    rebuild();
    sync();
}

// Mouse fallback band for edge swipes (touch uses the native gestures).
const MOUSE_EDGE = 14;

function addEdgeGestures() {
    const nativeEdge = Main.overview._singleFingerOverviewEdgeDrag;
    if (nativeEdge) {
        const enabled = nativeEdge.enabled;
        nativeEdge.enabled = false;
        restore.push(() => nativeEdge.enabled = enabled);
    }
    // Let the compositor arbitrate touch sequences. Native edge recognition
    // covers 35 logical pixels, and cancels client input only for a gesture.
    // Normal taps close to an edge remain available to the application.
    for (const tracker of [Main.overview._singleFingerOverviewGesture,
        Main.overview._singleFingerWorkspacesGesture]) {
        if (!tracker?._panGesture) continue;
        const enabled = tracker._panGesture.enabled;
        tracker._panGesture.enabled = false;
        restore.push(() => tracker._panGesture.enabled = enabled);
    }
    const nativeActions = [];
    let nativePending = 0;
    restore.push(() => {
        if (nativePending) GLib.source_remove(nativePending);
        for (const gesture of nativeActions) global.stage.remove_action(gesture);
    });
    const EdgeBase = imports.ui.edgeDragAction.EdgeDragAction;
    if (!CombinedEdgeClass) CombinedEdgeClass = imports.gi.GObject.registerClass(class LinuxMobileShell343CombinedEdgeOct08 extends EdgeBase {
        vfunc_points_began(points) {
            const monitor = Main.layoutManager.primaryMonitor;
            const point = points[0].latest_coords;
            this._side = point.y > monitor.y + monitor.height - 35 ? St.Side.BOTTOM
                : point.x < monitor.x + 35 ? St.Side.LEFT : St.Side.RIGHT;
            super.vfunc_points_began(points);
            // Keep slow, deliberate edge gestures valid on a small touchscreen.
            // The native 300 ms cancellation was too short under ARM emulation.
            // Direction/distance checks still decide; a tap never activates.
            if (this._cancelTimeoutId) {
                GLib.source_remove(this._cancelTimeoutId);
                this._cancelTimeoutId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 1200, () => {
                    if (this.state === Clutter.GestureState.POSSIBLE)
                        this.set_state(Clutter.GestureState.CANCELLED);
                    this._cancelTimeoutId = 0;
                    return GLib.SOURCE_REMOVE;
                });
            }
        }
        _isNearMonitorEdge(point) {
            const monitor = Main.layoutManager.primaryMonitor;
            const {x, y} = point.latest_coords;
            if (Main.sessionMode.isLocked || y < monitor.y + Main.panel.height) return false;
            return this._side === St.Side.BOTTOM ? y > monitor.y + monitor.height - 35
                : this._side === St.Side.LEFT ? x < monitor.x + 35
                : x > monitor.x + monitor.width - 35;
        }
    });
    const gesture = new CombinedEdgeClass(St.Side.BOTTOM, Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW);
    gesture.connect('activated', () => {
        const side = gesture._side;
        // The native gesture took the sequence (it also takes mouse drags in
        // GNOME 43): drop any mouse-strip drag, whose release will never come.
        clear();
        if (nativePending) GLib.source_remove(nativePending);
        nativePending = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            nativePending = 0;
            if (side === St.Side.BOTTOM) showHome();
            else if (side === St.Side.LEFT) showLauncher();
            else showActivities();
            return GLib.SOURCE_REMOVE;
        });
    });
    global.stage.add_action_full('linux-mobile-shell-3-edges', Clutter.EventPhase.CAPTURE, gesture);
    nativeActions.push(gesture);
    // Keep the narrow mouse-drag fallback. Touch uses the native gestures above.
    const bottom = new St.Widget({name: 'photo-bottom-edge', reactive: true, style: 'background-color: transparent;'});
    const left = new St.Widget({name: 'photo-left-edge', reactive: true, style: 'background-color: transparent;'});
    const right = new St.Widget({name: 'photo-right-edge', reactive: true, style: 'background-color: transparent;'});
    for (const actor of [bottom, right, left]) {
        Main.layoutManager.addChrome(actor, {affectsStruts: false, trackFullscreen: false});
        restore.push(() => { Main.layoutManager.removeChrome(actor); actor.destroy(); });
        placeBelowSystem(actor);
    }
    // Alyx 18/12 : le glissement du bas cache l'appli (sans la fermer) meme
    // quand le clavier visuel est ouvert : la bande du bas passe au-dessus.
    const keyboardBox = Main.layoutManager.keyboardBox;
    if (keyboardBox && keyboardBox.get_parent() === bottom.get_parent())
        bottom.get_parent().set_child_above_sibling(bottom, keyboardBox);
    // Le geste du bas du clavier visuel (GNOME 48 et 49) prenait le meme
    // glissement pour ouvrir le clavier : on le coupe.
    const oskDrag = Main.keyboard?._bottomDragGesture;
    if (oskDrag) {
        const oskEnabled = oskDrag.enabled;
        restore.push(() => oskDrag.enabled = oskEnabled);
        oskDrag.enabled = false;
        const oskId = oskDrag.connect('notify::enabled', () => { if (oskDrag.enabled) oskDrag.enabled = false; });
        restore.push(() => oskDrag.disconnect(oskId));
    }
    let active = null;
    let swallowRelease = false;
    let grab = null;
    let actionSource = 0;
    function clear() { active = null; grab?.dismiss(); grab = null; }
    function sync() {
        const monitor = Main.layoutManager.primaryMonitor;
        bottom.set_position(monitor.x, monitor.y + monitor.height - MOUSE_EDGE);
        bottom.set_size(monitor.width, MOUSE_EDGE);
        right.set_position(monitor.x + monitor.width - MOUSE_EDGE, monitor.y + Main.panel.height);
        right.set_size(MOUSE_EDGE, monitor.height - Main.panel.height - MOUSE_EDGE);
        left.set_position(monitor.x, monitor.y + Main.panel.height);
        left.set_size(MOUSE_EDGE, monitor.height - Main.panel.height - MOUSE_EDGE);
        left.visible = !Main.sessionMode.isLocked;
        bottom.visible = !Main.sessionMode.isLocked;
        right.visible = !Main.sessionMode.isLocked && !Activities.isVisible();
    }
    function begin(actor, event, side) {
        if (Main.sessionMode.isLocked || event.type() === Clutter.EventType.TOUCH_BEGIN) return Clutter.EVENT_PROPAGATE;
        if (event.type() === Clutter.EventType.BUTTON_PRESS && event.get_button() !== 1)
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        clear();
        active = {x, y, side};
        grab = global.stage.grab(actor);
        return Clutter.EVENT_STOP;
    }
    for (const [actor, side] of [[bottom, 'bottom'], [right, 'right'], [left, 'left']]) {
        actor.connect('button-press-event', (widget, event) => begin(widget, event, side));
        actor.connect('touch-event', (widget, event) => event.type() === Clutter.EventType.TOUCH_BEGIN
            ? begin(widget, event, side) : handleEvent(widget, event));
        actor.connect('motion-event', (widget, event) => handleEvent(widget, event));
        actor.connect('button-release-event', (widget, event) => handleEvent(widget, event));
    }
    function handleEvent(stage, event) {
        // A press means the previous release was lost (its actor was hidden).
        if (swallowRelease && [Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(event.type()))
            swallowRelease = false;
        if (swallowRelease) {
            if ([Clutter.EventType.BUTTON_RELEASE, Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL].includes(event.type()))
                swallowRelease = false;
            return Clutter.EVENT_STOP;
        }
        // A new press while a drag is still recorded: its release went to a
        // native edge gesture (GNOME 43 also recognizes mouse drags).
        if (active && [Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(event.type())) clear();
        if (!active) return Clutter.EVENT_PROPAGATE;
        const type = event.type();
        if ([Clutter.EventType.MOTION, Clutter.EventType.TOUCH_UPDATE].includes(type)) {
            const [x, y] = event.get_coords();
            const dx = active.x - x, dy = active.y - y;
            const distance = active.side === 'bottom' ? dy : active.side === 'left' ? -dx : dx;
            const cross = active.side === 'bottom' ? dx : dy;
            // The action waits for the release: showing a view mid-drag hid
            // this strip and lost the release, which left the input stuck.
            if (distance > 40 && distance > Math.abs(cross)) active.triggered = true;
            return Clutter.EVENT_STOP;
        }
        if ([Clutter.EventType.BUTTON_RELEASE, Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL].includes(type)) {
            const side = active.triggered && type !== Clutter.EventType.TOUCH_CANCEL ? active.side : null;
            clear();
            if (side && !actionSource) actionSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                actionSource = 0; if (side === 'bottom') showHome(); else if (side === 'left') showLauncher(); else showActivities(); return GLib.SOURCE_REMOVE;
            });
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
    const links = [];
    restore.push(() => {
        clear();
        if (actionSource) GLib.source_remove(actionSource);
        for (const [object, id] of links) object.disconnect(id);
    });
    links.push([global.stage, global.stage.connect('captured-event', handleEvent)]);
    links.push([Main.layoutManager, Main.layoutManager.connect('monitors-changed', sync)]);
    links.push([Main.sessionMode, Main.sessionMode.connect('updated', sync)]);
    const previousSync = sessionSync;
    restore.push(() => sessionSync = previousSync);
    sessionSync = () => { previousSync?.(); sync(); };
    sync();
}

function toggleDrawer() {
    if (Main.sessionMode.isLocked) return;   // bureau garde sous l'ecran verrouille, inerte
    if (drawerRequested) showHome(); else Main.overview.showApps();
}

function showLauncher() {
    if (Main.sessionMode.isLocked) return;   // bureau garde sous l'ecran verrouille, inerte
    launcherRequested = true;
    Main.keyboard.close();   // il cachait les 9 points
    sessionSync?.();
}

function showHome() {
    if (Main.sessionMode.isLocked) return;   // bureau garde sous l'ecran verrouille, inerte
    cancelOverviewRoute?.();
    drawerRequested = false;
    launcherRequested = false;
    global.stage.set_key_focus(null);
    Main.keyboard.close();
    if (activitiesShowId) Main.overview.disconnect(activitiesShowId);
    activitiesShowId = 0;
    Activities.hide();
    Main.overview._overview.controls._searchController.reset();
    // Minimize windows without closing apps or discarding their contents.
    for (const window of global.workspace_manager.get_active_workspace().list_windows()) {
        if (!window.skip_taskbar && !window.minimized && window.can_minimize())
            window.minimize();
    }
    Main.overview.hide();
    sessionSync?.();
}

function toggleActivities() {
    if (Main.sessionMode.isLocked) return;   // bureau garde sous l'ecran verrouille, inerte
    // A second press on Activités returns to the home screen.
    if (Activities.isVisible()) showHome(); else showActivities();
}

function showActivities() {
    if (Main.sessionMode.isLocked) return;   // bureau garde sous l'ecran verrouille, inerte
    cancelOverviewRoute?.();
    drawerRequested = false;
    launcherRequested = false;
    sessionSync?.();
    Main.overview._overview.controls._searchController.reset();
    if (Main.overview.visible) {
        if (!activitiesShowId) activitiesShowId = Main.overview.connect('hidden', () => {
            Main.overview.disconnect(activitiesShowId);
            activitiesShowId = 0;
            Activities.show();
            Main.keyboard.close();
        });
        Main.overview.hide();
    } else {
        Activities.show();
        Main.keyboard.close();
    }
}


function attachLauncherMenu(button, app) {
    let menu = null, timeout = 0, start = null, suppress = false;
    const manager = new PopupMenu.PopupMenuManager(button);
    const cancel = () => { if (timeout) GLib.source_remove(timeout); timeout = 0; };
    const open = () => {
        cancel();
        if (!button.mapped) return;
        suppress = true; releaseButton(button);
        if (!menu) {
            menu = new AppMenu(button, St.Side.LEFT, {favoritesSection: true, showSingleWindows: true});
            menu.setApp(app);
            menu.actor._mobileLauncherOverlay = true;
            Main.uiGroup.add_child(menu.actor); manager.addMenu(menu);
        }
        placeBelowSystem(menu.actor);
        menu.open(); manager.ignoreRelease();
    };
    const begin = event => {
        suppress = false; start = event.get_coords(); cancel();
        timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 600, () => {
            timeout = 0; open(); return GLib.SOURCE_REMOVE;
        });
    };
    button.connect('button-press-event', (_actor, event) => {
        if (event.get_button() === 3) { open(); return Clutter.EVENT_STOP; }
        if (event.get_button() === 1) begin(event);
        return Clutter.EVENT_PROPAGATE;
    });
    button.connect('motion-event', (_actor, event) => {
        const [x, y] = event.get_coords();
        if (start && Math.hypot(x - start[0], y - start[1]) > 16) cancel();
        return Clutter.EVENT_PROPAGATE;
    });
    button.connect('button-release-event', () => { cancel(); return suppress ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE; });
    button.connect('touch-event', (_actor, event) => {
        if (event.type() === Clutter.EventType.TOUCH_BEGIN) begin(event);
        if (event.type() === Clutter.EventType.TOUCH_UPDATE) {
            const [x, y] = event.get_coords();
            if (start && Math.hypot(x - start[0], y - start[1]) > 16) cancel();
        }
        if ([Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL].includes(event.type())) cancel();
        return suppress ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
    });
    button.connect('clicked', () => { cancel(); if (!suppress) { drawerRequested = false; launcherRequested = false; Activities.hide(); app.activate(); Main.overview.hide(); sessionSync?.(); } });
    button.connect('notify::mapped', () => { if (!button.mapped) { cancel(); menu?.close(); } });
    button.connect('destroy', () => { cancel(); menu?.destroy(); });
}

function configureFavorites() {
    // Match this GNOME Mobile release's boolean takeGrab API. V-Shell's
    // desktop override instead treats this argument as a numeric arrow side.
    replace(AppDisplay.AppIcon.prototype, 'popupMenu', function(takeGrab = true) {
        this.setForcedHighlight(true);
        if (!this._mobileNativeMenu && this._menu) {
            this._menu.destroy();
            this._menu = null;
        }
        this._mobileNativeMenu = true;
        if (!this._menu) {
            // Sur le cote, le menu sortait de l'ecran en portrait : il s'ouvre dessous ou dessus.
            const {width, height} = Main.layoutManager.primaryMonitor;
            this._menu = new AppMenu(this, height > width ? St.Side.TOP : this._popupMenuSide, {
                favoritesSection: true, showSingleWindows: true,
            });
            this._menu.setApp(this.app);
            this._menu.connect('open-state-changed', (_menu, open) => {
                if (!open) this._onMenuPoppedDown();
            });
            Main.overview.connectObject('hiding', () => this._menu.close(), this);
            Main.uiGroup.add_child(this._menu.actor);
            this._menuManager.addMenu(this._menu);
        }
        this.emit('menu-state-changed', true);
        this._menu.modal = takeGrab;
        placeBelowSystem(this._menu.actor);
        this._menu.open(BoxPointer.PopupAnimation.FULL);
        this._menuManager.ignoreRelease();
        this.emit('sync-tooltip');
        return false;
    });
    const dash = Main.overview.dash;
    const originalOpacity = dash.opacity;
    const reactiveActors = new Map();
    const silence = actor => {
        if (actor.reactive && !reactiveActors.has(actor)) {
            const id = actor.connect('destroy', () => reactiveActors.delete(actor));
            reactiveActors.set(actor, id);
            actor.reactive = false;
        }
        for (const child of actor.get_children()) silence(child);
    };
    restore.push(() => {
        dash.opacity = originalOpacity;
        for (const [actor, id] of reactiveActors) { actor.disconnect(id); actor.reactive = true; }
        reactiveActors.clear();
    });
    dash.opacity = 0;
    silence(dash);
    restore.push(() => dash._queueRedisplay());
    const redisplay = dash._redisplay;
    replace(dash, '_redisplay', function(...args) {
        // Scope the running-app filter to this one synchronous dash refresh.
        // The real Shell.AppSystem is never altered.
        const system = this._appSystem;
        this._appSystem = {get_running: () => []};
        try { return redisplay.apply(this, args); }
        finally { this._appSystem = system; silence(this); }
    });
    dash._queueRedisplay();
    // Pinning is an explicit menu action, never a side effect of launching.
    const update = AppMenu.prototype._updateFavoriteItem;
    replace(AppMenu.prototype, '_updateFavoriteItem', function() {
        update.call(this);
        const appInfo = this._app?.app_info;
        this._toggleFavoriteItem.visible = !!(appInfo && this._enableFavorites &&
            global.settings.is_writable('favorite-apps') &&
            this._parentalControlsManager.shouldShowApp(appInfo));
        if (this._app) this._toggleFavoriteItem.label.text =
            this._appFavorites.isFavorite(this._app.get_id()) ? 'Retirer du lanceur' : 'Ajouter au lanceur';
        this._toggleFavoriteItem.set_style('min-height: 48px;');
        if (!this._mobileDesktopItem) {
            this._mobileDesktopItem = this.addAction('Ajouter au bureau', () => addToDesktop(this._app));
            this._mobileDesktopItem.set_style('min-height: 48px;');
        }
        this._mobileDesktopItem.visible = Boolean(appInfo?.get_filename?.());
    });
    // Disallow drag-and-drop pinning: additions use the explicit menu only.
    if (dash.acceptDrop) replace(dash, 'acceptDrop', () => false);
}


// « Ajouter au bureau » dans le menu d'une appli (Alyx, 22/12/2026) : copie son fichier
// d'appli dans le dossier du bureau, ou homeFolders le montre et l'ouvre.
function desktopDirectory() {
    const home = GLib.get_home_dir();
    const configured = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
    return Gio.File.new_for_path(configured && configured !== home ? configured : GLib.build_filenamev([home, 'Desktop']));
}
function addToDesktop(app) {
    const source = app?.app_info?.get_filename?.();
    if (!source) return;
    try {
        const directory = desktopDirectory();
        try { directory.make_directory_with_parents(null); } catch (error) {
            if (!error.matches(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS)) throw error;
        }
        Gio.File.new_for_path(source).copy(directory.get_child(app.get_id()), Gio.FileCopyFlags.NONE, null, null);
    } catch (error) {
        const already = error.matches?.(Gio.IOErrorEnum, Gio.IOErrorEnum.EXISTS);
        Main.notify(app.get_name(), already ? 'Déjà sur le bureau.' : 'Impossible de l’ajouter au bureau.');
    }
}

function routeOverview() {
    const overview = Main.overview;
    const controls = overview._overview.controls;
    const nativeShow = overview.show.bind(overview);
    let reroute = 0;
    const cancelRoute = () => {
        if (reroute) GLib.source_remove(reroute);
        reroute = 0;
    };
    cancelOverviewRoute = cancelRoute;
    restore.push(() => {
        cancelRoute();
        if (cancelOverviewRoute === cancelRoute) cancelOverviewRoute = null;
        overview._overview.opacity = 255;
    });
    const openDrawer = () => {
        cancelRoute();
        drawerRequested = true;
        launcherRequested = false;
        Activities.hide();
        overview._overview.opacity = 255;
        nativeShow(2);
        sessionSync?.();
    };
    replace(overview, 'showApps', openDrawer);
    replace(overview, 'show', (state = 1) => {
        if (state === 2) {
            // Ignore the mobile shell's automatic drawer on an empty desktop.
            if (drawerRequested) nativeShow(2);
        } else if (!startupHomePending) showActivities();
    });
    replace(overview, 'toggle', () => {
        if (Activities.isVisible() || overview.visible) showHome();
        else showActivities();
    });
    replace(overview, 'focusSearch', () => { openDrawer(); overview.searchEntry.grab_key_focus(); });
    const oldOpacity = controls._workspacesDisplay.opacity;
    controls._workspacesDisplay.opacity = 0;
    restore.push(() => controls._workspacesDisplay.opacity = oldOpacity);
    // Transparent, il recevait quand meme les icones deposees dans le tiroir : elles
    // quittaient leur place et repartaient en fin de liste.
    Shell.util_set_hidden_from_pick(controls._workspacesDisplay, true);
    restore.push(() => Shell.util_set_hidden_from_pick(controls._workspacesDisplay, false));
    // Meme raison pour le dock d'origine, invisible : il prenait les icones posees a gauche du tiroir.
    Shell.util_set_hidden_from_pick(Main.overview.dash, true);
    restore.push(() => Shell.util_set_hidden_from_pick(Main.overview.dash, false));
    const connect = (object, signal, handler) => {
        const id = object.connect(signal, handler);
        restore.push(() => object.disconnect(id));
    };
    // Apres une recherche, GNOME rend ce calque visible : un apercu du bureau
    // se dessinait en gris sur la premiere rangee du tiroir.
    connect(controls._workspacesDisplay, 'notify::opacity', display => {
        if (display.opacity) { display.remove_transition('opacity'); display.opacity = 0; }
    });
    // The mobile shell can re-enable its native edge gesture while hiding.
    // Keep it disabled; our bottom and right edge handlers own those actions.
    for (const name of ['_singleFingerOverviewEdgeDrag', '_singleFingerOverviewGesture',
        '_threeFingerOverviewGesture', '_singleFingerWorkspacesGesture', '_threeFingerWorkspacesGesture', '_swipeTracker']) {
        const gesture = overview[name];
        if (!gesture) continue;
        const enabled = gesture.enabled;
        // Avant connect : l'annulation coupe d'abord le signal, puis rend l'etat.
        restore.push(() => gesture.enabled = enabled);
        gesture.enabled = false;
        try { connect(gesture, 'notify::enabled', () => { if (gesture.enabled) gesture.enabled = false; }); }
        catch (_) { /* Some tracker wrappers expose a JS setter without GObject notify. */ }
    }
    if (overview._changeShownState) {
        const change = overview._changeShownState;
        replace(overview, '_changeShownState', function(...args) {
            try { return change.apply(this, args); }
            finally { if (this._singleFingerOverviewEdgeDrag) this._singleFingerOverviewEdgeDrag.enabled = false; }
        });
    }
    connect(overview, 'showing', () => {
        if (drawerRequested || startupHomePending) return;
        overview._overview.opacity = 0;
        if (!reroute) reroute = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            reroute = 0;
            if (!startupHomePending && overview.visible && !drawerRequested) showActivities();
            return GLib.SOURCE_REMOVE;
        });
    });
    connect(overview, 'shown', () => {
        if (!drawerRequested && !reroute) reroute = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            reroute = 0; if (!drawerRequested) showHome(); return GLib.SOURCE_REMOVE;
        });
    });
    connect(overview, 'hidden', () => { drawerRequested = false; overview._overview.opacity = 255; });
    const state = controls._stateAdjustment;
    if (state) connect(state, 'notify::value', () => {
        if (startupHomePending || !drawerRequested || overview.animationInProgress || !overview.visible || state.value >= 1.5) return;
        if (!reroute) reroute = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            reroute = 0;
            if (!startupHomePending && drawerRequested && overview.visible && state.value < 1.5) showHome();
            return GLib.SOURCE_REMOVE;
        });
    });
}

function finishStartupAtHome() {
    let source = 0, signal = 0, done = false;
    const queue = () => {
        if (done || source) return;
        if (signal) Main.layoutManager.disconnect(signal);
        signal = 0;
        // One idle after startup-complete also follows the shell's own
        // late overview.show(1), notably when running slowly under QEMU TCG.
        source = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            source = 0;
            if (!done) { done = true; showHome(); startupHomePending = false; }
            return GLib.SOURCE_REMOVE;
        });
    };
    if (Main.layoutManager._startingUp)
        signal = Main.layoutManager.connect('startup-complete', queue);
    else queue();
    restore.push(() => {
        done = true;
        if (source) GLib.source_remove(source);
        if (signal) Main.layoutManager.disconnect(signal);
        source = signal = 0;
    });
}

// Un morceau d'habillage qui casse (nom prive change par une mise a jour de
// GNOME) est annule seul : l'accueil, le dock et les gestes restent.
function part(name, setup) {
    const start = restore.length;
    try {
        setup();
    } catch (error) {
        logError(error, `LinuxMobileShell3 : ${name} ignore`);
        for (const undo of restore.splice(start).reverse()) {
            try { undo(); } catch (e) { logError(e, `LinuxMobileShell3 : annuler ${name}`); }
        }
    }
}

function apply() {
    if (restore.length)
        return;
    const controls = Main.overview._overview.controls;
    part("tiroir d'applis", () => {
        const apps = controls._appDisplay;
        const mobileLayout = controls.layoutManager;
        const appBox = mobileLayout._getAppDisplayBoxForState;
        replace(mobileLayout, '_getAppDisplayBoxForState', function(state, ...args) {
            const box = appBox.call(this, state, ...args);
            if (state === 2) {
                const monitor = Main.layoutManager.primaryMonitor;
                box.set_origin(74, this._workAreaBox.y1 + 96);
                box.set_size(monitor.width - 78, monitor.height - this._workAreaBox.y1 - 100);
            }
            return box;
        });
        const grid = apps._grid;
        const oldModes = grid._gridModes;
        const oldIconSize = grid.layoutManager.fixedIconSize;
        const oldGridStyle = grid.get_style();
        restore.push(() => {
            grid._currentMode = -1;
            grid.setGridModes(oldModes);
            grid.layoutManager.fixedIconSize = oldIconSize;
            grid.set_style(oldGridStyle);
            grid.layoutManager._pageWidth = -1;
            grid.queue_relayout();
        });
        const bottomPanel = Main.layoutManager.bottomPanelBox;
        if (bottomPanel) {
        const bottomVisible = bottomPanel.visible;
        restore.push(() => bottomPanel.visible = bottomVisible);
        // Meme cachee, elle reservait une bande en bas : on voyait le fond sous les applis.
        restore.push(() => bottomPanel.height = Main.layoutManager.is_phone ? -1 : 0);
        bottomPanel.height = 0;
        bottomPanel.hide();
        const bottomVisibility = bottomPanel.connect('notify::visible', () => {
            if (bottomPanel.visible) bottomPanel.hide();
        });
        restore.push(() => bottomPanel.disconnect(bottomVisibility));
        }
        try { restore.push(AppFolderFix.enable()); } catch (error) { logError(error, "AppFolderFix"); }
        // GNOME 43 ne montre la croix des notifications qu'au survol de la souris :
        // sur ecran tactile elle restait invisible. Elle est maintenant toujours la.
        const MessageList = imports.ui.messageList;
        const messageSync = MessageList.Message.prototype._sync;
        MessageList.Message.prototype._sync = function () {
            messageSync.call(this);
            if (this.canClose()) { this._closeButton.opacity = 255; this._closeButton.reactive = true; }
        };
        restore.push(() => { MessageList.Message.prototype._sync = messageSync; });
        grid._currentMode = -1;
        grid.setGridModes([{columns: 3, rows: 4}]);
        grid.layoutManager.fixedIconSize = 48;
        // Colonnes reparties sur toute la largeur (Alyx 18/12). column-spacing a 0 :
        // GNOME l'ajoute en plus aux marges, ce qui decalait la grille a droite.
        grid.set_style('page-padding-left: 6px; page-padding-right: 6px; column-spacing: 0; max-column-spacing: 1000px; row-spacing: 20px;');
        replace(apps._appGridLayout, '_getIndicatorsWidth', () => 0);
        replace(apps._appGridLayout, '_syncPageIndicatorsVisibility', () => {
            apps._nextPageArrow?.hide();
            apps._prevPageArrow?.hide();
            apps._nextPageIndicator?.hide();
            apps._prevPageIndicator?.hide();
        });
        apps._appGridLayout._syncPageIndicatorsVisibility();
        // Alyx 18/12 : le tiroir d'applis prend toute la largeur. Le dock natif
        // (invisible) gardait sa place a gauche et decalait la grille.
        const allocateApps = apps.allocate.bind(apps);
        replace(apps, 'allocate', box => {
            const wideBox = box.copy();
            // Coordonnees relatives au parent : on vise le bord reel de l ecran.
            const [parentX] = apps.get_parent().get_transformed_position();
            wideBox.x1 = -parentX;
            wideBox.x2 = Main.layoutManager.primaryMonitor.width - parentX;
            allocateApps(wideBox);
        });
        grid.layoutManager._pageWidth = -1;
        grid.queue_relayout();
        restore.push(imports.misc.extensionUtils.getCurrentExtension().imports.verticalDrawer.enable(apps));
    });
    part("recherche", () => {
        const search = controls.layoutManager._searchEntry;
        // Keep the reference photograph's breathing room above the search bar.
        // Padding is included in its preferred size, so results and the grid stay below it.
        const searchBinStyle = search.get_style();
        restore.push(() => search.set_style(searchBinStyle));
        search.set_style('padding-top: 0; padding-bottom: 0;');
        const oldAlignment = controls._searchEntryBin.x_align;
        restore.push(() => controls._searchEntryBin.x_align = oldAlignment);
        controls._searchEntryBin.x_align = Clutter.ActorAlign.FILL;
        const allocate = search.allocate.bind(search);
        replace(search, 'allocate', box => {
            const wideBox = box.copy();
            wideBox.x1 = Math.round((Main.layoutManager.primaryMonitor.width - searchWidth(Main.layoutManager.primaryMonitor.width)) / 2);
            wideBox.y1 = controls.layoutManager._workAreaBox.y1 + 30;
            wideBox.y2 = wideBox.y1 + Env.searchHeight();
            wideBox.x2 = wideBox.x1 + searchWidth(Main.layoutManager.primaryMonitor.width);
            controls._searchEntry.set_width(wideBox.get_width());
            allocate(wideBox);
        });
        // La barre est descendue de 30 px : les resultats doivent commencer
        // sous elle, sinon la premiere rangee d'icones passe derriere.
        const results = controls._searchController;
        const allocateResults = results.allocate.bind(results);
        replace(results, 'allocate', box => {
            const lower = box.copy();
            lower.y1 = Math.min(lower.y2, Math.max(lower.y1, controls.layoutManager._workAreaBox.y1 + 30 + Env.searchHeight() + 12));
            allocateResults(lower);
        });
        const searchStyle = controls._searchEntry.get_style();
        restore.push(() => controls._searchEntry.set_style(searchStyle));
        // Meme taille que la barre de l'accueil, reglable dans l'appli Environnement.
        const sizeDrawerSearch = () => {
            controls._searchEntry.set_style(`background-color: ${SEARCH_BACKGROUND}; color: white; border: 1px solid rgba(19, 25, 24, 0.9); border-radius: 20px; padding: 3px 10px; margin: 0; min-height: 0; font-size: ${Env.searchFont()}px;`);
            controls._searchEntry.set_height(Env.searchHeight());
        };
        restore.push(() => controls._searchEntry.set_height(-1));
        sizeDrawerSearch();
        restore.push(Env.connect(sizeDrawerSearch));
        // Meme loupe, meme retrait et meme texte que la barre de l'accueil.
        const drawerEntry = controls._searchEntry;
        const drawerHint = drawerEntry.hint_text;
        const drawerIcon = drawerEntry.get_primary_icon();
        const drawerIconStyle = drawerIcon?.get_style() ?? null;
        restore.push(() => { drawerEntry.get_hint_actor()?.set_style(null); drawerEntry.hint_text = drawerHint; drawerIcon?.set_style(drawerIconStyle); });
        drawerEntry.hint_text = 'Rechercher…';
        drawerEntry.get_hint_actor()?.set_style('color: rgba(255, 255, 255, 0.7);');
        drawerIcon?.set_style('icon-size: 20px; padding: 0; margin: 0;');
        restore.push(() => controls._searchEntry.set_width(-1));
        controls._searchEntry.set_width(searchWidth(controls.width));
    });
    part("dock natif", () => {
        const dashBox = Main.overview.dash._box;
        const dashStyle = dashBox.get_style();
        restore.push(() => dashBox.set_style(dashStyle));
        dashBox.set_style('spacing: 16px; padding: 8px 0;');
        const dashSpacing = dashBox.layout_manager.spacing;
        restore.push(() => dashBox.layout_manager.spacing = dashSpacing);
        dashBox.layout_manager.spacing = 16;
        const dashBackground = Main.overview.dash._background;
        const dashBackgroundStyle = dashBackground.get_style();
        restore.push(() => dashBackground.set_style(dashBackgroundStyle));
        dashBackground.set_style(`background-color: ${LAUNCHER_BACKGROUND}; border-radius: 0 10px 10px 0;`);
    });
    part("barre du haut", () => {
        const panelStyle = Main.panel.get_style();
        Main.panel.set_height(32);
        restore.push(() => Main.panel.set_height(-1));
        const stylePanel = () => Main.panel.set_style('background-color: #15171b; background-image: none; background-gradient-direction: none; box-shadow: none; font-size: 12px;');
        const panelShown = Main.overview.connect('shown', stylePanel);
        const panelHidden = Main.overview.connect('hidden', stylePanel);
        restore.push(() => {
            Main.overview.disconnect(panelShown);
            Main.overview.disconnect(panelHidden);
            Main.panel.set_style(panelStyle);
        });
        stylePanel();
        // Police, tailles et date identiques sur toutes les distributions
        // (apres l'ajout du bouton Activites par extension.js).
        let panelUndo = null;
        let panelIdle = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            panelIdle = 0;
            try { panelUndo = PanelStyle.enable(); } catch (error) { logError(error, 'PanelStyle'); }
            return GLib.SOURCE_REMOVE;
        });
        restore.push(() => { if (panelIdle) GLib.source_remove(panelIdle); panelUndo?.(); });
    });
    part("menu du haut", () => { restore.push(TopMenu.enable()); });
    part("glissement du haut", () => {
        // Avec un seuil de 0, la barre prenait le doigt des le contact : le
        // bouton Activites ne recevait jamais l'appui (Librem 5, 19/12/2026).
        const pan = Main.panel._panGesture;
        if (!pan) return;
        const threshold = pan.begin_threshold;
        restore.push(() => pan.begin_threshold = threshold);
        pan.begin_threshold = 12;
    });
    part("vignettes des bureaux", () => {
        // Native overview is retained only for the installed-app drawer/search.
        // Virtual desktop previews are absent from every mobile surface.
        replace(controls._thumbnailsBox, '_updateShouldShow', function() {
            if (this._shouldShow) { this._shouldShow = false; this.notify('should-show'); }
        });
        controls._thumbnailsBox._updateShouldShow();
        const oldShouldShowAlias = Object.getOwnPropertyDescriptor(controls._thumbnailsBox, 'should_show');
        Object.defineProperty(controls._thumbnailsBox, 'should_show', {configurable: true, get() { return false; }});
        restore.push(() => {
            if (oldShouldShowAlias) Object.defineProperty(controls._thumbnailsBox, 'should_show', oldShouldShowAlias);
            else delete controls._thumbnailsBox.should_show;
        });
        const oldExpand = controls._thumbnailsBox.expandFraction;
        restore.push(() => controls._thumbnailsBox.expandFraction = oldExpand);
        controls._thumbnailsBox.expandFraction = 0;
        controls._updateThumbnailsBox(false);
    });
    part('favoris', configureFavorites);
    // Pieces indispensables : si l'une casse, apply() echoue en entier et
    // extension.js rend le bureau GNOME d'origine, utilisable.
    startupHomePending = true;
    routeOverview();
    part('dossiers', () => {
        restore.push(() => { folders?.destroy(); folders = null; });
        folders = HomeFolders.init();
    });
    addSessionLauncher();
    restore.push(() => Activities.reset());
    Activities.init(showHome, () => sessionSync?.());
    try { restore.push(ActivityLine.enable(Activities.root())); } catch (error) { logError(error, 'ActivityLine'); }
    addEdgeGestures();
    controls.queue_relayout();
    // Also settle late mobile-shell startup on the actual home surface.
    Main.overview.hide();
    finishStartupAtHome();
}

function reset() {
    startupHomePending = false;
    cancelOverviewRoute?.();
    launcherRequested = false;
    drawerRequested = false;
    if (activitiesShowId) Main.overview.disconnect(activitiesShowId);
    activitiesShowId = 0;
    // Chaque remise en etat est independante : un echec ne bloque pas les autres.
    const undos = restore.reverse();
    restore = [];
    for (const undo of undos) {
        try { undo(); } catch (error) { logError(error, 'LinuxMobileShell3 reset'); }
    }
}
