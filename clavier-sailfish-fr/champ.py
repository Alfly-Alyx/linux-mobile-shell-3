import gi
gi.require_version('Gtk', '3.0')
from gi.repository import Gtk
w = Gtk.Window(title="Test clavier")
e = Gtk.Entry(); e.set_text("Bonjour, ça marche ?")
b = Gtk.Box(orientation=Gtk.Orientation.VERTICAL); b.pack_start(e, False, False, 20)
w.add(b); w.connect("destroy", Gtk.main_quit); w.show_all(); e.grab_focus()
Gtk.main()
