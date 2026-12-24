const Env = imports.misc.extensionUtils.getCurrentExtension().imports.environment;
const {placeBelowSystem, isSystemSurface} = imports.misc.extensionUtils.getCurrentExtension().imports.mobileLayers;
// Local GNOME Mobile home folders. The controller decides when home is visible.
// GNOME Shell 48 ES module; creates files only following an explicit user action.
const Clutter = imports.gi.Clutter;
const Gio = imports.gi.Gio;
const GLib = imports.gi.GLib;
const Pango = imports.gi.Pango;
const St = imports.gi.St;
const Shell = imports.gi.Shell;
const {releaseButton} = imports.misc.extensionUtils.getCurrentExtension().imports.compat43;
const Main = imports.ui.main;
const ModalDialog = imports.ui.modalDialog;
const PopupMenu = imports.ui.popupMenu;
const {parseFileClipboard, copyFilesToDirectory} = imports.misc.extensionUtils.getCurrentExtension().imports.homeFilesIO;

const GAP = 12;
// Icones du bureau comme celles du tiroir (Alyx, 23/12/2026) : icone 48, texte 12 px, sans
// cadre, 90 px par colonne comme le tiroir a 360 px de large.
const PITCH = 90;
// Le lanceur prend la place que laissent les colonnes du bureau, 70 px au moins.
function launcherWidth(width) {
    const columns = Math.max(1, Math.floor((width - 70) / PITCH));
    return Math.max(70, width - columns * PITCH);
}
const MIN_TARGET = 56;
const LONG_PRESS_MS = 600;

// Kept separate from I/O so malformed names never reach Gio.File.get_child().
function validateFolderName(text) {
    const name = text.trim();
    if (!name)
        return {error: 'Saisissez un nom de dossier.'};
    if (name === '.' || name === '..' || /[/\\\u0000-\u001f\u007f-\u009f]/u.test(name))
        return {error: 'Le nom ne doit contenir ni barre oblique ni caractère de contrôle.'};
    if (name.startsWith('.'))
        return {error: 'Choisissez un nom qui ne commence pas par un point pour garder le dossier visible.'};
    if (new TextEncoder().encode(name).length > 255)
        return {error: 'Ce nom est trop long.'};
    return {name};
}

function isIOError(error, code) {
    return error?.matches?.(Gio.IOErrorEnum, code) ?? false;
}

function createDirectory(file, cancellable) {
    return new Promise((resolve, reject) => {
        file.make_directory_async(GLib.PRIORITY_DEFAULT, cancellable, (source, result) => {
            try { source.make_directory_finish(result); resolve(); }
            catch (error) { reject(error); }
        });
    });
}

function init() {
    return new HomeFolders();
}

