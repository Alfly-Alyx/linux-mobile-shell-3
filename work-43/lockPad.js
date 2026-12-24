// Ecran verrouille facon Phosh (choix d'Alyx, 20/12/2026) : heure en haut, touches rondes
// sur le fond flou. Le pave ne fait que remplir le champ de GNOME, qui verifie lui-meme.
// « abc » rend le champ et le clavier d'origine, pour un mot de passe avec des lettres.
const {Clutter, Gio, GLib, Pango, St} = imports.gi;
const Main = imports.ui.main;
const Util = imports.misc.util;
const {Keyboard} = imports.ui.keyboard;
const {UnlockDialog} = imports.ui.unlockDialog;
const {ScreenShield} = imports.ui.screenShield;
const {AuthPrompt} = imports.gdm.authPrompt;
const Me = imports.misc.extensionUtils.getCurrentExtension();

const KEY = 'color: white; font-family: Cantarell;';
const DIGIT = 'rgba(255,255,255,0.17)', SIDE = 'rgba(255,255,255,0)', OK = '#1c71d8', PRESSED = 'rgba(255,255,255,0.40)';
const PANEL = 'background-color: #15171b; background-image: none;';

let undo = [], pad = null, letters = false;

// Couche au-dessus de l'ecran verrouille, liee a un champ (AuthPrompt) de GNOME.

// Ecran du code : aussi sombre que l'ecran Eteindre (Alyx, 23/12/2026 : on voyait trop le
// fond d'ecran). Meme valeur que DARK de powerScreen.js : 0,75 d'assombrissement. L'ecran
// de l'heure garde celui de GNOME ; on passe de l'un a l'autre en suivant le glissement.
const CODE_BRIGHTNESS = 0.25;
function dimForCode(dialog, value) {
    for (const widget of dialog._backgroundGroup?.get_children() ?? []) {
        const effect = widget.get_effect('blur');
        const base = widget._linuxMobileShell3Brightness;
        if (!effect || base === undefined) continue;
        effect.brightness = base + (Math.min(base, CODE_BRIGHTNESS) - base) * Math.max(0, Math.min(1, value));
    }
}

