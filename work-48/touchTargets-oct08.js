// Local GNOME mobile touch margins. The visual actor retains its native events.
import Clutter from 'gi://Clutter';
import Shell from 'gi://Shell';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {isSystemSurface} from './mobileLayers-oct08.js';

export function actorRect(actor) {
    if (!actor?.is_mapped()) return null;
    const [x, y] = actor.get_transformed_position();
    const [width, height] = actor.get_transformed_size();
    return width > 0 && height > 0 ? {x, y, width, height} : null;
}

function contains(rect, x, y) {
    return rect && x >= rect.x && x < rect.x + rect.width &&
        y >= rect.y && y < rect.y + rect.height;
}

function interactive() {
    return !Main.sessionMode.isLocked &&
        Boolean(Main.actionMode & (Shell.ActionMode.NORMAL | Shell.ActionMode.OVERVIEW));
}

// Only a gesture which starts in the margin is claimed. Claimed sequences are
// consumed through end/cancel even when cancelled, preventing stray releases.
// A second touch cancels the first tap; it never substitutes its own release.
export function addTapMargin(actor, {
    getTargetRect,
    onTap,
    canStart = () => true,
    movementLimit = 12,
}) {
    let press = null;
    const touches = new Set();
    const ET = Clutter.EventType;
    const id = global.stage.connect('captured-event', (_stage, event) => {
        // A system menu or dialog owns the input while it is open.
        if (!press) { const grab = global.stage.get_grab_actor?.(); if (grab && isSystemSurface(grab)) return Clutter.EVENT_PROPAGATE; }
        const type = event.type();
        const isTouch = [ET.TOUCH_BEGIN, ET.TOUCH_UPDATE, ET.TOUCH_END, ET.TOUCH_CANCEL].includes(type);
        const raw = isTouch ? event.get_event_sequence() : null;
        // Objet neuf a chaque appel : seul le numero du doigt se compare.
        const sequence = raw?.get_slot ? raw.get_slot() : raw;
        const startsTouch = type === ET.TOUCH_BEGIN;
        const startsMouse = type === ET.BUTTON_PRESS && event.get_button() === 1;

        if (startsTouch) {
            // Le doigt 0 est toujours le premier pose : tout autre doigt encore
            // note est un appui dont la fin ne nous est jamais parvenue.
            if (sequence === 0) touches.clear();
            touches.add(sequence);
        }
        if (startsTouch || startsMouse) {
            // Preserve ownership of the initial sequence until its end.
            if (press) {
                press.cancelled = true;
                return Clutter.EVENT_PROPAGATE;
            }
            if ((startsTouch && touches.size !== 1) || (startsMouse && touches.size))
                return Clutter.EVENT_PROPAGATE;
            if (!interactive()) return Clutter.EVENT_PROPAGATE;
            const [x, y] = event.get_coords();
            // Notification banners and menus keep their own clicks.
            if (isSystemSurface(global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y)))
                return Clutter.EVENT_PROPAGATE;
            const visible = actorRect(actor);
            const target = getTargetRect();
            if (!visible || contains(visible, x, y) || !contains(target, x, y) || !canStart(x, y))
                return Clutter.EVENT_PROPAGATE;
            if (isTouch) {
                // Un appui arrete ici ne recoit jamais sa fin (GNOME 43) : la marge
                // restait bloquee. On agit donc des que le doigt se pose.
                touches.delete(sequence);
                onTap();
                return Clutter.EVENT_STOP;
            }
            press = {kind: isTouch ? 'touch' : 'mouse', sequence, x, y, cancelled: false};
            return Clutter.EVENT_STOP;
        }

        const owned = press && (press.kind === 'touch'
            ? isTouch && sequence === press.sequence
            : !isTouch && (type === ET.MOTION ||
                (type === ET.BUTTON_RELEASE && event.get_button() === 1)));
        if (type === ET.TOUCH_END || type === ET.TOUCH_CANCEL) touches.delete(sequence);
        if (!owned) return Clutter.EVENT_PROPAGATE;

        if (type === ET.TOUCH_CANCEL) {
            press = null;
            return Clutter.EVENT_STOP;
        }
        if (!interactive() || !actorRect(actor) || !getTargetRect()) press.cancelled = true;
        if (type === ET.MOTION || type === ET.TOUCH_UPDATE) {
            const [x, y] = event.get_coords();
            if (Math.hypot(x - press.x, y - press.y) > movementLimit) press.cancelled = true;
            return Clutter.EVENT_STOP;
        }
        if (type === ET.TOUCH_END || type === ET.BUTTON_RELEASE) {
            const previous = press;
            press = null;
            const [x, y] = event.get_coords();
            if (!previous.cancelled && interactive() && actorRect(actor) &&
                contains(getTargetRect(), x, y) && canStart(x, y) &&
                Math.hypot(x - previous.x, y - previous.y) <= movementLimit)
                onTap();
            return Clutter.EVENT_STOP;
        }
        return Clutter.EVENT_PROPAGATE;
    });
    return () => {
        global.stage.disconnect(id);
        touches.clear();
        press = null;
    };
}

export function addSearchMargin(entry, target) {
    return addTapMargin(entry, {
        getTargetRect: () => actorRect(target),
        canStart: (x, y) => {
            // A mapped target may still be covered by a menu or dialog.
            const picked = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
            return picked === target || Boolean(picked && target.contains(picked));
        },
        onTap: () => entry.clutter_text.grab_key_focus(),
    });
}

// Barre de recherche : pleine largeur sur un telephone, centree et plafonnee sur
// un ecran large (Alyx, 20/12/2026).
export function searchWidth(total) {
    return Math.min(total - 24, 400);
}
