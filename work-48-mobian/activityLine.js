// Ligne de couleur au bas de la barre, sous « Activités », tant que la vue
// Activites est ouverte (Alyx, 19/12/2026). Couleur propre a la distribution :
// celle qu'elle declare dans /etc/os-release, sinon celle de son logo.
// Meme texte en 43, 48 et 49 (les imports et l'export changent).
import GLib from 'gi://GLib';
import St from 'gi://St';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';

const LOGOS = {
    postmarketos: '#009900',   // logo de postmarketOS
    debian: '#ce0056',         // rouge donne par debian.org/logos (Mobian se declare Debian)
    pureos: '#3584e4',         // logo noir et gris : bleu de Phosh, cite par Alyx
};
const OTHER = '#3584e4';       // bleu de GNOME

function distributionColor() {
    const id = GLib.get_os_info('ID') ?? '';
    if (LOGOS[id]) return LOGOS[id];
    // Fedora, Arch… : « 0;38;2;R;V;B ».
    const rgb = /(?:^|;)38;2;(\d{1,3});(\d{1,3});(\d{1,3})/.exec(GLib.get_os_info('ANSI_COLOR') ?? '');
    if (rgb) return `rgb(${rgb[1]}, ${rgb[2]}, ${rgb[3]})`;
    const parent = (GLib.get_os_info('ID_LIKE') ?? '').split(' ').find(name => LOGOS[name]);
    return LOGOS[parent] ?? OTHER;
}

export function enable(view) {
    const button = Main.panel._leftBox.get_children()
        .find(child => child instanceof St.Button && child.label === 'Activités');
    if (!button || !view) return () => {};
    const panelBox = Main.layoutManager.panelBox;
    const line = new St.Widget({name: 'mobile-activities-line', reactive: false, visible: false,
        style: `background-color: ${distributionColor()};`});
    Main.uiGroup.insert_child_above(line, panelBox);
    const sync = () => {
        line.visible = view.visible && button.mapped;
        if (!line.visible) return;
        const height = 3 * St.ThemeContext.get_for_stage(global.stage).scale_factor;
        const [x] = button.get_transformed_position();
        line.set_position(panelBox.x, panelBox.y + panelBox.height - height);
        line.set_size(Math.round(x + button.width - panelBox.x), height);
    };
    const ids = [[view, 'notify::visible'], [button, 'notify::mapped'], [button, 'notify::width'],
        [panelBox, 'notify::height']].map(([actor, signal]) => [actor, actor.connect(signal, sync)]);
    sync();
    return () => {
        for (const [actor, id] of ids) actor.disconnect(id);
        line.destroy();
    };
}
