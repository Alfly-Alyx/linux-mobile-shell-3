// Keep custom mobile surfaces above app windows and below GNOME system chrome.
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export function placeBelowSystem(actor) {
    const parent = actor?.get_parent();
    const panel = Main.layoutManager.panelBox;
    if (parent && panel && actor !== panel && panel.get_parent() === parent)
        parent.set_child_below_sibling(actor, panel);
}

export function isSystemSurface(actor) {
    const panel = Main.layoutManager.panelBox;
    const parent = panel?.get_parent();
    if (!parent || !actor) return false;
    let top = actor;
    while (top && top.get_parent() !== parent) top = top.get_parent();
    if (!top) return false;
    const siblings = parent.get_children();
    const panelIndex = siblings.indexOf(panel);
    return panelIndex >= 0 && siblings.indexOf(top) >= panelIndex;
}
