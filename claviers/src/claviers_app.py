# Claviers - interface (GTK 3 + libhandy, pour Phosh)
# Licence MIT
import threading

import gi

gi.require_version("Gtk", "3.0")
gi.require_version("Handy", "1")
from gi.repository import Gio, GLib, Gtk, Handy, Pango  # noqa: E402

import claviers_backend as B  # noqa: E402


def in_thread(work, done):
    """Lance work() hors de l'interface puis done(resultat, erreur) dans l'interface."""
    def run():
        try:
            res, err = work(), None
        except Exception as e:  # noqa: BLE001
            res, err = None, e
        GLib.idle_add(lambda: (done(res, err), False)[1])
    threading.Thread(target=run, daemon=True).start()


class Preview(Gtk.DrawingArea):
    """Dessin simple d'une disposition (niveau de base)."""

    def __init__(self, data, level=""):
        super().__init__()
        self.rows = []
        for lv in data.get("levels", []):
            if lv.get("level") == level:
                self.rows = lv.get("rows", [])
        self.set_size_request(340, 60 * max(1, len(self.rows)))
        self.connect("draw", self.on_draw)

    @staticmethod
    def label(key):
        if isinstance(key, dict):
            return key.get("label") or key.get("symbol", "")
        return "␣" if key[0] == " " else key[0]

    @staticmethod
    def hint(key):
        if isinstance(key, list):
            for k in key[1:]:
                if k != "%":
                    return k
        return ""

    def on_draw(self, widget, cr):
        w = widget.get_allocated_width()
        h = widget.get_allocated_height()
        n = max(1, len(self.rows))
        rh = h / n
        ctx = widget.get_style_context()
        fg = ctx.get_color(Gtk.StateFlags.NORMAL)
        for i, row in enumerate(self.rows):
            weights = [4 if (isinstance(k, list) and k[0] == " ") else 1 for k in row]
            kw = w / max(1, sum(weights))
            x = 0
            for key, wt in zip(row, weights):
                bw = kw * wt
                cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.10)
                cr.rectangle(x + 2, i * rh + 2, bw - 4, rh - 4)
                cr.fill()
                cr.set_source_rgba(fg.red, fg.green, fg.blue, 1)
                cr.set_font_size(min(rh * 0.38, kw * 0.55) if len(self.label(key)) < 3 else rh * 0.22)
                txt = self.label(key)
                ext = cr.text_extents(txt)
                cr.move_to(x + (bw - ext.width) / 2 - ext.x_bearing, i * rh + rh * 0.62)
                cr.show_text(txt)
                hint = self.hint(key)
                if hint:
                    cr.set_source_rgba(fg.red, fg.green, fg.blue, 0.55)
                    cr.set_font_size(rh * 0.2)
                    cr.move_to(x + bw - rh * 0.25, i * rh + rh * 0.28)
                    cr.show_text(hint)
                x += bw


