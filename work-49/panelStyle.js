// Barre du haut identique sur toutes les distributions (Alyx 18/12/2026).
// Chaque distribution a son theme GNOME (police Cantarell ou Adwaita Sans,
// tailles et marges differentes) : on fixe ici police, tailles, marges et
// format de la date pour ne plus dependre du theme.
// La police Cantarell doit etre installee (paquet font-cantarell ou
// fonts-cantarell selon la distribution).
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

export const FONT = 'font-family: Cantarell; font-weight: bold; font-size: 15px;';

function restyler(undo) {
    return (actor, style) => {
        if (!actor) return;
        const old = actor.get_style();
        actor.set_style(`${old ?? ''} ${style}`);
        // GNOME peut detruire une icone entre-temps (batterie, verrouillage).
        let alive = true;
        const id = actor.connect('destroy', () => { alive = false; });
        undo.push(() => { if (alive) { actor.disconnect(id); actor.set_style(old); } });
    };
}

// Sert aussi a l'ecran verrouille (lockPad.js).
export function dressQuick(undo) {
    const restyle = restyler(undo);
    // Menu systeme a droite : meme marge et meme ecart entre icones.
    const quick = Main.panel.statusArea.quickSettings;
    restyle(quick, '-natural-hpadding: 6px; -minimum-hpadding: 4px;');
    restyle(quick?._indicators, 'spacing: 3px;');   // quatre icones a cote de la date
    // Icones de droite : meme taille partout (le theme la deduit de la police).
    const icons = actor => {
        for (const child of actor?.get_children?.() ?? []) {
            if (child instanceof St.Icon) restyle(child, 'icon-size: 16px;');
            else icons(child);
        }
    };
    icons(quick?._indicators);
    undo.push(keepPowerIcon(quick));
}

export function enable() {
    const undo = [];
    const restyle = restyler(undo);

    // Bouton Activites ajoute par l'extension (premier enfant de la zone gauche).
    const activities = Main.panel._leftBox.get_children()
        .find(child => child instanceof St.Button && child.label === 'Activités');
    restyle(activities, `${FONT} padding: 0 12px;`);
    // Largeur minimale = largeur naturelle : centre le texte comme ailleurs
    // sans le laisser se reduire a « Ac » quand la zone gauche est pleine.
    if (activities) {
        const scale = St.ThemeContext.get_for_stage(global.stage).scale_factor;
        restyle(activities, 'min-width: 0;');
        // min-width s'applique au contenu, sans les marges : on prend le texte.
        const [, natural] = activities.get_child().get_preferred_width(-1);
        restyle(activities, `min-width: ${Math.ceil(natural / scale)}px;`);
    }

    // Date et heure : meme police, meme format partout (« 18 déc. 16:36 »).
    const dateMenu = Main.panel.statusArea.dateMenu;
    // Marges invisibles reduites : la place va aux icones, la date reste centree.
    restyle(dateMenu, '-natural-hpadding: 3px; -minimum-hpadding: 3px;');
    restyle(dateMenu._clockDisplay, FONT);
    const clock = dateMenu._clock;
    const format = () => {
        const now = GLib.DateTime.new_now_local();
        dateMenu._clockDisplay.text = `${now.format('%-d %b')}  ${now.format('%H:%M')}`;
    };
    // GNOME ecrit sa propre date a chaque minute : on repasse juste apres.
    let idleId = 0;
    const clockId = clock.connect('notify::clock', () => {
        if (!idleId) idleId = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { idleId = 0; format(); return GLib.SOURCE_REMOVE; });
    });
    format();
    undo.push(() => {
        clock.disconnect(clockId);
        if (idleId) GLib.source_remove(idleId);
        clock.notify('clock');
    });

    dressQuick(undo);

    // Couleur de la barre : sur GNOME 43 et 49 le style pose au demarrage est
    // efface ensuite (la barre redevenait noire) : on le remet s'il disparait.
    const PANEL = 'background-color: #15171b; background-image: none; box-shadow: none; font-size: 12px;';
    const keepPanel = () => {
        if (!(Main.panel.get_style() ?? '').includes('#15171b')) Main.panel.set_style(PANEL);
    };
    const panelId = Main.panel.connect('notify::style', keepPanel);
    keepPanel();
    undo.push(() => Main.panel.disconnect(panelId));

    // Fond : certains themes rendent la barre transparente sur un fond noir.
    restyle(Main.layoutManager.panelBox, 'background-color: #15171b;');

    return () => { for (const fn of undo.reverse()) fn(); };
}

// Une icone de plus (localisation, partage d'ecran...) poussait l'icone power
// hors de l'ecran : on replie d'abord les icones les moins utiles, le volet les
// montre toujours. GNOME gere leur « visible » : on ne touche qu'a la largeur.
function keepPowerIcon(quick) {
    if (!quick?._indicators) return () => {};
    // Depuis GNOME 45 le menu se remplit apres coup : on relit la liste a chaque fois.
    const order = () => ['_volumeOutput', '_autoRotate', '_darkMode', '_nightLight', '_powerProfiles', '_brightness',
        '_thunderbolt', '_bluetooth', '_rfkill'].map(name => quick[name]).filter(Boolean);
    const unfold = icon => { icon.natural_width_set = icon.min_width_set = false; icon.opacity = 255; };
    const natural = actor => actor.get_preferred_width(-1)[1];
    const fit = () => {
        const icons = order();
        icons.forEach(unfold);
        const room = Math.floor((Main.panel.width - natural(Main.panel._centerBox)) / 2);
        for (const icon of icons) {
            if (Main.panel._rightBox.get_preferred_width(-1)[0] <= room) break;
            if (icon.visible) { icon.min_width = icon.natural_width = 0; icon.opacity = 0; }
        }
    };
    let idle = 0;
    const queue = () => {
        if (!idle) idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { idle = 0; fit(); return GLib.SOURCE_REMOVE; });
    };
    const ids = [], gone = new Set();
    const follow = icon => {
        ids.push([icon, icon.connect('notify::visible', queue)]);
        icon.connect('destroy', () => gone.add(icon));
        queue();
    };
    quick._indicators.get_children().forEach(follow);
    ids.push([quick._indicators, quick._indicators.connect('child-added', (_box, icon) => follow(icon))],
        [quick._indicators, quick._indicators.connect('child-removed', (_box, icon) => {
            for (let i = ids.length - 1; i >= 0; i--) if (ids[i][0] === icon) { const [, id] = ids.splice(i, 1)[0]; if (!gone.has(icon)) icon.disconnect(id); }
            queue();
        })],
        [Main.panel, Main.panel.connect('notify::width', queue)],
        [Main.panel._centerBox, Main.panel._centerBox.connect('notify::width', queue)]);
    queue();
    return () => {
        if (idle) GLib.source_remove(idle);
        for (const [actor, id] of ids) if (!gone.has(actor)) actor.disconnect(id);
        order().filter(icon => !gone.has(icon)).forEach(unfold);
    };
}
