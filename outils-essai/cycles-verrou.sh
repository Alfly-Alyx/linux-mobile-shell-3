#!/bin/bash
# Verrouille et deverrouille N fois le bureau d'un conteneur d'essai, au doigt simule :
# mauvais code (11), puis bon code (2580, compte jetable « essai »). Echoue si le bureau s'arrete.
#   cycles-verrou.sh <conteneur demarre, paquet installe> [tours]
C=$1; N=${2:-4}; B="bash $(dirname "$0")/bureau-conteneur.sh $C"; J='Main.screenShield._dialog'; ko=0
[ -f "$(dirname "$0")/bureau-conteneur.sh" ] || B="bash $HOME/bc.sh $C"
sudo systemd-run -q -M "$C" --pipe --wait sh -c 'systemctl mask --now colord 2>/dev/null; id essai >/dev/null 2>&1 || useradd -m -s /bin/bash essai; echo essai:2580 | chpasswd' >/dev/null 2>&1
js() { $B js "$1" 2>/dev/null; }
P='const Clutter=imports.gi.Clutter, GLib=imports.gi.GLib; const s=Clutter.get_default_backend().get_default_seat(); const t=GLib.get_monotonic_time();'
reveil() { js "$P global.__k??=s.create_virtual_device(Clutter.InputDeviceType.KEYBOARD_DEVICE); global.__k.notify_key(t,42,1); global.__k.notify_key(t+60000,42,0); 1" >/dev/null; }
tape() { js "$P const f=a=>{ if (a.label==='$1' && a.accessible_name==='$1' && a.mapped) return a; for (const c of a.get_children()){const r=f(c); if(r) return r;} return null;}; const a=f($J); const [x,y]=a.get_transformed_position(), [w,h]=a.get_transformed_size(); global.__p??=s.create_virtual_device(Clutter.InputDeviceType.TOUCHSCREEN_DEVICE); global.__p.notify_touch_down(t,0,x+w/2,y+h/2); global.__p.notify_touch_up(t+60000,0); 1" >/dev/null; sleep .2; }
valide() { js "$J._authPrompt._entry.clutter_text.activate(); 1" >/dev/null; sleep 2.5; }
etat() { js "Main.screenShield.locked" | grep -o 'true.)\|false.)' | cut -c1-5; }
$B fermer; sleep 1; $B ouvrir; sleep 8
for i in $(seq "$N"); do
    js "Main.screenShield.lock(false); 1" >/dev/null; sleep 1.5; reveil; sleep .5; js "$J._showPrompt(); 1" >/dev/null; sleep 1.5
    tape 1; tape 1; valide; a=$(etat); for n in 2 5 8 0; do tape $n; done; valide; b=$(etat)
    if [ "${a%\'}" = true ] && [ "$b" = false ]; then echo "OK   tour $i"; else echo "KO   tour $i : apres mauvais code « $a », apres bon code « $b »"; ko=$((ko+1)); fi
done
v=$(sudo systemctl -M "$C" is-active bureau-essai); echo "bureau : $v"; [ "$v" = active ] || ko=$((ko+1))
$B fermer; echo "== cycles $C : $ko echec(s)"; exit $ko
