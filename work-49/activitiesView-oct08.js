import * as Env from './environment.js';
import {placeBelowSystem, isSystemSurface} from './mobileLayers-oct08.js';
// Updated from the installed activitiesView-v9; retain its enlarged search target.
// Mobile task view: real open windows, no virtual-desktop controls.
import {addSearchMargin, searchWidth} from './touchTargets-oct08.js';
import * as Background from 'resource:///org/gnome/shell/ui/background.js';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import Pango from 'gi://Pango';
import Shell from 'gi://Shell';
import St from 'gi://St';

let view = null;
// Fenetres fermees dont l'image s'efface encore : plus de carte (Alyx, 23/12/2026).
const gone = new WeakSet();
export function isVisible() { return view && !view.disposed ? view.root.visible : false; }
export function root() { return view?.root ?? null; }
export function show() { view?.show(); }
export function hide() { view?.hide(); }
export function init(onHome, onVisibility) {
    reset();
    view = new TaskView(onHome, onVisibility);
}
export function reset() { view?.destroy(); view = null; }

const DRAG_THRESHOLD = 12;
// Un doigt glisse facilement de 2 ou 3 mm sur la croix : il reste un appui
// tant qu'il ne quitte pas la zone tactile du bouton.
const CLOSE_DRAG_THRESHOLD = 28;
const dragLimit = press => press.hit.kind === 'close' ? CLOSE_DRAG_THRESHOLD : DRAG_THRESHOLD;
const CLOSE_SIZE = 56;

class TaskView {
    constructor(onHome, onVisibility) {
        this.onHome = onHome;
        this.onVisibility = onVisibility;
        this.signals = [];
        this.windowSignals = [];
        this.refreshSource = 0;
        this.scrollSource = 0;
        this.homeSource = 0;
        this.refreshPending = false;
        this.press = null;
        this.grab = null;
        this.root = new St.Widget({name: 'mobile-open-applications', can_focus: true, reactive: true,
            visible: false, style: 'background-color: #16372d;'});
        this.root.connect('destroy', () => { this.disposed = true; this.destroy(); });
        this.root.set_clip_to_allocation(true);
        this.wallpaper = new St.Widget({layout_manager: new Clutter.BinLayout()});
        this.root.add_child(this.wallpaper);
        this.background = new Background.BackgroundManager({container: this.wallpaper,
            monitorIndex: Main.layoutManager.primaryIndex, controlPosition: false, vignette: false});
        this.tint = new St.Widget({style: 'background-color: rgba(0,0,0,0.12);'});
        this.root.add_child(this.tint);
        this.search = new St.Entry({can_focus: true, hint_text: 'Rechercher une app ouverte…',
            accessible_name: 'Rechercher parmi les applications ouvertes',
            style: `background-color: rgba(70,69,63,0.90); color: white; border: 1px solid rgba(19,25,24,0.9); border-radius: 20px; padding: 3px 10px; min-height: 0; font-size: ${Env.searchFont()}px;`});
        // Meme barre que sur l'accueil (Alyx, 24/12/2026) : seul ce qu'elle cherche change.
        this.search.get_hint_actor()?.set_style('color: rgba(255, 255, 255, 0.7);');
        this.search.set_primary_icon(new St.Icon({icon_name: 'edit-find-symbolic', icon_size: 20}));
        this.search.clutter_text.connect('text-changed', () => this.refresh(true));
        this.searchTarget = new St.Widget({name: 'mobile-open-search-target', reactive: true});
        this.searchTarget.add_child(this.search);
        this.root.add_child(this.searchTarget);
        this.removeSearchMargin = addSearchMargin(this.search, this.searchTarget);
        this.stopSettings = Env.connect(() => {
            this.search.set_style(`background-color: rgba(70,69,63,0.90); color: white; border: 1px solid rgba(19,25,24,0.9); border-radius: 20px; padding: 3px 10px; min-height: 0; font-size: ${Env.searchFont()}px;`);
            if (this.root.visible) this.queueRefresh();
        });
        this.scroll = new St.ScrollView({hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL, overlay_scrollbars: true,
            enable_mouse_scrolling: true});
        this.rows = new St.BoxLayout({vertical: true, reactive: true, style: 'spacing: 12px;'});
        // GNOME 46+ calls this set_child; the fallback permits local GNOME 43 builds.
        if (this.scroll.set_child) this.scroll.set_child(this.rows);
        else this.scroll.add_actor(this.rows);
        this.root.add_child(this.scroll);
        Main.layoutManager.addChrome(this.root, {affectsStruts: false, trackFullscreen: false});
        placeBelowSystem(this.root);
        this.connect(Main.layoutManager, 'monitors-changed', () => this.refresh());
        this.connect(Main.panel, 'notify::height', () => this.refresh());
        this.connect(global.display, 'window-created', () => this.queueRefresh());
        this.connect(global.window_manager, 'destroy', (_wm, actor) => { if (actor.meta_window) gone.add(actor.meta_window); this.queueRefresh(); });
        this.connect(Main.sessionMode, 'updated', () => {
            if (Main.sessionMode.isLocked) this.hide();
        });
        // While the root holds a grab, Clutter no longer emits the stage's
        // captured-event: the release then reaches only the root itself.
        this.connect(global.stage, 'captured-event', (_stage, event) =>
            this.grab ? Clutter.EVENT_PROPAGATE : this.capture(event));
        this.root.connect('captured-event', (_actor, event) =>
            this.grab ? this.capture(event) : Clutter.EVENT_PROPAGATE);
        // The mobile input method can finish focusing an app after Activities
        // opens. Preserve an explicitly selected search field, not that app.
        this.searchFocusRequested = false;
        this.connect(global.stage, 'notify::key-focus', () => {
            if (this.disposed || !this.root.visible) return;
            const focus = global.stage.get_key_focus();
            if (focus && this.root.contains(focus))
                this.searchFocusRequested = focus === this.search || this.search.contains(focus);
        });
        this.connect(global.display, 'notify::focus-window', () => this.retainActivitiesFocus());
        this.connect(Main.keyboard, 'visibility-changed', () => {
            if (Main.keyboard.visible) this.retainActivitiesFocus();
        });
    }

