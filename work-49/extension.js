import GLib from 'gi://GLib';
import St from 'gi://St';
import Clutter from 'gi://Clutter';
import * as Main from 'resource:///org/gnome/shell/ui/main.js';
import {Extension} from 'resource:///org/gnome/shell/extensions/extension.js';
import * as Photo from './photoLayout-oct08.js';
import * as Env from './environment.js';
import {addPanelTouchMargins} from './panelTouchMargins-oct08.js';
import {cleanAppEnv} from './appEnv.js';
import * as FullWindows from './fullWindows.js';
import * as LockPad from './lockPad.js';
import * as PowerKey from './powerKey.js';
import * as LaunchKeyboard from './launchKeyboard.js';
import * as HiddenApps from './hiddenApps.js';
import * as MobileScale from './mobileScale.js';
import * as DiskComponents from './diskComponents.js';

const attempt = (step, name) => { try { step(); } catch (error) { console.error(`LinuxMobileShell3 ${name}`, error); } };

// Meme role qu'en 43 (voir work-43/extension.js) : derriere Phosh, la session doit
// s'ouvrir verrouillee, puis ecran allume.
function lockAtStart() {
    if (!Main.layoutManager._startingUp || GLib.getenv('LMS3_VERROU') !== '1') return;
    global.set_runtime_state('screenShield.locked', GLib.Variant.new('b', true));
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
// L'extension est coupee pendant le verrouillage : le pave, lui, reste en place.
let lockOn = false, powerKey = null, launchKeyboard = null, hiddenApps = null;
function startLock() {
    if (lockOn) return;
    lockOn = true;
    attempt(() => LockPad.enable(), 'pave du verrouillage');
    attempt(() => { powerKey = PowerKey.create(); }, 'bouton marche');
    attempt(() => { launchKeyboard = LaunchKeyboard.create(); }, 'clavier au lancement');
    attempt(() => { hiddenApps = HiddenApps.create(); }, 'applis cachees');
}
function stopLock() {
    if (!lockOn) return;
    lockOn = false;
    attempt(() => LockPad.disable(), 'pave du verrouillage');
    attempt(() => powerKey?.(), 'bouton marche'); powerKey = null;
    attempt(() => launchKeyboard?.(), 'clavier au lancement'); launchKeyboard = null;
    attempt(() => hiddenApps?.(), 'applis cachees'); hiddenApps = null;
}

export default class LinuxMobileShell3 extends Extension {
    enable() {
        this._enabled = true;
        attempt(lockAtStart, 'verrou au demarrage');
        startLock();
        attempt(() => DiskComponents.start(), 'disques');
        attempt(() => MobileScale.apply(), 'echelle');
        // Apres la fin du demarrage de GNOME : un minuteur fixe posait la mise en page trop
        // tot quand le demarrage etait retarde (bascule depuis Phosh, Librem 5, 24/12/2026).
        // Apres un deverrouillage GNOME est deja pret : ne pas montrer le bureau d'origine.
        const later = ms => {
            this._source = GLib.timeout_add(GLib.PRIORITY_DEFAULT, ms, () => this._applyLayout());
        };
        if (!Main.layoutManager._startingUp) later(50);
        else this._startedId = Main.layoutManager.connect('startup-complete', () => {
            Main.layoutManager.disconnect(this._startedId);
            this._startedId = 0;
            later(300);
        });
    }
    _applyLayout() {
        {
            this._source = 0;
            try {
                if (Main.layoutManager._checkIsPhone) {
                    this._phoneCheck = Main.layoutManager._checkIsPhone;
                    Main.layoutManager._checkIsPhone = () => false;
                    Main.layoutManager._updateIsPhone();
                }
                this._nativeActivities = Main.panel.statusArea.activities?.container;
                this._nativeActivities?.hide();
                this._button = new St.Button({label: 'Activités', style_class: 'panel-button', style: 'background-color: transparent; box-shadow: none; border-radius: 0;',  can_focus: true, reactive: true});
                this._button.connect('clicked', () => Photo.toggleActivities());
                // Sans ce bouton, le glissement depuis la droite ouvre encore Activites.
                Main.panel._leftBox?.insert_child_at_index(this._button, 0);
                // L'extension reste active sous l'ecran verrouille (Alyx, 21/12/2026 : jamais reconstruite).
                const lockedButton = () => { if (this._button) this._button.visible = !Main.sessionMode.isLocked; };
                this._lockedId = Main.sessionMode.connect('updated', lockedButton);
                lockedButton();
                Photo.apply();
                cleanAppEnv();
                attempt(() => FullWindows.enable(), 'fenetres');
                // Outil de dev present seulement dans les VM.
                if (this.dir.get_child('devProbe.js').query_exists(null)) import('./devProbe.js').then(m => { if (!this._enabled) return; this._probe = m; m.start(Photo); }).catch(() => {});
                this._oldPanelHeight = Main.panel.height;
                Main.panel.set_height(32);
                this._removeTouch = addPanelTouchMargins(this._button, () => Photo.toggleActivities());
                // Decor : une date mal placee ne doit pas faire perdre l'accueil.
                try {
                    const center = Main.panel._centerBox;
                    this._date = Main.panel.statusArea.dateMenu.container;
                    this._dateParent = this._date.get_parent();
                    this._dateIndex = this._dateParent.get_children().indexOf(this._date);
                    if (this._dateParent !== center) {
                        this._dateParent.remove_child(this._date);
                        center.add_child(this._date);
                    }
                    this._centerAllocate = center.allocate;
                    const allocate = center.allocate.bind(center);
                    center.allocate = box => {
                        const centered = box.copy();
                        centered.x1 = Math.round((Main.panel.width - box.get_width()) / 2);
                        centered.x2 = centered.x1 + box.get_width();
                        allocate(centered);
                    };
                } catch (error) { console.error('LinuxMobileShell349 date', error); }
                // Photo owns the shared cancellable startup-home guard.
                console.log('LinuxMobileShell349 enabled');
            } catch (error) {
                console.error('LinuxMobileShell349 enable failed', error);
                this.disable();
            }
            return GLib.SOURCE_REMOVE;
        }
    }
    // Chaque etape est independante : Photo.reset() doit toujours s'executer,
    // c'est lui qui rend le bureau GNOME d'origine.
    _attempt(step) {
        try { step(); } catch (error) { console.error('LinuxMobileShell349 disable', error); }
    }
    disable() {
        this._enabled = false;
        if (this._source) GLib.source_remove(this._source);
        this._source = 0;
        if (this._startedId) Main.layoutManager.disconnect(this._startedId);
        this._startedId = 0;
        this._attempt(() => DiskComponents.stop());
        this._attempt(() => MobileScale.cancel());
        this._attempt(() => Photo.reset());
        this._attempt(() => Env.stop());
        this._attempt(() => FullWindows.disable());
        if (!Main.sessionMode.isLocked) stopLock();
        this._attempt(() => this._probe?.stop()); this._probe = null;
        this._attempt(() => this._removeTouch?.()); this._removeTouch = null;
        this._attempt(() => { if (this._centerAllocate) Main.panel._centerBox.allocate = this._centerAllocate; });
        this._centerAllocate = null;
        this._attempt(() => {
            if (this._date && this._dateParent && this._date.get_parent() !== this._dateParent) {
                this._date.get_parent()?.remove_child(this._date);
                this._dateParent.insert_child_at_index(this._date, this._dateIndex);
            }
        });
        this._date = null; this._dateParent = null;
        this._attempt(() => { if (this._oldPanelHeight) Main.panel.set_height(-1); });
        this._oldPanelHeight = 0;
        this._attempt(() => { if (this._lockedId) Main.sessionMode.disconnect(this._lockedId); }); this._lockedId = 0;
        this._attempt(() => this._button?.destroy()); this._button = null;
        this._attempt(() => this._nativeActivities?.show()); this._nativeActivities = null;
        this._attempt(() => {
            if (!this._phoneCheck) return;
            Main.layoutManager._checkIsPhone = this._phoneCheck;
            Main.layoutManager._updateIsPhone();
        });
        this._phoneCheck = null;
    }
}