function build(dialog, prompt) {
    const {width, height, x, y} = Main.layoutManager.primaryMonitor;
    const flat = height < 500;                    // a l'horizontale : pave a droite
    const size = flat ? 60 : 74, gapX = flat ? 22 : 24, gapY = flat ? 7 : 18, top = flat ? 46 : 78;
    const padWidth = flat ? 300 : Math.min(width, 360), margin = Math.round((padWidth - 3 * size - 2 * gapX) / 2);
    const padHeight = top + 4 * size + 3 * gapY;
    const layer = new St.Widget({reactive: true, x, y, width, height, opacity: 0});
    const sheet = new St.Widget({width: padWidth, height: padHeight,
        x: flat ? width - padWidth - 20 : Math.round((width - padWidth) / 2),
        y: flat ? height - padHeight - 6 : Math.round(height * 0.95) - padHeight});
    layer.add_child(sheet);

    const key = (column, line, child, color, clicked, name) => {
        const look = value => `${KEY} border-radius: ${size / 2}px; background-color: ${value}; font-size: ${typeof child === 'string' && child.length > 1 ? 17 : 27}px;`;
        const button = new St.Button({style: look(color), width: size, height: size, accessible_name: name,
            x: margin + column * (size + gapX), y: top + line * (size + gapY)});
        if (typeof child === 'string') button.label = child; else button.set_child(child);
        button.connect('notify::pressed', () => button.set_style(look(button.pressed ? PRESSED : color)));
        button.connect('clicked', clicked);
        sheet.add_child(button);
        return button;
    };
    // Directement dans le champ : en 48, addCharacter jette les chiffres tant qu'il est inerte.
    const type = digit => { if (prompt._entry.text.length < 64) prompt._entry.set_text(prompt._entry.text + digit); };
    for (let n = 1; n <= 9; n++) key((n - 1) % 3, Math.floor((n - 1) / 3), `${n}`, DIGIT, () => type(`${n}`), `${n}`);
    key(0, 3, 'abc', SIDE, () => setLetters(dialog, true), 'Clavier');
    key(1, 3, '0', DIGIT, () => type('0'), '0');
    // Tant que GNOME n'a pas pose sa question, le champ est inerte et la validation serait
    // perdue (Alyx, 22/12/2026) : on la garde pour l'instant ou il est pret.
    let waiting = false;
    const submit = () => {
        waiting = !prompt._entry.reactive;
        if (!waiting) prompt._entry.clutter_text.activate();
    };
    const ok = key(2, 3, new St.Icon({icon_name: 'object-select-symbolic', icon_size: 26}), OK, () => {
        if (prompt._entry.text) submit();
    }, 'Déverrouiller');

    // Consigne ou message de GNOME, puis les points saisis (sur la meme ligne a l'horizontale).
    const line = (lineY, lineHeight) => {
        const box = new St.Widget({layout_manager: new Clutter.BinLayout(), x: 16, y: lineY, width: padWidth - 32, height: lineHeight});
        sheet.add_child(box);
        return box;
    };
    const centre = {x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.CENTER, y_align: Clutter.ActorAlign.CENTER};
    const message = new St.Label({...centre, style: 'color: white; font-size: 14px; font-family: Cantarell; text-align: center;'});
    message.clutter_text.set({line_wrap: true, ellipsize: Pango.EllipsizeMode.NONE});
    const dots = new St.Label({...centre, style: 'color: white; font-size: 17px;'});
    dots.clutter_text.ellipsize = Pango.EllipsizeMode.NONE;
    const erase = new St.Button({x_expand: true, y_expand: true, x_align: Clutter.ActorAlign.END, y_align: Clutter.ActorAlign.CENTER,
        style: 'padding: 10px 14px;', accessible_name: 'Effacer', child: new St.Icon({icon_name: 'edit-clear-symbolic', icon_size: 22, style: 'color: white;'})});
    erase.connect('clicked', () => prompt._entry.set_text(prompt._entry.text.slice(0, -1)));
    line(0, flat ? top : 36).add_child(message);
    const row = line(flat ? 0 : 32, flat ? top : 42);
    row.add_child(dots);
    row.add_child(erase);

    const links = [];
    const link = (object, name, run) => links.push([object, object.connect(name, run)]);
    // GNOME ne dit rien apres un mauvais code : il secoue seulement le champ.
    let wrong = false;
    const sync = () => {
        const count = prompt._entry.text.length;
        dots.text = Array(Math.min(count, 9)).fill('●').join(' ');
        erase.visible = count > 0;
        const said = prompt._message.opacity > 0 ? prompt._message.text : '';
        if (count) wrong = false;
        message.text = said || (wrong ? 'Code incorrect' : 'Saisis ton code');
        message.opacity = flat && count ? 0 : 255;
        ok.opacity = prompt._entry.reactive ? 255 : 110;
        if (waiting && prompt._entry.reactive && count) {
            waiting = false;
            GLib.idle_add(GLib.PRIORITY_DEFAULT, () => { if (pad?.prompt === prompt) submit(); return GLib.SOURCE_REMOVE; });
        }
    };
    // A sa question, GNOME passe du champ texte au champ masque, vide : les chiffres deja
    // tapes y restaient caches et la validation partait sans eux.
    const swap = prompt._updateEntry;
    if (typeof swap === 'function') {
        prompt._updateEntry = function (...args) {
            const typed = this._entry.text;
            swap.apply(this, args);
            if (typed && !this._entry.text) this._entry.set_text(typed);
            sync();
        };
    }
    for (const entry of [prompt._textEntry, prompt._passwordEntry]) {
        link(entry.clutter_text, 'text-changed', sync);
        link(entry, 'notify::reactive', sync);
    }
    link(prompt._message, 'notify::opacity', sync);
    link(prompt._message, 'notify::text', sync);
    link(prompt._userVerifier, 'verification-failed', () => { wrong = true; waiting = false; sync(); Util.wiggle(row); });
    const promptGone = prompt.connect('destroy', () => drop());
    dialog.add_child(layer);
    sync();
    return {dialog, prompt, layer, flat, padWidth, destroy() {
        prompt.disconnect(promptGone);
        if (typeof swap === 'function') delete prompt._updateEntry;
        for (const [object, id] of links) {
            // Les elements du champ sont detruits avec lui.
            try { object.disconnect(id); } catch (error) { /* deja detruit */ }
        }
        layer.destroy();
        if (dialog._notificationsBox) dialog._notificationsBox.opacity = 255;
    }};
}
function drop() {
    const old = pad;
    pad = null;
    old?.destroy();
}
function setLetters(dialog, value) {
    letters = value;
    drop();
    if (value) {
        dialog._promptBox.opacity = 255;
        dialog._setTransitionProgress(dialog._adjustment.value);
        const prompt = dialog._authPrompt;
        if (prompt && !prompt._linuxMobileShell3Back) addDigitsButton(dialog, prompt);
        prompt?._linuxMobileShell3Back?.show();
        prompt?._entry.grab_key_focus();
        Main.keyboard.open(Main.layoutManager.primaryIndex);
    } else {
        Main.keyboard.close();
        dialog._ensureAuthPrompt();
        dialog._setTransitionProgress(dialog._adjustment.value);
    }
}
// Retour au pave depuis le champ d'origine.
function addDigitsButton(dialog, prompt) {
    const back = new St.Button({label: '123', x_align: Clutter.ActorAlign.CENTER, accessible_name: 'Pavé de chiffres',
        style: `${KEY} background-color: rgba(255,255,255,0.14); border-radius: 20px; font-size: 16px; padding: 10px 26px;`});
    back.connect('clicked', () => setLetters(dialog, false));
    prompt.add_child(back);
    prompt._linuxMobileShell3Back = back;
}

