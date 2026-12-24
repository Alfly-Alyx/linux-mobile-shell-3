#!/bin/bash
# Test isolé : phoc headless + phosh + clavier, dans une session D-Bus privée.
# Usage : bash test-headless.sh <dossier_sortie> [surcharge G_RESOURCE_OVERLAYS]
# N'agit pas sur le clavier de la session en cours.
OUT="$1"; OVL="${2:-}"
mkdir -p "$OUT"
cat > "$OUT/inner.sh" <<IN
#!/bin/bash
gsettings set org.gnome.desktop.screensaver lock-enabled false
gsettings set org.gnome.desktop.lockdown disable-lock-screen true
gsettings set org.gnome.desktop.interface enable-animations false
/usr/libexec/phosh --unlocked >"$OUT/phosh.log" 2>&1 &
sleep 8
env ${OVL:+G_RESOURCE_OVERLAYS="$OVL"} GTK_DEBUG= /usr/bin/phosh-osk-stub >"$OUT/osk.log" 2>&1 &
OSKPID=\$!
sleep 4
python3 /tmp/champ.py >"$OUT/champ.log" 2>&1 &
sleep 6
gdbus call --session -d sm.puri.OSK0 -o /sm/puri/OSK0 -m sm.puri.OSK0.SetVisible true >/dev/null
sleep 3
gdbus call --session -d org.gnome.Shell.Screenshot -o /org/gnome/Shell/Screenshot -m org.gnome.Shell.Screenshot.Screenshot false false "$OUT/capture.png" > "$OUT/screenshot.txt" 2>&1
sleep 1
if kill -0 \$OSKPID 2>/dev/null; then echo VIVANT > "$OUT/etat"; else echo MORT > "$OUT/etat"; fi
gdbus introspect --session -d sm.puri.OSK0 -o /sm/puri/OSK0 2>/dev/null | grep -c Visible >> "$OUT/etat"
kill \$OSKPID 2>/dev/null
kill %1 %2 2>/dev/null
sleep 1
IN
chmod +x "$OUT/inner.sh"
unset WAYLAND_DISPLAY DISPLAY
# réglages dconf séparés (copie) : on ne touche pas à ceux de la session
export XDG_CONFIG_HOME="$OUT/config"
mkdir -p "$XDG_CONFIG_HOME/dconf"
cp ~/.config/dconf/user "$XDG_CONFIG_HOME/dconf/user"
export WLR_BACKENDS=headless WLR_RENDERER=pixman XDG_CURRENT_DESKTOP=Phosh:GNOME
timeout 60 dbus-run-session -- phoc -C /usr/share/phosh/phoc.ini -E "$OUT/inner.sh" >"$OUT/phoc.log" 2>&1
echo "fin phoc: $?"; cat "$OUT/etat" "$OUT/screenshot.txt"; ls -la "$OUT"