class Window(Handy.ApplicationWindow):
    def __init__(self, app):
        super().__init__(application=app, title="Claviers")
        self.set_default_size(360, 720)
        self.busy = False

        box = Gtk.Box(orientation=Gtk.Orientation.VERTICAL)
        self.add(box)

        self.stack = Gtk.Stack(vexpand=True, transition_type=Gtk.StackTransitionType.CROSSFADE)
        header = Handy.HeaderBar(show_close_button=True, centering_policy=Handy.CenteringPolicy.STRICT)
        title = Handy.ViewSwitcherTitle(stack=self.stack, title="Claviers")
        header.set_custom_title(title)
        menu = Gio.Menu()
        menu.append("Importer un style depuis un fichier…", "win.importer")
        menu.append("Tout remettre d'origine", "win.origine")
        menu.append("À propos", "win.apropos")
        mb = Gtk.MenuButton(menu_model=menu, image=Gtk.Image.new_from_icon_name("open-menu-symbolic", Gtk.IconSize.BUTTON))
        header.pack_end(mb)
        self.spinner = Gtk.Spinner()
        header.pack_start(self.spinner)
        box.pack_start(header, False, False, 0)
        box.pack_start(self.stack, True, True, 0)
        bar = Handy.ViewSwitcherBar(stack=self.stack)
        title.bind_property("title-visible", bar, "reveal", 0)
        box.pack_end(bar, False, False, 0)

        # message en bas
        self.msg_label = Gtk.Label(wrap=True, xalign=0, margin=12)
        self.msg_rev = Gtk.Revealer(transition_type=Gtk.RevealerTransitionType.SLIDE_UP)
        frame = Gtk.Frame()
        frame.get_style_context().add_class("app-notification")
        frame.add(self.msg_label)
        self.msg_rev.add(frame)
        box.pack_end(self.msg_rev, False, False, 0)

        self.prog_list = self._page("programmes", "Programmes", "input-keyboard-symbolic",
                                    "Le clavier de ce bureau." if B.sous_gnome() else
                                    "Les claviers visuels compatibles avec Phosh. Touchez « Activer » : "
                                    "le clavier change tout de suite, sans fermer la session.")
        self.style_list = self._page("styles", "Styles", "applications-graphics-symbolic",
                                     f"Touchez un style pour l'appliquer au clavier {'de GNOME' if B.sous_gnome() else 'Phosh'}. "
                                     "Le changement est immédiat.")

        for name, cb in (("importer", self.on_import), ("origine", self.on_reset), ("apropos", self.on_about)):
            a = Gio.SimpleAction.new(name, None)
            a.connect("activate", cb)
            self.add_action(a)

        self.show_all()
        self.refresh()

    # ------------------------------------------------------------ construction
    def _page(self, name, title, icon, intro):
        sw = Gtk.ScrolledWindow(hscrollbar_policy=Gtk.PolicyType.NEVER)
        clamp = Handy.Clamp(maximum_size=600, margin=12)
        vb = Gtk.Box(orientation=Gtk.Orientation.VERTICAL, spacing=12)
        lab = Gtk.Label(label=intro, wrap=True, xalign=0)
        lab.get_style_context().add_class("dim-label")
        vb.pack_start(lab, False, False, 0)
        lb = Gtk.ListBox(selection_mode=Gtk.SelectionMode.NONE)
        lb.get_style_context().add_class("content")
        vb.pack_start(lb, False, False, 0)
        clamp.add(vb)
        sw.add(clamp)
        self.stack.add_titled(sw, name, title)
        self.stack.child_set_property(sw, "icon-name", icon)
        return lb

    def notify(self, text):
        self.msg_label.set_text(text)
        self.msg_rev.set_reveal_child(True)
        if getattr(self, "_msg_timer", None):
            GLib.source_remove(self._msg_timer)
        self._msg_timer = GLib.timeout_add_seconds(6, self._hide_msg)

    def _hide_msg(self):
        self.msg_rev.set_reveal_child(False)
        self._msg_timer = None
        return False

    def set_busy(self, busy):
        self.busy = busy
        (self.spinner.start if busy else self.spinner.stop)()
        self.prog_list.set_sensitive(not busy)
        self.style_list.set_sensitive(not busy)

    def refresh(self):
        def work():
            progs = []
            for p in B.programmes():
                inst = B.is_installed(p)
                progs.append((p, inst, B.installed_version(p) if inst else B.candidate_version(p)))
            return progs, B.list_styles(), B.current_choice()
        in_thread(work, self._fill)

    def _fill(self, res, err):
        if err:
            self.notify(f"Erreur : {err}")
            return
        progs, styles, (cur_prog, cur_style) = res
        for lb in (self.prog_list, self.style_list):
            for c in lb.get_children():
                lb.remove(c)
        styles_ok = B.programme(cur_prog)["styles"] if any(p["id"] == cur_prog for p, _, _ in progs) else True
        for p, inst, ver in progs:
            row = Handy.ActionRow(title=p["nom"], subtitle=p["resume"])
            row.set_subtitle_lines(4) if hasattr(row, "set_subtitle_lines") else None
            active = inst and p["id"] == cur_prog
            if active:
                img = Gtk.Image.new_from_icon_name("object-select-symbolic", Gtk.IconSize.BUTTON)
                img.set_tooltip_text("Clavier actif")
                row.add(img)
                state = Gtk.Label(label="Actif")
                state.get_style_context().add_class("dim-label")
                row.add(state)
            elif inst:
                b = Gtk.Button(label="Activer", valign=Gtk.Align.CENTER)
                b.get_style_context().add_class("suggested-action")
                b.connect("clicked", self.on_activate_prog, p)
                row.add(b)
            elif ver:
                b = Gtk.Button(label="Télécharger", valign=Gtk.Align.CENTER)
                b.set_tooltip_text(f"Installer {p['paquet']} {ver} depuis les dépôts PureOS")
                b.connect("clicked", self.on_install, p)
                row.add(b)
            else:
                row.add(Gtk.Label(label="Indisponible"))
            if inst and not p["base"] and not active:
                rm = Gtk.Button(image=Gtk.Image.new_from_icon_name("user-trash-symbolic", Gtk.IconSize.BUTTON),
                                valign=Gtk.Align.CENTER, tooltip_text="Retirer ce clavier")
                rm.connect("clicked", self.on_remove, p)
                row.add(rm)
            if ver:
                row.set_subtitle(f"{p['resume']}\n{'Installé' if inst else 'Disponible'} : version {ver}")
            self.prog_list.add(row)

        if not styles_ok:
            warn = Handy.ActionRow(title="Le clavier actif n'accepte pas les styles",
                                   subtitle="Toucher un style repasse sur le clavier Phosh.")
            warn.add_prefix(Gtk.Image.new_from_icon_name("dialog-information-symbolic", Gtk.IconSize.BUTTON))
            self.style_list.add(warn)
        for s in styles:
            row = Handy.ActionRow(title=s["nom"], subtitle=s["description"], activatable=True)
            row.set_subtitle_lines(4) if hasattr(row, "set_subtitle_lines") else None
            check = Gtk.Image()
            if styles_ok and s["id"] == cur_style:
                check.set_from_icon_name("object-select-symbolic", Gtk.IconSize.BUTTON)
            check.set_size_request(24, -1)
            row.add_prefix(check)
            if s["fichier"]:
                pv = Gtk.Button(image=Gtk.Image.new_from_icon_name("view-reveal-symbolic", Gtk.IconSize.BUTTON),
                                valign=Gtk.Align.CENTER, tooltip_text="Aperçu")
                pv.connect("clicked", self.on_preview, s)
                row.add(pv)
            if s["perso"]:
                rm = Gtk.Button(image=Gtk.Image.new_from_icon_name("user-trash-symbolic", Gtk.IconSize.BUTTON),
                                valign=Gtk.Align.CENTER, tooltip_text="Supprimer ce style")
                rm.connect("clicked", self.on_delete_style, s)
                row.add(rm)
            row.connect("activated", self.on_style, s)
            self.style_list.add(row)
        self.prog_list.show_all()
        self.style_list.show_all()

    # ------------------------------------------------------------ actions
    def _do(self, work, ok_msg=None):
        if self.busy:
            return
        self.set_busy(True)

        def done(res, err):
            self.set_busy(False)
            if err:
                self.notify(f"{err}")
            else:
                self.notify(ok_msg or str(res))
            self.refresh()
        in_thread(work, done)

    def on_activate_prog(self, _btn, p):
        _, cur_style = B.current_choice()
        st = cur_style if p["styles"] else "standard"
        self._do(lambda: B.apply(p["id"], st))

    def on_style(self, _row, s):
        self._do(lambda: B.apply("gnome" if B.sous_gnome() else "phosh-osk-stub", s["id"]))

    def _pkexec(self, action, p):
        def work():
            r = B.run(B.helper_cmd(action, p["paquet"]), timeout=900)
            if r.returncode in (126, 127):
                raise B.ClaviersError("Opération annulée.")
            if r.returncode != 0:
                lines = [ln for ln in (r.stderr or r.stdout).strip().splitlines() if ln.strip()]
                raise B.ClaviersError("Échec : " + (lines[-1] if lines else f"code {r.returncode}"))
            return f"{p['nom']} {'installé' if action == 'installer' else 'retiré'}."
        self.notify("Téléchargement et installation…" if action == "installer" else "Retrait…")
        self._do(work)

    def on_install(self, _btn, p):
        self._pkexec("installer", p)

    def on_remove(self, _btn, p):
        self._pkexec("retirer", p)

    def on_preview(self, _btn, s):
        try:
            data = B.load_layout(s["fichier"])
        except B.ClaviersError as e:
            self.notify(str(e))
            return
        dlg = Gtk.Dialog(title=s["nom"], transient_for=self, modal=True, use_header_bar=True)
        area = dlg.get_content_area()
        area.set_spacing(8)
        area.set_border_width(8)
        for lv, nom in (("", "Lettres"), ("opt", "Symboles (?123)")):
            lab = Gtk.Label(label=nom, xalign=0)
            lab.get_style_context().add_class("heading")
            area.pack_start(lab, False, False, 0)
            area.pack_start(Preview(data, lv), True, True, 0)
        note = Gtk.Label(label="En petit : le premier caractère de l'appui long.", wrap=True, xalign=0)
        note.get_style_context().add_class("dim-label")
        note.set_ellipsize(Pango.EllipsizeMode.NONE)
        area.pack_start(note, False, False, 0)
        dlg.show_all()

    def on_delete_style(self, _btn, s):
        self._do(lambda: (B.delete_style(s["id"]), f"Style « {s['nom']} » supprimé.")[1])

    def on_import(self, *_a):
        dlg = Gtk.FileChooserNative(title="Importer un style (.json)", transient_for=self,
                                    action=Gtk.FileChooserAction.OPEN)
        flt = Gtk.FileFilter()
        flt.set_name("Disposition de clavier (JSON)")
        flt.add_pattern("*.json")
        dlg.add_filter(flt)
        if dlg.run() == Gtk.ResponseType.ACCEPT:
            path = dlg.get_filename()
            try:
                sid = B.import_style(path)
                self.notify(f"Style importé ({sid}). Touchez-le pour l'appliquer.")
            except B.ClaviersError as e:
                self.notify(f"Import impossible : {e}")
            self.refresh()
        dlg.destroy()

    def on_reset(self, *_a):
        self._do(B.reset_all)

    def on_about(self, *_a):
        Gtk.AboutDialog(transient_for=self, modal=True, program_name="Claviers", version=B.VERSION,
                        logo_icon_name=B.APP_ID, license_type=Gtk.License.MIT_X11,
                        comments="Changer de clavier visuel et de style de clavier en un clic sur le Librem 5.").present()


class App(Gtk.Application):
    def __init__(self):
        super().__init__(application_id=B.APP_ID, flags=Gio.ApplicationFlags.FLAGS_NONE)

    def do_startup(self):
        Gtk.Application.do_startup(self)
        Handy.init()

    def do_activate(self):
        win = self.props.active_window or Window(self)
        win.present()


def main():
    return App().run([])