function patch(prototype, name, make) {
    const original = prototype[name];
    if (typeof original !== 'function') throw new Error(`lockPad : ${name} absent`);
    prototype[name] = make(original);
    undo.push(() => { prototype[name] = original; });
}

// Eteindre sans deverrouiller, comme Android et Windows (Alyx, 20/12/2026). « non » dans
// ~/.config/linux-mobile-shell-3/eteindre-verrouille l'interdit.
function powerAllowed() {
    try {
        const [, bytes] = GLib.file_get_contents(GLib.build_filenamev([GLib.get_user_config_dir(), 'linux-mobile-shell-3', 'eteindre-verrouille']));
        return new TextDecoder().decode(bytes).trim() !== 'non';
    } catch (error) { return true; }              // pas de reglage
}
function powerWhenLocked(power, icons) {
    const screen = Me.imports.powerScreen.create();
    icons.push(() => screen.destroy());
    const quick = Main.panel.statusArea.quickSettings;
    const {BUTTON_PRESS, TOUCH_BEGIN} = Clutter.EventType;
    const id = quick.connect('captured-event', (_quick, event) => {
        if (![BUTTON_PRESS, TOUCH_BEGIN].includes(event.type())) return Clutter.EVENT_PROPAGATE;
        // Zone large : de l'icone au bord de l'ecran. Les autres icones restent inertes.
        if (event.get_coords()[0] >= power.get_transformed_position()[0] - 8) screen.open();
        return Clutter.EVENT_STOP;
    });
    icons.push(() => quick.disconnect(id));
    // Un appui ouvrirait aussi le volet de GNOME ; le glissement (menu.open) reste possible.
    // Au deverrouillage, remettre le toggle d'avant (celui de topMenu.js, qui ouvre le petit
    // menu) : le supprimer rendait celui de GNOME, et un appui sur les icones ouvrait le volet
    // (Alyx, 24/12/2026).
    const ownToggle = Object.getOwnPropertyDescriptor(quick.menu, 'toggle');
    quick.menu.toggle = () => { if (quick.menu.isOpen) quick.menu.close(); };
    icons.push(() => {
        if (ownToggle) Object.defineProperty(quick.menu, 'toggle', ownToggle);
        else delete quick.menu.toggle;
    });
    // Avec un seuil de 0, « tirer la barre » prend le doigt des le contact (voir photoLayout.js).
    const pan = Main.panel._panGesture;
    if (!pan) return;
    const threshold = pan.begin_threshold;
    pan.begin_threshold = 12;
    icons.push(() => { pan.begin_threshold = threshold; });
}

