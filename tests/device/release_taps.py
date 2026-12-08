"""Exercise the actual signed release APK using Android touch input, not debug JS."""
import re,subprocess,sys,time,xml.etree.ElementTree as ET
PKG='com.snowmastered.foodradar'
def adb(*args):
    return subprocess.check_output(['adb',*args],text=True)
def dump():
    adb('shell','uiautomator','dump','/sdcard/sfr-window.xml')
    return ET.fromstring(adb('shell','cat','/sdcard/sfr-window.xml'))
def find(label):
    for _ in range(8):
        try:
            for n in dump().iter('node'):
                if n.get('text','').strip().casefold()==label.casefold() or n.get('content-desc','').strip().casefold()==label.casefold():
                    x1,y1,x2,y2=map(int,re.findall(r'\d+',n.get('bounds','')))
                    if x2>x1 and y2>y1:return ((x1+x2)//2,(y1+y2)//2)
        except (ET.ParseError,subprocess.CalledProcessError,ValueError):pass
        time.sleep(2)
    raise RuntimeError('Missing visible control: '+label)
def tap(label):
    x,y=find(label);adb('shell','input','tap',str(x),str(y));time.sleep(2)
adb('install','-r','-g',sys.argv[1])
adb('shell','am','start','-W','-n',PKG+'/.MainActivity')
time.sleep(15)
tap('Inbox');find('Paste a link')
tap('Nearby');find('Along a drive')
tap('You');find('Your food passport')
tap('Map');find('Try sample spots')
tap('Try sample spots')
tap('Inbox');find('Added');find('🍖 Smoke & Ember Pit (sample)')
adb('shell','am','force-stop',PKG)
adb('shell','am','start','-W','-n',PKG+'/.MainActivity')
time.sleep(10)
tap('Inbox');find('Added');find('🍖 Smoke & Ember Pit (sample)')
print('SIGNED_RELEASE_TOUCH_TEST_PASSED')
