"""Verify the signed APK responds to real Android touch events.
Accessibility nodes differ by WebView version: use explicit labels, not hints.
Capture evidence on every checkpoint and fail closed if behavior is absent.
"""
import pathlib,re,subprocess,sys,time,xml.etree.ElementTree as ET
PKG='com.snowmastered.foodradar'
OUT=pathlib.Path('device-results/release-touch')
OUT.mkdir(parents=True,exist_ok=True)
def adb(*args):
    return subprocess.check_output(['adb',*args],text=True,timeout=45)
def dump():
    adb('shell','uiautomator','dump','/sdcard/sfr-window.xml')
    raw=adb('shell','cat','/sdcard/sfr-window.xml')
    (OUT/'last-window.xml').write_text(raw)
    return ET.fromstring(raw)
def capture(name):
    try:
        (OUT/(name+'.png')).write_bytes(subprocess.check_output(['adb','exec-out','screencap','-p'],timeout=20))
        dump()
        (OUT/(name+'.xml')).write_bytes((OUT/'last-window.xml').read_bytes())
    except Exception as e:
        print('Diagnostic capture:',e,flush=True)
def find(*labels):
    wanted={v.casefold() for v in labels}
    for _ in range(8):
        try:
            for n in dump().iter('node'):
                values={n.get(k,'').strip().casefold() for k in ('text','content-desc','hint')}
                if wanted & values:
                    bounds=list(map(int,re.findall(r'\d+',n.get('bounds',''))))
                    if len(bounds)!=4:continue
                    x1,y1,x2,y2=bounds
                    if x2>x1 and y2>y1 and n.get('enabled','true')=='true':
                        return ((x1+x2)//2,(y1+y2)//2)
        except (ET.ParseError,subprocess.CalledProcessError,ValueError):pass
        time.sleep(1)
    raise RuntimeError('Missing visible control: '+repr(labels))
def tap(*labels):
    x,y=find(*labels)
    print('Physical tap',labels,x,y,flush=True)
    adb('shell','input','tap',str(x),str(y))
    time.sleep(.7)
try:
    adb('install','-r','-g',sys.argv[1])
    adb('shell','am','start','-W','-n',PKG+'/.MainActivity')
    time.sleep(15)
    capture('01-launch')
    tap('Inbox')
    # A real action unique to Inbox must respond with visible inline feedback.
    # Do not rely on placeholder text or merely the selected tab's label.
    tap('Add video','Add')
    find('Paste a link first')
    capture('02-inbox-add-feedback')
    tap('Nearby');find('Along a drive');capture('03-nearby')
    tap('Tours');find('Food tours');tap('Create tour');find('Create a food tour');capture('03b-tour-create');adb('shell','input','keyevent','4');time.sleep(1)
    if any(n.get('text','').strip()=='Cancel' for n in dump().iter('node')):tap('Cancel')
    find('Food tours')
    tap('You');find('0 spots on your radar');capture('04-passport-empty')
    tap('Map');tap('Try sample spots')
    # Prove the sample button changed persisted app state, not just navigation.
    tap('You');find('9 spots on your radar');capture('05-passport-nine')
    adb('shell','am','force-stop',PKG)
    adb('shell','am','start','-W','-n',PKG+'/.MainActivity')
    time.sleep(10)
    tap('You');find('9 spots on your radar');capture('06-restarted-nine')
    print('SIGNED_RELEASE_TOUCH_TEST_PASSED',flush=True)
except Exception:
    capture('FAIL')
    (OUT/'logcat.txt').write_text(adb('logcat','-d','-t','3000'))
    if (OUT/'last-window.xml').exists():
        print('Final accessibility tree:',(OUT/'last-window.xml').read_text()[:16000],flush=True)
    raise
