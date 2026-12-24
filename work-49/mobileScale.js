// Echelle d'un ecran de telephone. Sans reglage enregistre, Mutter affiche un
// ecran 720x1440 a l'echelle 1 : tout est deux fois trop petit (Librem 5,
// 19/12/2026). On demande l'echelle qui donne une largeur proche de 360, celle
// de la maquette. Demande temporaire : aucun fichier monitors.xml n'est ecrit.
import Gio from 'gi://Gio';
import GLib from 'gi://GLib';
const LARGEUR = 360, MAX = 540;
let retry = 0;
const call = (method, args, done, failed) => Gio.DBus.session.call('org.gnome.Mutter.DisplayConfig',
    '/org/gnome/Mutter/DisplayConfig', 'org.gnome.Mutter.DisplayConfig', method, args,
    null, Gio.DBusCallFlags.NONE, 10000, null, (bus, result) => {
        try { done?.(bus.call_finish(result).recursiveUnpack()); }
        catch (error) { failed ? failed(error) : logError(error, `LinuxMobileShell3 : echelle, ${method}`); }
    });

// Renvoie l'echelle voulue, ou 0 s'il ne faut rien changer.
function wantedScale(width, height, current, supported) {
    const short = Math.min(width, height), long = Math.max(width, height);
    if (long / short < 1.6 || short / current <= MAX) return 0;
    const best = supported.filter(s => short / s >= LARGEUR * 0.9)
        .sort((a, b) => Math.abs(short / a - LARGEUR) - Math.abs(short / b - LARGEUR))[0];
    return best && best > current ? best : 0;
}

// Le service n'existe pas encore au tout debut du demarrage : on reessaie.
export function apply(tries = 20) {
    retry = 0;
    call('GetCurrentState', null, ([serial, monitors, logical]) => {
        // Un seul ecran : avec un ecran externe, on laisse le choix de l'utilisateur.
        if (logical.length !== 1 || logical[0][5].length !== 1) return;
        const [x, y, scale, transform, primary, [spec]] = logical[0];
        // Largeur > hauteur sans rotation : ecran de bureau, pas un telephone.
        const modes = monitors.find(m => m[0][0] === spec[0])?.[1] ?? [];
        const mode = modes.find(m => m[6]['is-current']);
        if (!mode || (mode[1] > mode[2] && transform % 2 === 0)) return;
        const wanted = wantedScale(mode[1], mode[2], scale, mode[5]);
        if (!wanted) return;
        call('ApplyMonitorsConfig', new GLib.Variant('(uua(iiduba(ssa{sv}))a{sv})', [serial, 1,
            [[x, y, wanted, transform, primary, [[spec[0], mode[0], {}]]]], {}]),
            () => console.log(`LinuxMobileShell3 : echelle ${scale} -> ${wanted}`));
    }, error => {
        if (tries <= 1) { logError(error, 'LinuxMobileShell3 : echelle'); return; }
        retry = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => { apply(tries - 1); return GLib.SOURCE_REMOVE; });
    });
}
export function cancel() { if (retry) GLib.source_remove(retry); retry = 0; }
