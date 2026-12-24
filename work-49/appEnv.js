import GLib from 'gi://GLib';
// Le moteur embarque a besoin de ses propres bibliotheques ; les applications
// ouvertes depuis le bureau, non (elles casseraient apres une mise a jour).
// GNOME Shell a deja lu ces variables : on ne change que ce dont elles heritent.
export function cleanAppEnv() {
    if (!GLib.getenv('LMS3_MOTEUR')) return;
    for (const name of ['LD_LIBRARY_PATH', 'GI_TYPELIB_PATH', 'GSETTINGS_SCHEMA_DIR', 'LMS3_MOTEUR'])
        GLib.unsetenv(name);
    const dirs = GLib.getenv('LMS3_XDG_DATA_DIRS');
    if (dirs) GLib.setenv('XDG_DATA_DIRS', dirs, true);
    else GLib.unsetenv('XDG_DATA_DIRS');
    GLib.unsetenv('LMS3_XDG_DATA_DIRS');
}
