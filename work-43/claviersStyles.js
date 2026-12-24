// Donne au clavier de GNOME Shell 43 le style choisi dans l'appli « Claviers ».
// À charger après oskLayout.js. enable() renvoie la fonction d'annulation.
// Sans choix enregistré, ou si un fichier est illisible, le clavier ne change pas.
const {Gio, GLib, St} = imports.gi;
const ByteArray = imports.byteArray;
const Main = imports.ui.main;
const {Keyboard, KeyboardModel} = imports.ui.keyboard;
const Me = imports.misc.extensionUtils.getCurrentExtension();
const {convertir, pourTerminal} = Me.imports.claviersConversion;

const CONFIG = GLib.build_filenamev([GLib.get_user_config_dir(), 'claviers', 'etat.json']);
const DOSSIERS = ['/usr/share/claviers/styles', GLib.build_filenamev([GLib.get_user_data_dir(), 'claviers', 'styles'])];
// Présent tant que le module tourne : l'appli sait ainsi que les styles marchent ici.
const TEMOIN = GLib.build_filenamev([GLib.get_user_runtime_dir(), 'claviers-gnome']);

function lireJson(chemin) {
    const [ok, octets] = GLib.file_get_contents(chemin);
    if (!ok) throw new Error(chemin);
    return JSON.parse(ByteArray.toString(octets));
}

function styleChoisi() {
    if (!GLib.file_test(CONFIG, GLib.FileTest.EXISTS)) return null;
    const etat = lireJson(CONFIG);
    const id = etat.style_gnome ?? etat.style;
    if (id === 'lanceur-perso' && typeof etat.fichier === 'string') return lireJson(etat.fichier);
    if (typeof id !== 'string' || !/^[a-z0-9][a-z0-9-]*$/.test(id) || id === 'standard') return null;
    const chemin = DOSSIERS.map(d => `${d}/${id}.json`).find(c => GLib.file_test(c, GLib.FileTest.EXISTS));
    return chemin ? lireJson(chemin) : null;
}

// parDefaut : disposition au format GNOME utilisée tant qu'aucun style n'est choisi (facultatif).
function enable({parDefaut = null} = {}) {
    let actuel = null, terminal = false, attente = 0;
    const lire = () => {
        actuel = parDefaut; terminal = false;
        try {
            const style = styleChoisi();
            if (style) { actuel = convertir(style); terminal = pourTerminal(style); }
        } catch (erreur) {
            logError(erreur, 'claviersStyles');
        }
    };
    const refaire = () => {
        // Les touches sont refaites sur place, comme quand la langue change. Détruire le clavier
        // laisserait une bande vide (suggestions) au-dessus des touches.
        const clavier = Main.keyboard?._keyboard;
        if (!clavier) return;
        clavier._onKeyboardGroupsChanged();
        clavier._relayout();
    };

    const origine = KeyboardModel.prototype._loadModel;
    const remplacant = function (nom) {
        // Le Terminal garde le clavier de GNOME (Ctrl, Tab, flèches) sauf si le style est fait pour lui.
        if (!actuel || (nom === 'us-extended' && !terminal)) return origine.call(this, nom);
        return JSON.parse(JSON.stringify(actuel));   // GNOME modifie la disposition qu'il reçoit
    };
    KeyboardModel.prototype._loadModel = remplacant;

    // « Échap », « PgPréc », « F10 » : police réduite pour tenir sur la touche, sinon GNOME coupe le mot.
    const creer = Keyboard.prototype._createLayersForGroup;
    const creerAjuste = function (groupe) {
        const couches = creer.call(this, groupe);
        if (!actuel) return couches;
        for (const couche of Object.values(couches)) {
            for (const {key, width} of couche._rows.flatMap(ligne => ligne.keys)) {
                const texte = key._keyBin?.get_child();
                if (!(texte instanceof St.Label) || !key._keyval) continue;
                const taille = width * 2.2 / texte.text.length;
                if (taille < 1) texte.set_style(`font-size: ${Math.max(0.5, taille).toFixed(2)}em;`);
            }
        }
        return couches;
    };
    Keyboard.prototype._createLayersForGroup = creerAjuste;

    // Dossier absent : GNOME ne verrait pas le tout premier choix fait dans l'appli.
    GLib.mkdir_with_parents(GLib.path_get_dirname(CONFIG), 0o700);
    const moniteur = Gio.File.new_for_path(CONFIG).monitor_file(Gio.FileMonitorFlags.WATCH_MOVES, null);
    const signal = moniteur.connect('changed', () => {
        if (attente) GLib.source_remove(attente);
        attente = GLib.timeout_add(GLib.PRIORITY_DEFAULT, 300, () => {
            attente = 0;
            const avant = JSON.stringify([actuel, terminal]);
            lire();
            if (JSON.stringify([actuel, terminal]) !== avant) refaire();
            return GLib.SOURCE_REMOVE;
        });
    });
    lire();
    if (actuel) refaire();
    try { GLib.file_set_contents(TEMOIN, '1'); } catch (erreur) { logError(erreur, 'claviersStyles'); }

    return () => {
        if (attente) GLib.source_remove(attente);
        moniteur.disconnect(signal);
        moniteur.cancel();
        GLib.unlink(TEMOIN);
        if (KeyboardModel.prototype._loadModel === remplacant) KeyboardModel.prototype._loadModel = origine;
        if (Keyboard.prototype._createLayersForGroup === creerAjuste) Keyboard.prototype._createLayersForGroup = creer;
        const change = Boolean(actuel);
        actuel = null;
        if (change) refaire();
    };
}
