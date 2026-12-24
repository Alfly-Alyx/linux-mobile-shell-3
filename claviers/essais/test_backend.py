import os,sys,json,tempfile
t=tempfile.mkdtemp(); os.environ.update(HOME=t,USERPROFILE=t,XDG_CONFIG_HOME=t+'/c',XDG_DATA_HOME=t+'/d',XDG_RUNTIME_DIR=t,XDG_CURRENT_DESKTOP='GNOMEMobilePhoto:GNOME')
os.environ['CLAVIERS_SYS_DIR']=sys.argv[1]+'/data'; sys.path.insert(0,sys.argv[1]+'/src')
import claviers_backend as B
def refus(f):
    try: f()
    except B.ClaviersError as e: return str(e)
    raise AssertionError('aurait dû refuser')
etat=lambda: json.load(open(B.STATE,encoding='utf-8'))
assert B.current_choice()==('gnome','standard') and len(B.list_styles())==5
print(refus(lambda:B.apply('gnome','android')))
open(t+'/claviers-gnome','w').close()
print(B.apply('gnome','android')); assert etat()=={'style_gnome':'android'}
print(refus(lambda:B.apply('squeekboard')))
print(refus(lambda:B.apply('gnome','../x')))
assert B.restore()=='rien à faire'
B.save_choice('squeekboard','standard'); assert B.current_choice()==('gnome','android')
os.environ['XDG_CURRENT_DESKTOP']='Phosh:GNOME'
assert not B.sous_gnome() and B.current_choice()==('squeekboard','standard') and len(B.programmes())==2
os.environ['XDG_CURRENT_DESKTOP']='GNOME'
sid=B.import_style(sys.argv[1]+'/data/styles/programmeur.json','Essai'); B.apply('gnome',sid); B.delete_style(sid); assert B.current_choice()[1]=='standard'
B.reset_all(); assert not os.path.exists(B.STATE)
# 1.2.0 : style « Linux Mobile Shell 3 », propose sous Phosh seulement, « Standard » dans GNOME
if hasattr(B,'GNOME_STYLE'):
    noms=lambda:[s['id'] for s in B.list_styles()]
    assert B.GNOME_STYLE not in noms()
    os.environ['XDG_CURRENT_DESKTOP']='Phosh:GNOME'; assert B.GNOME_STYLE in noms()
    B.save_choice('phosh-osk-stub',B.GNOME_STYLE); assert etat()['style_gnome']=='standard'
    B.save_state({'style_gnome':'android'}); B.save_choice('phosh-osk-stub',B.GNOME_STYLE); assert etat()['style_gnome']=='android'
    os.environ['XDG_CURRENT_DESKTOP']='GNOME'; B.reset_all()
print('TOUT OK')