class HomeFolders {
    constructor() {
        this._destroyed = false;
        this._signals = [];
        this._folders = [];
        this._refreshId = 0;
        this._longPressId = 0;
        this._enumeration = null;
        this._readGeneration = 0;
        this._dialog = null;
        this._pasteBusy = false;
        this._pasteCancellable = null;
        this._clipboardCancel = null;
        this._touches = new Set();
        this._multiTouch = false;
        this._suppressClickUntil = 0;
        const home = GLib.get_home_dir();
        const configured = GLib.get_user_special_dir(GLib.UserDirectory.DIRECTORY_DESKTOP);
        // An absent/disabled XDG desktop must not expose the whole home directory.
        const path = configured && configured !== home ? configured : GLib.build_filenamev([home, 'Desktop']);
        this._directory = Gio.File.new_for_path(path);
        this.actor = new St.Widget({name: 'mobile-home-folders', reactive: true, visible: false});
        // Shell session teardown may destroy chrome before extension.disable().
        // Mark asynchronous work dead from the actor's own lifecycle as well.
        this.actor.connect('destroy', () => this._dispose(true));
        this.actor.set_clip_to_allocation(true);
        this._scroll = new St.ScrollView({
            hscrollbar_policy: St.PolicyType.NEVER,
            vscrollbar_policy: St.PolicyType.EXTERNAL,
            overlay_scrollbars: true, enable_mouse_scrolling: true,
        });
        this._rows = new St.BoxLayout({vertical: true, reactive: true, style: 'spacing: 0;'});
        this._scroll.add_actor(this._rows);
        this.actor.add_child(this._scroll);
        this._anchor = new St.Widget({width: 1, height: 1, opacity: 0});
        this.actor.add_child(this._anchor);
        this._menu = new PopupMenu.PopupMenu(this._anchor, 0.5, St.Side.TOP);
        this._menuDestroyed = false;
        this._menu.actor.connect('destroy', () => { this._menuDestroyed = true; });
        this._menu.actor.add_style_class_name('background-menu');
        Main.uiGroup.add_child(this._menu.actor);
        this._menu.actor.hide();
        this._menuManager = new PopupMenu.PopupMenuManager(this.actor);
        this._menuManager.addMenu(this._menu);
        const newFolder = new PopupMenu.PopupMenuItem('Nouveau dossier…');
        newFolder.set_style(`min-height: ${MIN_TARGET}px; padding: 4px 16px;`);
        newFolder.connect('activate', () => this._openCreateDialog());
        this._menu.addMenuItem(newFolder);
        this._pasteItem = new PopupMenu.PopupMenuItem('Coller');
        this._pasteItem.set_style(`min-height: ${MIN_TARGET}px; padding: 4px 16px;`);
        this._pasteItem.connect('activate', () => this._pasteFiles());
        this._menu.addMenuItem(this._pasteItem);
        Main.layoutManager.addChrome(this.actor, {affectsStruts: false, trackFullscreen: false});
        placeBelowSystem(this.actor);
        this._connect(this.actor, 'captured-event', (_actor, event) => this._capture(event));
        this._connect(this.actor, 'key-press-event', (_actor, event) => {
            const key = event.get_key_symbol();
            if (key === Clutter.KEY_Menu || (key === Clutter.KEY_F10 &&
                (event.get_state() & Clutter.ModifierType.SHIFT_MASK))) {
                this._showMenu(this._width / 2, 60);
                return Clutter.EVENT_STOP;
            }
            return Clutter.EVENT_PROPAGATE;
        });
        this._connect(global.stage, 'captured-event', (_stage, event) => this._keyboardPaste(event));
        this._connect(Main.layoutManager, 'monitors-changed', () => this._position());
        this._connect(Main.panel, 'notify::height', () => this._position());
        this._connect(Main.sessionMode, 'updated', () => {
            if (Main.sessionMode.isLocked)
                this.setVisible(false);
        });
        this._startMonitor();
        this._position();
    }

    _connect(object, signal, callback) {
        const record = {object, id: 0, destroyId: 0, dead: false};
        record.id = object.connect(signal, (...args) => {
            if (!this._destroyed && !record.dead) return callback(...args);
            return Clutter.EVENT_PROPAGATE;
        });
        if (object instanceof Clutter.Actor) {
            record.destroyId = object.connect('destroy', () => { record.dead = true; });
        }
        this._signals.push(record);
    }

    setVisible(visible) {
        if (this._destroyed)
            return;
        const next = Boolean(visible) && !Main.sessionMode.isLocked;
        const changed = this.actor.visible !== next;
        this.actor.visible = next;
        if (next) {
            this._position();
            if (changed)
                this._refresh();
        } else {
            this._cancelPress(true);
            this._touches.clear();
            this._multiTouch = false;
            this._menu.close();
            this._dialog?.close();
            this._enumeration?.cancel();
        }
    }

    _position() {
        const monitor = Main.layoutManager.primaryMonitor;
        if (this._destroyed || !monitor)
            return;
        // Search occupies panel + 21..77px. Reserve 19px below its touch zone.
        // Left of the desktop: the launcher, as wide as the columns leave (launcherWidth).
        const left = launcherWidth(monitor.width);
        const top = Main.panel.height + Env.belowSearch();
        const width = Math.max(MIN_TARGET, monitor.width - left);
        const height = Math.max(0, monitor.height - top - 20);
        const widthChanged = this._width !== width;
        this._width = width;
        this.actor.set_position(monitor.x + left, monitor.y + top);
        this.actor.set_size(width, height);
        this._scroll.set_position(0, 0);
        this._scroll.set_size(width, height);
        this._rows.set_width(width);
        if (widthChanged)
            this._render();
    }

