// Tiroir d'applis a defilement vertical continu (decision d'Alyx, 19/12/2026).
// GNOME range les applis par pages horizontales. On garde sa grille, son ordre et
// ses dossiers, mais avec une seule page aussi haute que son contenu, que l'on fait
// defiler au doigt avec elan.
import Clutter from 'gi://Clutter';
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import * as DND from 'resource:///org/gnome/shell/ui/dnd.js';
import {ensureActorVisibleInScrollView} from 'resource:///org/gnome/shell/misc/animationUtils.js';

const COLUMNS = 3;
const ROWS = 10000;       // jamais atteint : tout tient dans la page 0
const FLING = 400;        // ms d'elan ajoutees a la vitesse du doigt
const HOLD = 450;         // ms d'appui avant de pouvoir deplacer une icone (GNOME : 200)
const MENU = 1000;        // ms d'appui avant le menu de l'icone (GNOME 49 : 500)
const EDGE = 60;          // px : zone qui fait defiler pendant un deplacement d'icone

export function enable(apps) {
    const undo = [];
    const replace = (object, name, value) => {
        const own = Object.getOwnPropertyDescriptor(object, name);
        Object.defineProperty(object, name, {configurable: true, enumerable: true,
            ...typeof value === 'function' ? {value, writable: true} : value});
        undo.push(() => { delete object[name]; if (own) Object.defineProperty(object, name, own); });
    };
    const connect = (object, signal, handler) => {
        const id = object.connect(signal, handler);
        undo.push(() => object.disconnect(id));
    };
    const grid = apps._grid;
    const layout = grid.layout_manager;
    const view = apps._scrollView;
    const bar = view.vadjustment;
    const max = () => Math.max(0, bar.upper - bar.page_size);

    // Derniere action de l'annulation : remettre chaque icone sur sa page.
    undo.push(() => apps._redisplay());

    // --- une seule page, aussi haute que necessaire
    let viewHeight = 1;
    const rowHeight = () => layout._getChildrenMaxSize()[1] + layout.rowSpacing;
    replace(layout, '_pageHeight', {
        get: () => {
            const icons = layout._pages[0]?.visibleChildren?.length ?? 0;
            return Math.max(viewHeight, Math.ceil(icons / COLUMNS) * rowHeight() +
                layout.pagePadding.top + layout.pagePadding.bottom);
        },
        set: () => {},
    });
    const adapt = layout.adaptToSize;
    replace(layout, 'adaptToSize', (width, height) => {
        if (viewHeight !== height) { viewHeight = height; layout._pageWidth = -1; }
        adapt.call(layout, width, layout._pageHeight);
    });
    const spacing = layout._calculateSpacing;
    replace(layout, '_calculateSpacing', (...size) => {
        const [left, , horizontal] = spacing.apply(layout, size);
        return [left, layout.pagePadding.top, horizontal, layout.rowSpacing];
    });
    const modes = grid._gridModes;
    undo.push(() => { grid._currentMode = -1; grid.setGridModes(modes); });
    grid._currentMode = -1;
    grid.setGridModes([{columns: COLUMNS, rows: ROWS}]);
    grid._setGridMode(0);
    const direction = layout.orientation;
    undo.push(() => layout.orientation = direction);
    layout.orientation = Clutter.Orientation.VERTICAL;

    // L'ordre enregistre page par page est lu comme une seule liste. Le rang ne compte
    // que les applis presentes : une appli desinstallee laissait un trou, et les
    // suivantes changeaient de place a chaque mise a jour de la liste.
    const position = apps._getItemPosition;
    const saved = item => {
        const [page, index] = position.call(apps, item);
        if (page < 0) return -1;
        let before = 0;
        for (let i = 0; i < page; i++) before += Object.keys(apps._pageManager.pages[i]).length;
        return before + index;
    };
    replace(apps, '_getItemPosition', item => {
        const mine = saved(item);
        if (mine < 0) return [-1, -1];
        return [0, apps._orderedItems.filter(other => {
            const rank = other === item ? -1 : saved(other);
            return rank >= 0 && rank < mine;
        }).length];
    });
    replace(apps, '_compareItems', (a, b) => {
        const [first, second] = [saved(a), saved(b)];
        if (first < 0 && second < 0) return a.name.localeCompare(b.name);
        return first < 0 ? 1 : second < 0 ? -1 : first - second;
    });

    // Les applis jamais rangees par l'utilisateur restent la ou GNOME les a mises,
    // parfois sur une deuxieme page : on les ramene a la suite. Les masquees d'abord,
    // car une page sans icone visible est supprimee avec tout ce qu'elle contient.
    const redisplay = apps._redisplay;
    replace(apps, '_redisplay', (...args) => {
        redisplay.apply(apps, args);
        for (let turns = layout.nPages; layout.nPages > 1 && turns; turns--) {
            const items = layout.getItemsAtPage(1);
            for (const item of items.filter(i => !i.visible)) grid.moveItem(item, 0, -1);
            for (const item of items.filter(i => i.visible)) apps._moveItem(item, 0, -1);
        }
    });

    // GNOME Mobile 49 double l'icone deplacee par une copie de meme identifiant. La
    // retirer effacait aussi la vraie de la table : les deplacements suivants echouaient.
    const remove = apps._removeItem;
    replace(apps, '_removeItem', item => {
        remove.call(apps, item);
        const real = apps._orderedItems.find(other => other.id === item.id);
        if (real) apps._items.set(real.id, real);
    });

    // --- defilement
    const adjustment = apps._adjustment;
    undo.push(() => apps._adjustment = adjustment);
    apps._adjustment = bar;
    const turned = apps._orientation;
    undo.push(() => apps._orientation = turned);
    apps._orientation = Clutter.Orientation.VERTICAL;
    const policy = [view.hscrollbar_policy, view.vscrollbar_policy];
    undo.push(() => view.set_policy(...policy));
    adjustment.value = 0;
    view.set_policy(St.PolicyType.NEVER, St.PolicyType.EXTERNAL);
    undo.push(() => { bar.remove_transition('value'); bar.value = 0; });
    // Plus de page : aller a une page ne doit pas ramener en haut.
    replace(grid, 'goToPage', () => { grid._currentPage = 0; });
    grid._currentPage = 0;
    replace(grid, '_ensureItemIsVisible', item => ensureActorVisibleInScrollView(view, item));

    // Le geste horizontal des pages est coupe (GNOME 49 : un objet a part qui porte
    // son geste ; avant : le geste lui-meme). GNOME le rallume a chaque ouverture.
    const pages = apps._swipeTracker;
    const pagesPan = pages._panGesture ?? pages;
    const wasOn = pagesPan.enabled;
    undo.push(() => pagesPan.enabled = wasOn);
    pagesPan.enabled = false;
    connect(pagesPan, 'notify::enabled', () => { if (pagesPan.enabled) pagesPan.enabled = false; });

    const pan = new Clutter.PanGesture({pan_axis: Clutter.PanAxis.Y, begin_threshold: 12});
    const begin = () => bar.remove_transition('value');
    const move = y => { bar.value = Math.clamp(bar.value - y, 0, max()); };
    const end = velocity => {
        const target = Math.clamp(bar.value - velocity * FLING, 0, max());
        const distance = Math.abs(target - bar.value);
        if (distance < 1) return;
        // Cette duree fait partir l'animation a la vitesse exacte du doigt.
        bar.ease(target, {mode: Clutter.AnimationMode.EASE_OUT_CUBIC,
            duration: Math.clamp(3 * distance / Math.abs(velocity), 100, 1500)});
    };
    if (pan.get_delta_abs) {
        // GNOME 48 rend [deplacement, total], GNOME 49 le deplacement seul.
        pan.connect('recognize', begin);
        pan.connect('pan-update', () => move([pan.get_delta_abs()].flat()[0].get_y()));
        pan.connect('end', () => end([pan.get_velocity()].flat()[0].get_y()));
    } else {
        pan.connect('pan-begin', begin);
        pan.connect('pan-update', (_pan, _x, y) => move(y));
        pan.connect('pan-end', (_pan, _x, velocity) => end(velocity));
    }
    view.add_action(pan);
    undo.push(() => view.remove_action(pan));
    // Molette et pave tactile (VM, ordinateur).
    connect(view, 'captured-event', (_view, event) => {
        if (event.type() !== Clutter.EventType.SCROLL) return Clutter.EVENT_PROPAGATE;
        const step = {[Clutter.ScrollDirection.UP]: -1, [Clutter.ScrollDirection.DOWN]: 1}[event.get_scroll_direction()] ??
            (event.get_scroll_direction() === Clutter.ScrollDirection.SMOOTH ? event.get_scroll_delta()[1] : 0);
        bar.value = Math.clamp(bar.value + step * 60, 0, max());
        return Clutter.EVENT_STOP;
    });
    connect(Main.overview, 'hidden', () => { bar.remove_transition('value'); bar.value = 0; });

    // Un doigt qui hesite avant de pousser la liste ne doit pas emporter l'icone.
    if (DND.DndGesture) {
        const start = DND.DndGesture.prototype._maybeStartDrag;
        replace(DND.DndGesture.prototype, '_maybeStartDrag', function (point) {
            if (this._dragTimeoutThreshold > 0) this._dragTimeoutThreshold = HOLD;
            return start.call(this, point);
        });
    } else {
        // GNOME 49 : le delai appartient au geste de chaque icone.
        const slow = item => {
            const gesture = item._draggable?._dndGesture;
            if (gesture?.timeout_threshold > 0) gesture.timeout_threshold = HOLD;
            // Le menu de l'icone s'ouvrait des 500 ms et empechait de la deplacer.
            for (const action of item.get_actions()) {
                if (action instanceof Clutter.LongPressGesture && 'long_press_duration_ms' in action)
                    action.long_press_duration_ms = MENU;
            }
        };
        const add = apps._addItem;
        replace(apps, '_addItem', (item, ...args) => { slow(item); return add.call(apps, item, ...args); });
        apps._orderedItems.forEach(slow);
    }

    // --- icone deplacee pres du haut ou du bas : la liste defile dessous
    let timer = 0, step = 0;
    const stop = () => { if (timer) GLib.source_remove(timer); timer = 0; step = 0; };
    undo.push(stop);
    replace(apps, '_handleDragOvershoot', event => {
        const [, top] = view.get_transformed_position();
        const bottom = top + view.height;
        step = event.y < top + EDGE ? -8 : event.y > bottom - EDGE ? 8 : 0;
        if (!step) { stop(); return; }
        timer ||= GLib.timeout_add(GLib.PRIORITY_DEFAULT, 16, () => {
            bar.value = Math.clamp(bar.value + step, 0, max());
            return GLib.SOURCE_CONTINUE;
        });
    });
    for (const signal of ['item-drag-end', 'item-drag-cancelled']) connect(Main.overview, signal, () => {
        stop();
        // GNOME laissait une appli voisine affichee comme un dossier en creation.
        for (const item of apps._orderedItems) item._setHoveringByDnd?.(false);
    });

    apps._redisplay();
    grid.queue_relayout();
    return () => { for (const step of undo.reverse()) { try { step(); } catch (error) { console.error('verticalDrawer', error); } } };
}