    retainActivitiesFocus() {
        if (this.disposed || !this.root.visible || this.restoringFocus || Main.sessionMode.isLocked)
            return;
        const focus = global.stage.get_key_focus();
        // Keyboard visibility may be signalled before our key-focus observer.
        if (focus === this.search || (focus && this.search.contains(focus)))
            this.searchFocusRequested = true;
        // System menus and the requested dock overlay own their own focus.
        // The OSK is not such an owner: it must follow the actual text field.
        if (isSystemSurface(focus) && !Main.layoutManager.keyboardBox?.contains(focus)) return;
        for (let actor = focus; actor; actor = actor.get_parent()) {
            if (actor._mobileLauncherOverlay) return;
        }
        this.restoringFocus = true;
        try {
            if (this.searchFocusRequested) {
                if (!focus || (focus !== this.search && !this.search.contains(focus)))
                    this.search.grab_key_focus();
            } else {
                if (!focus || !this.root.contains(focus)) this.root.grab_key_focus();
                Main.keyboard.close();
            }
        } finally {
            this.restoringFocus = false;
        }
    }

    connect(object, signal, callback) {
        const record = [object, object.connect(signal, callback), 0];
        // A panel/stage can die before our root during session shutdown.
        // Drop its wrapper while destroy is emitted; never disconnect it later.
        if (object instanceof Clutter.Actor)
            record[2] = object.connect('destroy', () => { record[0] = null; });
        this.signals.push(record);
    }
    disconnectTracked(signals) {
        for (const [object, id, lifetime] of signals) {
            if (!object) continue;
            object.disconnect(id);
            if (lifetime) object.disconnect(lifetime);
        }
        signals.length = 0;
    }
    get adjustment() {
        return this.scroll.vadjustment ?? this.scroll.vscroll?.adjustment ??
            this.scroll.get_vscroll_bar().get_adjustment();
    }
    queueRefresh() {
        if (this.disposed || !this.root.visible) return;
        this.refreshPending = true;
        // Do not replace a card while a finger is resting on it.
        if (this.press || this.refreshSource) return;
        this.refreshSource = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 120, () => {
            this.refreshSource = 0;
            if (!this.press) this.refresh();
            return GLib.SOURCE_REMOVE;
        });
    }
    cancelPress() {
        this.press = null;
        this.grab?.dismiss();
        this.grab = null;
    }
    clearWindowSignals() {
        this.disconnectTracked(this.windowSignals);
    }
    show() {
        if (this.disposed || Main.sessionMode.isLocked) return;
        this.cancelPress();
        this.searchFocusRequested = false;
        this.root.show();
        this.root.grab_key_focus();
        Main.keyboard.close();
        this.search.set_text('');
        this.refresh(true);
        this.onVisibility?.();
    }
    hide() {
        this.cancelPress();
        this.refreshPending = false;
        for (const name of ['refreshSource', 'scrollSource', 'homeSource']) {
            if (this[name]) GLib.source_remove(this[name]);
            this[name] = 0;
        }
        this.clearWindowSignals();
        if (!this.disposed) {
            this.root.hide();
            this.rows.destroy_all_children();
            this.onVisibility?.();
        }
    }
    setScrollValue(value) {
        const adjustment = this.adjustment;
        adjustment.value = Math.max(adjustment.lower,
            Math.min(Math.max(adjustment.lower, adjustment.upper - adjustment.page_size), value));
    }
    refresh(resetScroll = false) {
        if (this.disposed || !this.root.visible) return;
        this.cancelPress();
        this.refreshPending = false;
        const oldScroll = resetScroll ? 0 : this.adjustment.value;
        const monitor = Main.layoutManager.primaryMonitor;
        if (!monitor) return;
        const panel = Main.panel.height;
        const width = monitor.width;
        const height = monitor.height - panel;
        this.root.set_position(monitor.x, monitor.y + panel);
        this.root.set_size(width, height);
        this.wallpaper.set_position(0, -panel);
        this.wallpaper.set_size(width, monitor.height);
        this.tint.set_size(width, height);
        // Preserve the photo's 38 px visual bar inside its existing 56 px
        // touch target, including its spacing above and below the bar.
        this.searchTarget.set_position(Math.round((width - searchWidth(width)) / 2), 21);
        this.searchTarget.set_size(searchWidth(width), Env.searchTarget());
        this.search.set_position(0, 9);
        this.search.set_size(searchWidth(width), Env.searchHeight());
        // Recherche coupee dans l'appli Environnement : les vignettes remontent.
        this.searchTarget.visible = Env.searchShown();
        if (!Env.searchShown() && this.search.get_text()) this.search.set_text('');
        const top = Env.belowSearch(), gap = 12, bottom = 10;
        const listWidth = width - 24;
        const viewportHeight = Math.max(120, height - top - bottom);
        // Two complete rows and half of the next row remain visible, even
        // with many windows; additional windows extend downwards, never shrink.
        // En paysage, cette regle ecrasait les apercus : cartes de 200 px au moins si
        // l'ecran le permet, et plus de colonnes.
        const landscape = width > monitor.height;
        const cardHeight = Math.max(32, Math.floor((viewportHeight - 2 * gap) / 2.5),
            landscape ? Math.min(viewportHeight, 200) : 0);
        const columns = landscape ? Math.max(2, Math.floor((listWidth + gap) / (200 + gap)))
            : listWidth >= 320 ? 2 : 1;
        const cardWidth = Math.floor((listWidth - gap * (columns - 1)) / columns);
        this.scroll.set_position(12, top);
        this.scroll.set_size(listWidth, viewportHeight);
        this.rows.set_width(listWidth);
        this.clearWindowSignals();
        this.rows.destroy_all_children();
        const tracker = Shell.WindowTracker.get_default();
        const query = this.search.get_text().trim().toLocaleLowerCase();
        // Include minimized windows and windows left on an older workspace.
        // No installed-app search provider, desktop filter or desktop UI is used.
        const windows = global.get_window_actors().map(actor => actor.meta_window)
            .filter(window => window && !gone.has(window) && !window.skip_taskbar && window.get_compositor_private())
            .sort((a, b) => b.get_user_time() - a.get_user_time());
        for (const window of windows) {
            const record = [window, window.connect('notify::title', () => this.queueRefresh()), 0];
            record[2] = window.connect('unmanaged', () => {
                window.disconnect(record[1]);
                window.disconnect(record[2]);
                record[0] = null;
                gone.add(window);
                this.queueRefresh();
            });
            this.windowSignals.push(record);
        }
        const matched = windows.filter(window => {
            const app = tracker.get_window_app(window);
            return `${app?.get_name() ?? ''} ${window.get_title() ?? ''}`.toLocaleLowerCase().includes(query);
        });
        let row;
        matched.forEach((window, index) => {
            if (index % columns === 0) {
                row = new St.BoxLayout({reactive: true, style: 'spacing: 12px;'});
                this.rows.add_child(row);
            }
            row.add_child(this.card(window, tracker.get_window_app(window), cardWidth, cardHeight));
        });
        if (!matched.length) {
            const label = new St.Label({text: query ? 'Aucune application ouverte correspondante' : 'Aucune application ouverte',
                style: 'color: white; padding: 14px 4px; font-size: 14px;'});
            label.clutter_text.line_wrap = true;
            this.rows.add_child(label);
        }
        this.root.queue_relayout();
        if (this.scrollSource) GLib.source_remove(this.scrollSource);
        this.scrollSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            this.scrollSource = 0;
            if (this.root.visible) this.setScrollValue(oldScroll);
            return GLib.SOURCE_REMOVE;
        });
    }
    card(window, app, width, height) {
        const appName = app?.get_name() || window.get_title() || 'Application';
        // La croix deborde du coin de la vignette (Alyx, 23/12/2026). La vignette coupe ce
        // qui sort d'elle : la croix est donc posee sur un support sans decoupe, de la taille
        // de la case, et la vignette y laisse OUT px en haut et a droite pour ce debord.
        // La croix reste entiere dans la case, donc jamais sous la vignette voisine.
        const OUT = 12;
        const holder = new St.Widget({reactive: true, width, height});
        holder._mobileTaskWindow = window;
        width -= OUT;
        height -= OUT;
        const card = new St.Widget({reactive: true, can_focus: true, width, height,
            accessible_name: appName,
            style: 'background-color: #222628; color: white; border: 1px solid #66726f; border-radius: 8px;'});
        card._mobileTaskWindow = window;
        card.set_clip_to_allocation(true);
        card.set_position(0, OUT);
        holder.add_child(card);
        const header = new St.BoxLayout({style: 'spacing: 5px;', width: width - CLOSE_SIZE - 14, height: CLOSE_SIZE});
        header.set_position(8, 4);
        if (app) header.add_child(app.create_icon_texture(20));
        const title = new St.Label({text: appName, y_align: Clutter.ActorAlign.CENTER,
            x_expand: true, style: 'font-size: 13px;'});
        title.clutter_text.ellipsize = Pango.EllipsizeMode.END;
        header.add_child(title);
        card.add_child(header);
        const bodyHeight = Math.max(1, height - CLOSE_SIZE - 10);
        const body = new St.Widget({width: width - 2, height: bodyHeight});
        body.set_position(1, CLOSE_SIZE + 8);
        body.set_clip_to_allocation(true);
        const preview = new Clutter.Actor();
        preview.layout_manager = new Shell.WindowPreviewLayout();
        body.add_child(preview);
        preview.layout_manager.add_window(window);
        const frame = window.get_frame_rect();
        const frameWidth = Math.max(1, frame.width), frameHeight = Math.max(1, frame.height);
        const scale = Math.min((width - 2) / frameWidth, bodyHeight / frameHeight);
        preview.set_size(frameWidth * scale, frameHeight * scale);
        preview.set_position(((width - 2) - frameWidth * scale) / 2, (bodyHeight - frameHeight * scale) / 2);
        card.add_child(body);
        // Croix rouge de 36 px (demande d'Alyx) ; la zone tactile reste de CLOSE_SIZE.
        // A cheval sur le coin : centre a 6 px a l'interieur, 12 px de croix au-dehors.
        const cross = new St.Label({text: '×', width: 36, height: 36,
            x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.START,
            x_expand: true, y_expand: true,
            style: 'background-color: #c01c28; color: white; border-radius: 18px; font-size: 24px; text-align: center;'});
        cross.clutter_text.y_align = Clutter.ActorAlign.CENTER;
        const close = new St.Button({child: cross, can_focus: true,
            accessible_name: `Fermer ${appName}`, width: CLOSE_SIZE, height: CLOSE_SIZE,
            style: 'background-color: transparent; border: none; padding: 0;'});
        close.set_position(width + OUT - CLOSE_SIZE, 0);
        close._mobileTaskClose = window;
        // Pointer/touch actions are handled once, centrally, after gesture
        // cancellation checks. The signal remains available to keyboard users.
        close.connect('clicked', () => this.close(window));
        holder.add_child(close);
        card.connect('key-press-event', (_actor, event) => {
            if (global.stage.get_key_focus() !== card) return Clutter.EVENT_PROPAGATE;
            if (event.get_key_symbol() !== Clutter.KEY_Return && event.get_key_symbol() !== Clutter.KEY_space)
                return Clutter.EVENT_PROPAGATE;
            this.activate(window);
            return Clutter.EVENT_STOP;
        });
        return holder;
    }
    close(window) {
        if (!window.get_compositor_private()) return;
        window.delete(global.get_current_time());
        this.queueRefresh();
    }
    activate(window) {
        if (!window.get_compositor_private()) return;
        this.hide();
        window.get_workspace()?.activate(global.get_current_time());
        window.unminimize();
        Main.activateWindow(window);
    }
    hit(actor) {
        if (!actor || (actor !== this.root && !this.root.contains(actor))) return {kind: 'outside'};
        if (actor === this.searchTarget || this.searchTarget.contains(actor)) return {kind: 'search'};
        for (let parent = actor; parent && parent !== this.root; parent = parent.get_parent()) {
            if (parent._mobileTaskClose) return {kind: 'close', window: parent._mobileTaskClose};
            if (parent._mobileTaskWindow) return {kind: 'card', window: parent._mobileTaskWindow};
        }
        return {kind: 'empty'};
    }
    touchKey(event) {
        const sequence = event.get_event_sequence();
        return sequence?.get_slot ? sequence.get_slot() : sequence;
    }
    capture(event) {
        if (this.disposed || !this.root.visible) return Clutter.EVENT_PROPAGATE;
        if (!this.press) { const grab = global.stage.get_grab_actor?.(); if (grab && isSystemSurface(grab)) return Clutter.EVENT_PROPAGATE; }
        const type = event.type();
        if (!this.press && isSystemSurface(global.stage.get_key_focus()) && type === Clutter.EventType.KEY_PRESS)
            return Clutter.EVENT_PROPAGATE;
        if (type === Clutter.EventType.KEY_PRESS && event.get_key_symbol() === Clutter.KEY_Escape) {
            this.onHome(); return Clutter.EVENT_STOP;
        }
        const touchStart = type === Clutter.EventType.TOUCH_BEGIN;
        const touchMove = type === Clutter.EventType.TOUCH_UPDATE;
        const touchEnd = type === Clutter.EventType.TOUCH_END;
        const touchCancel = type === Clutter.EventType.TOUCH_CANCEL;
        const pointerStart = type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 1;
        const pointerEnd = type === Clutter.EventType.BUTTON_RELEASE && event.get_button() === 1;
        const motion = type === Clutter.EventType.MOTION;
        if (!(touchStart || touchMove || touchEnd || touchCancel || pointerStart || pointerEnd || motion))
            return Clutter.EVENT_PROPAGATE;
        const [x, y] = event.get_coords();
        const actor = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
        // Launcher/menu chrome belongs to its own controls even when
        // Activities stays open underneath the requested launcher overlay.
        if (!this.press) {
            for (let parent = actor; parent; parent = parent.get_parent()) {
                if (parent._mobileLauncherOverlay) return Clutter.EVENT_PROPAGATE;
            }
        }
        const hit = this.hit(actor);
        if (touchStart || pointerStart) {
            if (this.press && !this.press.touch && pointerStart) {
                // A mouse cannot press twice: the earlier release was lost.
                this.cancelPress();
            }
            if (this.press) {
                // A second finger cancels tapping, but never takes over the
                // first finger's scroll or closes a different application.
                this.press.cancelled = true;
                return hit.kind === 'outside' ? Clutter.EVENT_PROPAGATE : Clutter.EVENT_STOP;
            }
            if (hit.kind === 'outside' || hit.kind === 'search') return Clutter.EVENT_PROPAGATE;
            this.press = {x, y, value: this.adjustment.value, hit,
                touch: touchStart, sequence: touchStart ? this.touchKey(event) : null,
                moved: false, cancelled: false};
            this.grab = global.stage.grab(this.root);
            return Clutter.EVENT_STOP;
        }
        const press = this.press;
        if (!press) return Clutter.EVENT_PROPAGATE;
        const isTouch = touchMove || touchEnd || touchCancel;
        if (press.touch !== isTouch || (isTouch && press.sequence !== this.touchKey(event)))
            return Clutter.EVENT_PROPAGATE;
        if (touchCancel) {
            this.cancelPress();
            if (this.refreshPending) this.queueRefresh();
            return Clutter.EVENT_STOP;
        }
        if (motion || touchMove) {
            // Any substantial movement invalidates tapping, even if the
            // finger moves out and returns to the original position.
            if (Math.hypot(x - press.x, y - press.y) >= dragLimit(press)) press.moved = true;
            if (press.moved) this.setScrollValue(press.value + press.y - y);
            return Clutter.EVENT_STOP;
        }
        if (touchEnd || pointerEnd) {
            this.cancelPress();
            const tapped = !press.cancelled && !press.moved &&
                Math.hypot(x - press.x, y - press.y) < dragLimit(press) &&
                hit.kind === press.hit.kind && hit.window === press.hit.window;
            if (tapped) {
                if (hit.kind === 'close') this.close(hit.window);
                else if (hit.kind === 'card') this.activate(hit.window);
                else if (hit.kind === 'empty' && !this.homeSource)
                    this.homeSource = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
                        this.homeSource = 0; this.onHome(); return GLib.SOURCE_REMOVE;
                    });
            }
            if (this.refreshPending) this.queueRefresh();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    }
    destroy() {
        if (this.destroyed) return;
        this.destroyed = true;
        this.hide();
        this.removeSearchMargin?.();
        this.removeSearchMargin = null;
        this.stopSettings?.();
        this.stopSettings = null;
        this.disconnectTracked(this.signals);
        if (this.disposed) {
            // The root already owns destruction of these children. Release
            // only BackgroundManager's source, without touching dead actors.
            this.background.backgroundActor = null;
            this.background._newBackgroundActor = null;
        } else {
            Main.layoutManager.removeChrome(this.root);
        }
        this.background.destroy();
        if (!this.disposed) this.root.destroy();
        this.disposed = true;
    }
}