    _startMonitor() {
        this._monitor?.cancel();
        try {
            this._monitor = this._directory.monitor_directory(Gio.FileMonitorFlags.WATCH_MOVES, null);
        } catch (_error) {
            // No directory is created just by enabling the extension.
            try { this._monitor = this._directory.monitor_file(Gio.FileMonitorFlags.NONE, null); }
            catch (_ignored) { this._monitor = null; }
        }
        this._monitor?.connect('changed', () => this._queueRefresh());
    }

    _queueRefresh() {
        if (this._destroyed || !this.actor.visible || this._refreshId)
            return;
        this._refreshId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 150, () => {
            this._refreshId = 0;
            if (!this._destroyed && this.actor.visible)
                this._refresh();
            return GLib.SOURCE_REMOVE;
        });
    }

    _refresh() {
        if (this._destroyed) return;
        this._enumeration?.cancel();
        const cancellable = new Gio.Cancellable();
        this._enumeration = cancellable;
        const generation = ++this._readGeneration;
        const folders = [];
        const current = () => !this._destroyed && generation === this._readGeneration && !cancellable.is_cancelled();
        const commit = () => {
            if (!current())
                return;
            this._folders = folders.sort((a, b) => a.label.localeCompare(b.label));
            this._render();
        };
        const failed = error => {
            if (!current())
                return;
            if (isIOError(error, Gio.IOErrorEnum.NOT_FOUND)) {
                commit();
                return;
            }
            this._render('Impossible de lire les fichiers du bureau.');
        };
        this._directory.enumerate_children_async(
            'standard::name,standard::display-name,standard::type,standard::is-hidden,standard::icon,standard::content-type',
            Gio.FileQueryInfoFlags.NOFOLLOW_SYMLINKS, GLib.PRIORITY_DEFAULT, cancellable,
            (directory, result) => {
                let enumerator;
                try { enumerator = directory.enumerate_children_finish(result); }
                catch (error) { failed(error); return; }
                const close = () => enumerator.close_async(GLib.PRIORITY_DEFAULT, null, (source, closeResult) => {
                    try { source.close_finish(closeResult); } catch (_error) { /* cancelled/closed */ }
                });
                const next = () => enumerator.next_files_async(64, GLib.PRIORITY_DEFAULT, cancellable, (source, nextResult) => {
                    let infos;
                    try { infos = source.next_files_finish(nextResult); }
                    catch (error) { close(); failed(error); return; }
                    if (!current()) { close(); return; }
                    if (!infos.length) { close(); commit(); return; }
                    for (const info of infos) {
                        if ([Gio.FileType.DIRECTORY, Gio.FileType.REGULAR, Gio.FileType.SYMBOLIC_LINK].includes(info.get_file_type()) && !info.get_is_hidden()) {
                            // Raccourci d'appli (Alyx, 22/12/2026) : un fichier qui porte le nom d'une
                            // appli installee l'ouvre. Son contenu n'est jamais lu ni execute.
                            const app = /\.desktop$/i.test(info.get_name()) && info.get_file_type() === Gio.FileType.REGULAR
                                ? Shell.AppSystem.get_default().lookup_app(info.get_name()) : null;
                            folders.push({
                                file: this._directory.get_child(info.get_name()),
                                label: app?.get_name() ?? info.get_display_name(), icon: app?.get_icon() ?? info.get_icon(),
                                isDirectory: info.get_file_type() === Gio.FileType.DIRECTORY, app,
                            });
                        }
                    }
                    next();
                });
                if (current()) next(); else close();
            });
    }

    _render(error = null) {
        if (this._destroyed || !this._width)
            return;
        this._rows.destroy_all_children();
        if (error) {
            const label = new St.Label({text: error, style: 'color: white; font-size: 14px; padding: 8px;'});
            label.clutter_text.line_wrap = true;
            this._rows.add_child(label);
            return;
        }
        const columns = Math.max(1, Math.floor(this._width / PITCH));
        const size = PITCH;
        let row;
        this._folders.forEach((folder, index) => {
            if (index % columns === 0) {
                row = new St.BoxLayout({reactive: true, style: 'spacing: 0;'});
                this._rows.add_child(row);
            }
            const button = new St.Button({
                can_focus: true, accessible_name: folder.label, width: size, height: 92,
                style: 'border-radius: 12px; padding: 6px 2px; color: white;',
            });
            button._homeFolderControl = true;
            button._homeFolderTile = true;
            const content = new St.BoxLayout({vertical: true, style: 'spacing: 6px;'});
            content.add_child(new St.Icon({gicon: folder.icon ?? new Gio.ThemedIcon({name: folder.isDirectory ? 'folder' : 'text-x-generic'}), icon_size: 48,
                x_align: Clutter.ActorAlign.CENTER}));
            const label = new St.Label({text: folder.label, x_align: Clutter.ActorAlign.CENTER});
            label.clutter_text.ellipsize = Pango.EllipsizeMode.END;
            label.set_style(`font-size: 12px; max-width: ${size - 8}px; text-shadow: 0 1px 2px rgba(0,0,0,0.6);`);
            content.add_child(label);
            button.set_child(content);
            button.connect('clicked', () => {
                if (GLib.get_monotonic_time() >= this._suppressClickUntil)
                    folder.app ? this._openApp(folder.app) : this._openFile(folder.file);
            });
            row.add_child(button);
        });
    }

    _openApp(app) {
        app.activate();
        Main.overview.hide();
    }

    _openFile(file) {
        // Inspect the real target, including symlinks. .desktop files are data,
        // never executable launchers from this surface.
        file.query_info_async('standard::content-type', Gio.FileQueryInfoFlags.NONE,
            GLib.PRIORITY_DEFAULT, null, (source, result) => {
                try {
                    const info = source.query_info_finish(result);
                    if (this._destroyed) return;
                    const desktop = /\.desktop$/i.test(file.get_basename() ?? '') ||
                        info.get_content_type() === 'application/x-desktop';
                    if (desktop) {
                        const editor = Gio.AppInfo.get_default_for_type('text/plain', false);
                        if (!editor) throw new Error('Aucun éditeur de texte disponible.');
                        editor.launch([file], global.create_app_launch_context(0, -1));
                    } else {
                        Gio.AppInfo.launch_default_for_uri_async(file.get_uri(), global.create_app_launch_context(0, -1),
                            null, (_source, launchResult) => {
                                try { Gio.AppInfo.launch_default_for_uri_finish(launchResult); }
                                catch (_error) { if (!this._destroyed) Main.notify('Fichiers du bureau', 'Impossible d’ouvrir ce fichier.'); }
                            });
                    }
                } catch (_error) { if (!this._destroyed) Main.notify('Fichiers du bureau', 'Impossible d’ouvrir ce fichier avec son application.'); }
            });
    }

    _keyboardPaste(event) {
        if (this._destroyed || !this.actor.visible || this._dialog ||
            event.type() !== Clutter.EventType.KEY_PRESS) return Clutter.EVENT_PROPAGATE;
        const focusedWindow = global.display.focus_window;
        if (focusedWindow && !focusedWindow.skip_taskbar && !focusedWindow.minimized)
            return Clutter.EVENT_PROPAGATE;
        if (isSystemSurface(global.stage.get_key_focus())) return Clutter.EVENT_PROPAGATE;
        const key = event.get_key_symbol(), state = event.get_state();
        if (![Clutter.KEY_v, Clutter.KEY_V].includes(key) ||
            !(state & Clutter.ModifierType.CONTROL_MASK)) return Clutter.EVENT_PROPAGATE;
        // A focused search/name field retains its ordinary text paste.
        for (let focus = global.stage.get_key_focus(); focus; focus = focus.get_parent())
            if (focus instanceof St.Entry || focus instanceof Clutter.Text) return Clutter.EVENT_PROPAGATE;
        this._pasteFiles();
        return Clutter.EVENT_STOP;
    }

    _readFileClipboard() {
        const clipboard = St.Clipboard.get_default();
        const supported = clipboard.get_mimetypes(St.ClipboardType.CLIPBOARD) ?? [];
        const mime = ['x-special/gnome-copied-files', 'text/uri-list'].find(type => supported.includes(type));
        if (!mime) return Promise.reject(new Error('Copiez d’abord des fichiers dans l’application Fichiers.'));
        return new Promise((resolve, reject) => {
            let finished = false, timeout = 0;
            const finish = (error, result) => {
                if (finished) return;
                finished = true;
                if (timeout) GLib.source_remove(timeout);
                timeout = 0;
                if (this._clipboardCancel === cancel) this._clipboardCancel = null;
                if (error) reject(error); else resolve(result);
            };
            const cancel = () => finish(new Error('Copie annulée.'));
            this._clipboardCancel = cancel;
            timeout = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 8000, () => {
                timeout = 0;
                finish(new Error('Le presse-papiers ne répond pas. Réessayez.'));
                return GLib.SOURCE_REMOVE;
            });
            try { clipboard.get_content(St.ClipboardType.CLIPBOARD, mime, (_clipboard, bytes) => {
                if (finished) return;
                try {
                    if (!bytes) throw new Error('Le presse-papiers ne contient plus de fichiers.');
                    finish(null, parseFileClipboard(new TextDecoder('utf-8', {fatal: true}).decode(bytes.get_data()), mime));
                } catch (error) { finish(error); }
            }); } catch (error) { finish(error); }
        });
    }

    async _pasteFiles() {
        if (this._destroyed || !this.actor.visible || this._pasteBusy) return;
        this._menu.close();
        this._pasteBusy = true;
        this._pasteItem.setSensitive(false);
        const cancellable = new Gio.Cancellable();
        this._pasteCancellable = cancellable;
        try {
            const selection = await this._readFileClipboard();
            if (this._destroyed || cancellable.is_cancelled()) return;
            const result = await copyFilesToDirectory(selection.uris, this._directory, cancellable);
            if (this._destroyed) return;
            this._startMonitor();
            if (this.actor.visible) this._refresh();
            const count = result.copied.length;
            const status = `${count} élément${count === 1 ? '' : 's'} copié${count === 1 ? '' : 's'} sur le bureau.`;
            Main.notify('Fichiers du bureau', result.errors.length
                ? `${status} ${result.errors.length} copie(s) incomplète(s) : vérifiez les droits et l’espace disponible. Les originaux sont conservés.`
                : status + (selection.operation === 'cut' ? ' Les originaux sont conservés.' : ''));
        } catch (error) {
            if (!this._destroyed) Main.notify('Fichiers du bureau', error.message || 'La copie n’a pas pu être terminée.');
        } finally {
            this._pasteBusy = false;
            if (this._pasteCancellable === cancellable) this._pasteCancellable = null;
            if (!this._destroyed && !this._menuDestroyed) this._pasteItem.setSensitive(true);
        }
    }

    _showMenu(x, y) {
        this._cancelLongPress();
        if (this._destroyed || !this.actor.visible || Main.sessionMode.isLocked)
            return;
        this._anchor.set_position(Math.max(1, Math.min(x, this._width - 1)), Math.max(1, Math.min(y, this.actor.height - 1)));
        placeBelowSystem(this._menu.actor);
        this._menu.open();
        this._menuManager.ignoreRelease();
    }

    _capture(event) {
        const type = event.type();
        const rawSequence = event.get_event_sequence();
        const sequence = rawSequence?.get_slot ? rawSequence.get_slot() : rawSequence;
        if (type === Clutter.EventType.TOUCH_BEGIN) {
            this._touches.add(sequence);
            if (this._touches.size > 1) {
                this._multiTouch = true;
                this._cancelPress(true);
            }
        }
        if (type === Clutter.EventType.TOUCH_END || type === Clutter.EventType.TOUCH_CANCEL)
            this._touches.delete(sequence);
        if (this._multiTouch) {
            this._suppressClickUntil = GLib.get_monotonic_time() + 400000;
            if (!this._touches.size) this._multiTouch = false;
            return Clutter.EVENT_STOP;
        }
        if ([Clutter.EventType.BUTTON_PRESS, Clutter.EventType.TOUCH_BEGIN].includes(type)) {
            let control = event.get_source();
            while (control && control !== this.actor && !control._homeFolderControl)
                control = control.get_parent();
            const isControl = Boolean(control?._homeFolderControl);
            const [x, y] = event.get_coords();
            const [ax, ay] = this.actor.get_transformed_position();
            if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() === 3 && !isControl) {
                this._showMenu(x - ax, y - ay);
                return Clutter.EVENT_STOP;
            }
            if (type === Clutter.EventType.BUTTON_PRESS && event.get_button() !== 1)
                return Clutter.EVENT_PROPAGATE;
            this._cancelPress(true);
            if (isControl && !control._homeFolderTile)
                return Clutter.EVENT_PROPAGATE;
            this._press = {x, y, lastY: y, sequence, control,
                touch: type === Clutter.EventType.TOUCH_BEGIN, moved: false, menu: false};
            if (!isControl) {
                this._longPressId = GLib.timeout_add(GLib.PRIORITY_DEFAULT, LONG_PRESS_MS, () => {
                    this._longPressId = 0;
                    if (this._press) {
                        this._press.menu = true;
                        this._showMenu(x - ax, y - ay);
                    }
                    return GLib.SOURCE_REMOVE;
                });
            }
            return Clutter.EVENT_PROPAGATE;
        }
        if (!this._press)
            return Clutter.EVENT_PROPAGATE;
        const press = this._press;
        if (press.touch && sequence !== press.sequence)
            return Clutter.EVENT_PROPAGATE;
        if ([Clutter.EventType.MOTION, Clutter.EventType.TOUCH_UPDATE].includes(type)) {
            const [x, y] = event.get_coords();
            if (Math.hypot(x - press.x, y - press.y) > 14) {
                this._cancelLongPress();
                press.moved = true;
                releaseButton(press.control);
            }
            if (press.moved) {
                const adj = this._scroll.get_vscroll_bar().get_adjustment();
                adj.value = Math.max(adj.lower, Math.min(adj.upper - adj.page_size, adj.value + press.lastY - y));
                press.lastY = y;
                this._suppressClickUntil = GLib.get_monotonic_time() + 400000;
                return Clutter.EVENT_STOP;
            }
        }
        if ([Clutter.EventType.BUTTON_RELEASE, Clutter.EventType.TOUCH_END, Clutter.EventType.TOUCH_CANCEL].includes(type)) {
            const stop = press.moved || press.menu || type === Clutter.EventType.TOUCH_CANCEL;
            this._cancelPress(stop);
            return stop ? Clutter.EVENT_STOP : Clutter.EVENT_PROPAGATE;
        }
        return Clutter.EVENT_PROPAGATE;
    }

    _cancelLongPress() {
        if (this._longPressId) GLib.source_remove(this._longPressId);
        this._longPressId = 0;
    }

    _cancelPress(release = false) {
        this._cancelLongPress();
        if (release) releaseButton(this._press?.control);
        this._press = null;
    }

    _openCreateDialog() {
        if (this._destroyed || !this.actor.visible)
            return;
        this._menu.close();
        if (this._dialog) { this._dialog.open(); return; }
        const dialog = new ModalDialog.ModalDialog({styleClass: 'mobile-create-folder-dialog', shouldFadeOut: false});
        this._dialog = dialog;
        // Petite carte compacte (Alyx, 24/12/2026 : « plus propre et beau ») : marges egales,
        // champ de hauteur normale, deux boutons arrondis sous le champ.
        const width = Math.max(220, Math.min(300, Main.layoutManager.primaryMonitor.width - 56));
        const card = dialog.dialogLayout._dialog;
        if (card) { card.x_expand = false; card.x_align = Clutter.ActorAlign.CENTER; }
        card?.set_style(`width: ${width + 40}px; max-width: ${width + 40}px; border-radius: 18px; padding: 0;`);
        dialog.contentLayout.set_style(`width: ${width}px; spacing: 14px; padding: 22px 20px 0 20px; margin: 0;`);
        dialog.contentLayout.add_child(new St.Label({text: 'Nouveau dossier', x_align: Clutter.ActorAlign.CENTER,
            style: 'font-size: 18px; font-weight: bold;'}));
        const entry = new St.Entry({can_focus: true, hint_text: 'Nom du dossier', accessible_name: 'Nom du dossier',
            x_expand: true, style: 'min-height: 40px; font-size: 15px; padding: 0 12px; border-radius: 10px;'});
        dialog.contentLayout.add_child(entry);
        const message = new St.Label({text: '', visible: false, style: 'font-size: 13px; color: #ffb4ab;'});
        message.clutter_text.line_wrap = true;
        message.clutter_text.connect('notify::text', () => { message.visible = message.text !== ''; });
        dialog.contentLayout.add_child(message);
        const cancellable = new Gio.Cancellable();
        let busy = false;
        let alive = true;
        const create = async () => {
            if (busy || !alive)
                return;
            const result = validateFolderName(entry.get_text());
            if (result.error) { message.set_text(result.error); return; }
            const file = this._directory.get_child(result.name);
            if (!file.get_parent()?.equal(this._directory)) {
                message.set_text('Choisissez un simple nom de dossier.');
                return;
            }
            busy = true;
            createButton.reactive = false;
            entry.reactive = false;
            message.set_text('');
            try {
                // mkdir() is atomic: an existing file or folder is never replaced.
                try { await createDirectory(this._directory, cancellable); }
                catch (error) { if (!isIOError(error, Gio.IOErrorEnum.EXISTS)) throw error; }
                await createDirectory(file, cancellable);
                if (alive && !this._destroyed) {
                    this._startMonitor();
                    this._refresh();
                    dialog.close();
                }
            } catch (error) {
                if (alive && !this._destroyed && !isIOError(error, Gio.IOErrorEnum.CANCELLED)) {
                    message.set_text(isIOError(error, Gio.IOErrorEnum.EXISTS)
                        ? 'Un fichier ou un dossier porte déjà ce nom.'
                        : 'Impossible de créer ce dossier. Vérifiez le nom et les droits d’accès.');
                }
            } finally {
                if (alive) { busy = false; createButton.reactive = true; entry.reactive = true; }
            }
        };
        const cancelButton = dialog.addButton({label: 'Annuler', key: Clutter.KEY_Escape, action: () => dialog.close()});
        const createButton = dialog.addButton({label: 'Créer', default: true, action: create});
        dialog.buttonLayout.set_style('padding: 18px 20px 20px 20px; spacing: 12px; margin: 0;');
        if (dialog.buttonLayout.layout_manager) dialog.buttonLayout.layout_manager.spacing = 12;
        const look = `min-height: 44px; padding: 0 12px; border: none; border-radius: 12px; font-size: 15px;`;
        cancelButton.set_style(`${look} background-color: rgba(255, 255, 255, 0.12);`);
        createButton.set_style(`${look} background-color: #3584e4; color: white; font-weight: bold;`);
        entry.clutter_text.connect('activate', create);
        dialog.setInitialKeyFocus(entry.clutter_text);
        dialog.connect('closed', () => { alive = false; cancellable.cancel(); });
        dialog.connect('destroy', () => {
            alive = false; cancellable.cancel();
            if (this._dialog === dialog) this._dialog = null;
        });
        dialog.open();
    }

    destroy() {
        this._dispose(false);
    }

    _dispose(actorAlreadyDestroying) {
        if (this._destroyed)
            return;
        this._destroyed = true;
        this._readGeneration++;
        this._clipboardCancel?.();
        this._clipboardCancel = null;
        this._pasteCancellable?.cancel();
        this._pasteCancellable = null;
        // Children may already be tearing down during an external destroy.
        this._cancelPress(!actorAlreadyDestroying);
        this._touches.clear();
        if (this._refreshId) GLib.source_remove(this._refreshId);
        this._refreshId = 0;
        this._enumeration?.cancel();
        this._enumeration = null;
        this._monitor?.cancel();
        this._monitor = null;
        // close() releases the modal input grab before destroying its actors.
        this._dialog?.close();
        this._dialog?.destroy();
        this._dialog = null;
        for (const {object, id, destroyId, dead} of this._signals) {
            if (dead || (actorAlreadyDestroying && object === this.actor)) continue;
            object.disconnect(id);
            if (destroyId) object.disconnect(destroyId);
        }
        this._signals = [];
        if (!this._menuDestroyed) this._menu.destroy();
        if (!actorAlreadyDestroying) {
            Main.layoutManager.removeChrome(this.actor);
            this.actor.destroy();
        }
    }
}
