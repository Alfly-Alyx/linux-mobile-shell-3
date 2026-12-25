const {Clutter, GLib, St} = imports.gi;
const Main = imports.ui.main;
const Me = imports.misc.extensionUtils.getCurrentExtension();
const Photo = Me.imports.photoLayout;
const {addPanelTouchMargins} = Me.imports.panelTouchMargins;
const {cleanAppEnv} = Me.imports.appEnv;
let source = 0, button = null, touchRemove = null, lockedId = 0;
let activitiesVisible = null, claviers = null;
function init() {}
// Derriere Phosh, aucun ecran de connexion n'a demande le mot de passe : la session
// doit s'ouvrir verrouillee (Alyx, 20/12/2026). GNOME Shell se reverrouille a la fin du
// demarrage s'il trouve cet etat, celui qu'il garde lui-meme quand il est verrouille.
// Le lanceur pose la variable seulement si linux-mobile-shell-3-verrou.service tourne.
function lockAtStart() {
    if (!Main.layoutManager._startingUp || GLib.getenv('LMS3_VERROU') !== '1') return;
    global.set_runtime_state('screenShield.locked', GLib.Variant.new('b', true));
    // GNOME verrouille ecran eteint : apres un demarrage, on croirait a une panne.
    // L'extension est deja coupee a ce moment-la ; ce code ne sert qu'une fois.
    const shield = Main.screenShield;
    if (!shield) return;
    const id = shield.connect('active-changed', () => {
        if (!shield.active) return;
        shield.disconnect(id);
        GLib.timeout_add(GLib.PRIORITY_DEFAULT, 500, () => {
            attempt(() => shield._wakeUpScreen(), 'ecran au demarrage');
            return GLib.SOURCE_REMOVE;
        });
    });
}
// GNOME 43 : sur l'ecran verrouille, un evenement tactile sans acteur provoque une
// erreur JS a chaque appui. Pose une fois et gardee : l'extension est coupee pendant
// le verrouillage, c'est justement la que ce garde-fou sert.
function guardTouchWithoutActor() {
    const keyboard = Main.keyboard;
    if (!keyboard?.maybeHandleEvent || keyboard._linuxMobileShell3Guard) return;
    const original = keyboard.maybeHandleEvent;
    keyboard._linuxMobileShell3Guard = true;
    keyboard.maybeHandleEvent = function (event) {
        return global.stage.get_event_actor(event) ? original.call(this, event) : false;
    };
}
// Ecran verrouille : toucher le champ du mot de passe fermait le clavier (GNOME y voit
// une bascule). Le champ ouvre toujours le clavier ; la touche du clavier le ferme.
function keepKeyboardOnPassword() {
    if (Main.inputMethod._linuxMobileShell3Lock) return;
    Main.inputMethod._linuxMobileShell3Lock = true;
    Main.inputMethod.connect('input-panel-state', (_method, state) => {
        if (state !== Clutter.InputPanelState.TOGGLE || !Main.sessionMode.isLocked) return;
        GLib.idle_add(GLib.PRIORITY_HIGH, () => {
            attempt(() => Main.keyboard.open(Main.layoutManager.focusIndex), 'clavier verrouille');
            return GLib.SOURCE_REMOVE;
        });
    });
}
// Clavier : garde pendant le verrouillage, sinon GNOME y remet son QWERTY (Alyx, 20/12/2026).
// A l'horizontale, il recouvrait le champ du mot de passe : on masque alors l'image et le
// nom, et le champ remonte au-dessus du clavier.
let keyboardOn = false, roomIds = [], powerKey = null, launchKeyboard = null, hiddenApps = null;
function makeRoom() {
    const well = Main.screenShield?._dialog?._authPrompt?._userWell;
    if (well) well.visible = !(Main.keyboard.visible && Main.layoutManager.primaryMonitor?.height < 500);
}
function startKeyboard() {
    if (keyboardOn) return;
    keyboardOn = true;
    attempt(() => Me.imports.oskLayout.enable(), 'clavier');
    attempt(() => { claviers = Me.imports.claviersStyles.enable(); }, 'claviers');
    attempt(() => Me.imports.lockPad.enable(), 'pave du verrouillage');
    attempt(() => { powerKey = Me.imports.powerKey.create(); }, 'bouton marche');
    attempt(() => { launchKeyboard = Me.imports.launchKeyboard.create(); }, 'clavier au lancement');
    attempt(() => { hiddenApps = Me.imports.hiddenApps.create(); }, 'applis cachees');
    const sync = () => attempt(makeRoom, 'place du mot de passe');
    roomIds = [[Main.keyboard, 'visibility-changed'], [Main.layoutManager, 'monitors-changed']]
        .map(([object, name]) => [object, object.connect(name, sync)]);
}
function stopKeyboard() {
    if (!keyboardOn) return;
    keyboardOn = false;
    for (const [object, id] of roomIds) object.disconnect(id);
    roomIds = [];
    attempt(() => Me.imports.lockPad.disable());
    attempt(() => powerKey?.()); powerKey = null;
    attempt(() => launchKeyboard?.()); launchKeyboard = null;
    attempt(() => hiddenApps?.()); hiddenApps = null;
    attempt(() => claviers?.()); claviers = null;
    attempt(() => Me.imports.oskLayout.disable());
}
function enable() {
    attempt(lockAtStart, 'verrou au demarrage');
    attempt(guardTouchWithoutActor, 'appui sans acteur');
    attempt(keepKeyboardOnPassword, 'clavier verrouille');
    startKeyboard();
    attempt(() => Me.imports.diskComponents.start());
    try { Me.imports.mobileScale.apply(); } catch (error) { logError(error, 'LinuxMobileShell3 : echelle'); }
    // Au demarrage : apres la fin du demarrage de GNOME (son animation deplace et agrandit
    // l'interface). Un minuteur fixe ne suffit pas : apres une bascule depuis Phosh, un
    // demarrage retarde de 25 s posait la mise en page trop tot (tiroir decale, pas de dock
    // ni d'icone marche, gestes absents ; Librem 5, 24/12/2026). Apres un deverrouillage
    // GNOME est deja pret, et attendre laisserait voir le bureau d'origine.
    whenStarted(applyLayout);
}
let startedId = 0;
// Un tour apres startup-complete (GNOME finit son propre travail sur ce signal) ;
// presque tout de suite si GNOME a deja demarre.
function whenStarted(callback) {
    const later = ms => {
        source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => { source = 0; callback(); return GLib.SOURCE_REMOVE; });
    };
    if (!Main.layoutManager._startingUp) { later(50); return; }
    startedId = Main.layoutManager.connect('startup-complete', () => {
        Main.layoutManager.disconnect(startedId);
        startedId = 0;
        later(300);
    });
}
function applyLayout() {
    {
        try {
            const native = Main.panel.statusArea.activities;
            if (native) { activitiesVisible = native.container.visible; native.container.hide(); }
            button = new St.Button({label: 'Activités', style_class: 'panel-button', style: 'background-color: transparent; box-shadow: none; border-radius: 0;',  can_focus: true, reactive: true});
            button.connect('clicked', () => Photo.toggleActivities());
            // Sans ce bouton, le glissement depuis la droite ouvre encore Activites.
            Main.panel._leftBox?.insert_child_at_index(button, 0);
            // L'extension reste active sous l'ecran verrouille (Alyx, 21/12/2026 : jamais reconstruite).
            const lockedButton = () => { if (button) button.visible = !Main.sessionMode.isLocked; };
            lockedId = Main.sessionMode.connect('updated', lockedButton);
            lockedButton();
            Photo.apply();
            cleanAppEnv();
            attempt(() => Me.imports.fullWindows.enable(), 'fenetres');
            try { Me.imports.devProbe.start(Photo); } catch (e) { /* devProbe absent hors VM */ }
            touchRemove = addPanelTouchMargins(button, () => Photo.toggleActivities());
            log('LinuxMobileShell343 October 8 enabled');
        } catch (error) {
            logError(error, 'LinuxMobileShell343 October 8 enable');
            disable();
        }
    }
}
// Chaque etape est independante : Photo.reset() doit toujours s'executer,
// c'est lui qui rend le bureau GNOME d'origine.
function attempt(step, name = 'disable') {
    try { step(); } catch (error) { logError(error, `LinuxMobileShell343 ${name}`); }
}
function disable() {
    if (source) GLib.source_remove(source);
    source = 0;
    if (startedId) Main.layoutManager.disconnect(startedId);
    startedId = 0;
    attempt(() => Me.imports.diskComponents.stop());
    attempt(() => Me.imports.mobileScale.cancel());
    attempt(() => Photo.reset());
    attempt(() => Me.imports.environment.stop());
    if (!Main.sessionMode.isLocked) stopKeyboard();
    attempt(() => Me.imports.fullWindows.disable());
    try { Me.imports.devProbe.stop(); } catch (e) { /* devProbe absent hors VM */ }
    attempt(() => touchRemove?.()); touchRemove = null;
    attempt(() => { if (lockedId) Main.sessionMode.disconnect(lockedId); }); lockedId = 0;
    attempt(() => button?.destroy()); button = null;
    attempt(() => {
        if (activitiesVisible !== null && Main.panel.statusArea.activities)
            Main.panel.statusArea.activities.container.visible = activitiesVisible;
    });
    activitiesVisible = null;
}