// Trousseau : la session du telephone s'ouvre sans mot de passe, et la verification
// du deverrouillage ne le transmet pas au trousseau, qui restait ferme (Alyx, 23/12/2026).
// Le code tape au deverrouillage l'ouvre, s'il est encore ferme. Il n'est garde que le
// temps de cette demande et n'est jamais ecrit.
let secret = null;
function unlockKeyring(password) {
    const call = (path, iface, method, params, done) => Gio.DBus.session.call('org.freedesktop.secrets', path, iface, method,
        params, null, Gio.DBusCallFlags.NONE, 10000, null, (bus, result) => {
            try { done(bus.call_finish(result)); } catch (error) { log(`LinuxMobileShell3 : trousseau laisse ferme (${error.message})`); }
        });
    const login = '/org/freedesktop/secrets/collection/login';
    call(login, 'org.freedesktop.DBus.Properties', 'Get', new GLib.Variant('(ss)', ['org.freedesktop.Secret.Collection', 'Locked']), locked => {
        if (!locked.deep_unpack()[0].unpack()) return;
        call('/org/freedesktop/secrets', 'org.freedesktop.Secret.Service', 'OpenSession',
            new GLib.Variant('(sv)', ['plain', new GLib.Variant('s', '')]), opened => {
                const session = opened.deep_unpack()[1];
                call('/org/freedesktop/secrets', 'org.gnome.keyring.InternalUnsupportedGuiltRiddenInterface', 'UnlockWithMasterPassword',
                    new GLib.Variant('(o(oayays))', [login, [session, new Uint8Array(0), new TextEncoder().encode(password), 'text/plain']]),
                    () => call(session, 'org.freedesktop.Secret.Session', 'Close', null, () => {}));
            });
    });
}
function keyringOnUnlock() {
    patch(AuthPrompt.prototype, '_activateNext', next => function (...args) {
        secret = this._entry === this._passwordEntry ? this._entry.text : null;
        return next.apply(this, args);
    });
    const id = Main.sessionMode.connect('updated', () => {
        if (Main.sessionMode.isLocked || !secret) return;
        const password = secret;
        secret = null;
        try { unlockKeyring(password); } catch (error) { logError(error, 'LinuxMobileShell3 : trousseau'); }
    });
    undo.push(() => { Main.sessionMode.disconnect(id); secret = null; });
}

// Barre du haut : la meme que sur l'accueil, date et icones (Alyx, 20/12/2026).
function dressPanel() {
    let label = null, clockId = 0, styleId = 0, idle = 0, icons = [];
    const clock = Main.panel.statusArea.dateMenu?._clock;
    const bare = () => {
        if (!label) return;
        if (idle) GLib.source_remove(idle);
        idle = 0;
        for (const step of icons.splice(0).reverse()) {
            try { step(); } catch (error) { logError(error, 'lockPad'); }
        }
        clock?.disconnect(clockId);
        Main.panel.disconnect(styleId);
        label.destroy();
        label = null;
        Main.panel.set_style(null);
    };
    const sync = () => {
        if (!Main.sessionMode.isLocked) return bare();
        if (label) return undefined;
        label = new St.Label({y_align: Clutter.ActorAlign.CENTER, style: 'color: white; font-family: Cantarell; font-weight: bold; font-size: 15px;'});
        const write = () => {
            const now = GLib.DateTime.new_now_local();
            label.text = `${now.format('%-d %b')}  ${now.format('%H:%M')}`;
        };
        write();
        clockId = clock?.connect('notify::clock', write) ?? 0;
        Main.panel._centerBox.add_child(label);
        const keep = () => { if (!(Main.panel.get_style() ?? '').includes('#15171b')) Main.panel.set_style(PANEL); };
        styleId = Main.panel.connect('notify::style', keep);
        keep();
        // Apres l'accueil, qui rend d'abord ses icones a GNOME.
        idle = GLib.idle_add(GLib.PRIORITY_DEFAULT, () => {
            idle = 0;
            try {
                Main.panel.set_height(32);            // comme l'accueil
                icons.push(() => Main.panel.set_height(-1));
                const power = Me.imports.topMenu.dressIcons(icons);
                Me.imports.panelStyle.dressQuick(icons);
                if (powerAllowed()) powerWhenLocked(power, icons);
            } catch (error) { logError(error, 'LinuxMobileShell3 : icones verrouillees'); }
            return GLib.SOURCE_REMOVE;
        });
        return undefined;
    };
    const id = Main.sessionMode.connect('updated', sync);
    sync();
    undo.push(() => { Main.sessionMode.disconnect(id); bare(); });
}

