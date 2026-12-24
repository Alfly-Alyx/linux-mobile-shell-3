// Proposed replacement for extension.js::_photoTouchMargin.
// The native Activities button owns its visual area. This module extends it
// only over an empty Shell surface, never into a foreground client window.
import Clutter from 'gi://Clutter';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {actorRect, addTapMargin} from './touchTargets-oct08.js';

function named(name) {
    const stack = [...Main.uiGroup.get_children()];
    while (stack.length) {
        const actor = stack.pop();
        if (actor.get_name?.() === name && actor.is_mapped()) return actor;
        // Skip invisible trees, including inactive views.
        if (actor.is_mapped()) stack.push(...actor.get_children());
    }
    return null;
}

function shellVisible() {
    if (Main.overview.visible || named('mobile-open-applications')) return true;
    // A left-edge reveal may show the dock over an app. That must not enlarge
    // Activities into the client's content underneath the panel.
    const visibleClient = global.workspace_manager.get_active_workspace().list_windows()
        .some(window => !window.skip_taskbar && !window.minimized && window.showing_on_its_workspace());
    return !visibleClient && Boolean(named('mobile-home-launcher'));
}

function avoidsOtherButtons(x, y) {
    let picked = global.stage.get_actor_at_pos(Clutter.PickMode.REACTIVE, x, y);
    while (picked && picked !== Main.uiGroup) {
        if (picked instanceof St.Button) return false;
        picked = picked.get_parent();
    }
    return true;
}

export function addPanelTouchMargins(activitiesButton, showActivities) {
    const search = Main.overview.searchEntry;
    const searchRect = () => {
        const rect = actorRect(search);
        if (!rect) return null;
        const height = Math.max(56, rect.height);
        return {...rect, y: rect.y - (height - rect.height) / 2, height};
    };
    const removeActivities = addTapMargin(activitiesButton, {
        getTargetRect: () => {
            if (!shellVisible()) return null;
            const rect = actorRect(activitiesButton);
            if (!rect) return null;
            let bottom = rect.y + Math.max(56, rect.height);
            const searches = [
                actorRect(named('mobile-home-search-target')),
                actorRect(named('mobile-open-search-target')),
                searchRect(),
            ];
            for (const candidate of searches) {
                if (candidate && candidate.x < rect.x + rect.width &&
                    candidate.x + candidate.width > rect.x &&
                    candidate.y >= rect.y + rect.height)
                    bottom = Math.min(bottom, candidate.y);
            }
            return {...rect, height: Math.max(rect.height, bottom - rect.y)};
        },
        canStart: avoidsOtherButtons,
        onTap: showActivities,
    });
    const removeSearch = addTapMargin(search, {
        getTargetRect: searchRect,
        canStart: avoidsOtherButtons,
        onTap: () => search.clutter_text.grab_key_focus(),
    });
    return () => { removeSearch(); removeActivities(); };
}
