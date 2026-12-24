// Dossiers d'applis du tiroir (Alyx 18/12/2026).
// 1. Un dossier ne contient jamais deux fois le même raccourci : en GNOME
//    Mobile 48, déplacer une icône dans son propre dossier l'y dupliquait.
// 2. Une icône glissée hors de la fenêtre du dossier sort du dossier : GNOME
//    Mobile fermait le dossier sans retirer l'icône.
import Gio from 'gi://Gio';
import Graphene from 'gi://Graphene';
import GLib from 'gi://GLib';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import * as AppDisplay from 'resource:///org/gnome/shell/ui/appDisplay.js';

const FOLDER_SCHEMA = 'org.gnome.desktop.app-folders.folder';

function unique(list) { return [...new Set(list)]; }

function dedupe(settings) {
    const apps = settings.get_strv('apps');
    const kept = unique(apps);
    if (kept.length !== apps.length) settings.set_strv('apps', kept);
}

function dedupeAll(appDisplay) {
    const root = appDisplay._folderSettings;
    for (const id of root.get_strv('folder-children')) {
        dedupe(new Gio.Settings({schema_id: FOLDER_SCHEMA,
            path: `${root.path}folders/${id}/`}));
    }
}

export function enable() {
    const appDisplay = Main.overview._overview.controls._appDisplay;
    const proto = AppDisplay.FolderView.prototype;
    const saveLayout = proto._saveCurrentLayout;
    proto._saveCurrentLayout = function () {
        saveLayout.call(this);
        dedupe(this._folder);
    };
    dedupeAll(appDisplay);

    let drag = null;
    let idleId = 0;
    const monitor = {
        dragMotion: event => {
            if (drag) { drag.x = event.x; drag.y = event.y; }
            return DND.DragMotionResult.CONTINUE;
        },
    };
    const begin = Main.overview.connect('item-drag-begin', (_overview, source) => {
        const dialog = appDisplay._currentDialog;
        const id = source?.id;
        if (!dialog?._isOpen || !id || !dialog._view?._folder) return;
        const folder = dialog._view._folder;
        if (!folder.get_strv('apps').includes(id)) return;
        drag = {id, folder, folderId: dialog._view._id,
            box: dialog._viewBox.get_transformed_extents(), x: -1, y: -1};
        DND.addDragMonitor(monitor);
    });
    const end = Main.overview.connect('item-drag-end', () => {
        if (!drag) return;
        DND.removeDragMonitor(monitor);
        const {id, folder, folderId, box, x, y} = drag;
        drag = null;
        if (x < 0 || box.contains_point(new Graphene.Point({x, y}))) return;
        // Wait until GNOME has finished its own drag cleanup.
        if (idleId) GLib.source_remove(idleId);
        idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT_IDLE, () => {
            idleId = 0;
            const apps = unique(folder.get_strv('apps'));
            if (!apps.includes(id)) return GLib.SOURCE_REMOVE;
            const left = apps.filter(app => app !== id);
            // A folder keeps at least two apps; otherwise it disappears and
            // its last app returns to the grid, as in GNOME.
            if (left.length > 1) folder.set_strv('apps', left);
            else appDisplay.deleteFolder(folderId);
            appDisplay._redisplay();
            return GLib.SOURCE_REMOVE;
        });
    });

    return () => {
        proto._saveCurrentLayout = saveLayout;
        if (idleId) GLib.source_remove(idleId);
        if (drag) DND.removeDragMonitor(monitor);
        drag = null;
        Main.overview.disconnect(begin);
        Main.overview.disconnect(end);
    };
}