function enable() {
    patch(UnlockDialog.prototype, '_ensureAuthPrompt', ensure => function () {
        ensure.call(this);
        const prompt = this._authPrompt;
        try {
            if (letters) {
                if (!prompt._linuxMobileShell3Back) addDigitsButton(this, prompt);
                prompt._linuxMobileShell3Back.show();
            } else {
                prompt._linuxMobileShell3Back?.hide();
                if (pad?.prompt !== prompt) { drop(); pad = build(this, prompt); }
            }
        } catch (error) {
            drop();           // le champ d'origine reste utilisable
            logError(error, 'LinuxMobileShell3 : pave du verrouillage');
        }
    });
    patch(UnlockDialog.prototype, '_setTransitionProgress', progress => function (value) {
        progress.call(this, value);
        dimForCode(this, value);
        if (!pad || pad.dialog !== this) return;
        const {height} = Main.layoutManager.primaryMonitor;
        pad.layer.opacity = 255 * value;
        pad.layer.visible = value > 0;
        pad.layer.translation_y = 60 * (1 - value);
        this._promptBox.opacity = 0;
        // Sous la touche de validation : « changer d'utilisateur » n'a pas sa place ici.
        this._otherUserButton?.set({opacity: 0, reactive: false, can_focus: false});
        if (this._notificationsBox) this._notificationsBox.opacity = 255 * (1 - value);
        // L'heure reste visible et laisse la place au pave.
        this._clock.set({visible: true, opacity: 255, scale_x: 1, scale_y: 1,
            translation_x: pad.flat ? -Math.round(pad.padWidth / 2) * value : 0,
            translation_y: pad.flat ? 0 : -Math.round(height * 0.17) * value});
        this._clock._hint.visible = value === 0;
    });
    // Au deverrouillage, GNOME 43 rend le curseur visible, meme sans souris (Alyx, 20/12/2026).
    patch(ScreenShield.prototype, '_showPointer', show => function (...args) {
        const {POINTER_DEVICE, TOUCHPAD_DEVICE} = Clutter.InputDeviceType;
        const mouse = Clutter.get_default_backend().get_default_seat().list_devices()
            .some(device => [POINTER_DEVICE, TOUCHPAD_DEVICE].includes(device.get_device_type()) &&
                device.get_device_mode() !== Clutter.InputMode.LOGICAL);
        if (mouse) return show.apply(this, args);
        if (this._motionId) { global.stage.disconnect(this._motionId); this._motionId = 0; }
        return undefined;
    });
    // Fond d'ecran net, aussi sombre qu'avant : GNOME le floute (Alyx, 20/12/2026).
    patch(UnlockDialog.prototype, '_updateBackgroundEffects', update => function (...args) {
        update.apply(this, args);
        for (const widget of this._backgroundGroup.get_children()) {
            const effect = widget.get_effect('blur');
            if (effect?.sigma !== undefined) effect.sigma = 1;     // 0 couperait aussi l'assombrissement
            if (effect?.radius !== undefined) effect.radius = 1;
            if (effect) widget._linuxMobileShell3Brightness = effect.brightness;
        }
        dimForCode(this, this._adjustment?.value ?? 0);
    });
    // Le pave suffit : le clavier ne s'ouvre pas par-dessus.
    patch(Keyboard.prototype, 'open', open => function (...args) {
        if (pad && Main.sessionMode.isLocked) return undefined;
        return open.apply(this, args);
    });
    // Ecran tourne : on redessine, la saisie en cours est gardee par le champ.
    const id = Main.layoutManager.connect('monitors-changed', () => {
        if (!pad) return;
        const {dialog, prompt} = pad;
        drop();
        try { pad = build(dialog, prompt); } catch (error) { logError(error, 'LinuxMobileShell3 : pave tourne'); }
        dialog._setTransitionProgress(dialog._adjustment.value);
    });
    undo.push(() => Main.layoutManager.disconnect(id));
    dressPanel();
    keyringOnUnlock();
}
function disable() {
    drop();
    for (const step of undo.reverse()) step();
    undo = [];
}
