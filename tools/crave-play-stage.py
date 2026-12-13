import os,json,sys,hashlib
from pathlib import Path
from urllib.parse import quote
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession
PACKAGE='com.snowmastered.foodradar'
VERSION='1060'
BASE='https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+PACKAGE
UPLOAD='https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/'+PACKAGE
SHORT='Discover restaurants, save food videos, and get alerts near your cravings.'
FULL="""Turn your food cravings into your next adventure with Crave Radar.

Discover restaurants from social media videos, save dishes to your personal food map, and receive nearby alerts when you approach places you want to try.

Explore 200 themed food tours with 6,000 restaurant entries. Create custom itineraries, save dishes and notes, record visits, import Google Maps saved places, and back up or transfer your map. Optional AI analysis can help identify restaurants from shared content.

No mandatory subscription, ads, or Crave Radar account.

Restaurant identification, operating hours and location accuracy depend on available information. Some features require internet access or location permission. Tour entries are not all independently verified."""
def main():
 raw=os.environ.pop('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON','')
 info=json.loads(raw)
 if info.get('client_email')!='snow-world@snow-world-517103.iam.gserviceaccount.com':raise RuntimeError('Unexpected service identity')
 session=AuthorizedSession(service_account.Credentials.from_service_account_info(info,scopes=['https://www.googleapis.com/auth/androidpublisher']))
 del raw,info
 def call(method,url,**kwargs):
  res=session.request(method,url,timeout=180,**kwargs)
  if not res.ok:
   try: msg=str(res.json().get('error',{}).get('message',''))[:500]
   except Exception: msg='Unstructured error'
   if 'private_key' in msg.lower() or 'bearer ' in msg.lower():msg='redacted'
   raise RuntimeError(f'Play API {method} HTTP {res.status_code}: {msg}')
  return res.json() if res.content else {}
 edit=call('POST',BASE+'/edits',json={})['id']
 ep=BASE+'/edits/'+quote(edit,safe='')
 up=UPLOAD+'/edits/'+quote(edit,safe='')
 committed=False
 try:
  tracks=call('GET',ep+'/tracks').get('tracks',[])
  alpha=[t for t in tracks if t.get('track')=='alpha']
  if len(alpha)!=1:raise RuntimeError('Expected existing alpha track')
  releases=alpha[0].get('releases',[])
  if any(r.get('status')!='draft' or not set(r.get('versionCodes',[])).issubset({'1059','1060'}) for r in releases):raise RuntimeError('Unexpected release on alpha; preserve existing track')
  if any(int(v)>1060 for t in tracks for r in t.get('releases',[]) for v in r.get('versionCodes',[])):raise RuntimeError('A newer version is already assigned')
  bundle=Path('CraveRadar-1.9.5.aab')
  digest=hashlib.sha256(bundle.read_bytes()).hexdigest()
  existing=next((b for b in call('GET',ep+'/bundles').get('bundles',[]) if str(b.get('versionCode'))==VERSION),None)
  if existing:
   if existing.get('sha256','').lower()!=digest:raise RuntimeError('Version 1060 already exists with different bundle')
  else:
   with bundle.open('rb') as f:
    b=call('POST',up+'/bundles?uploadType=media',data=f,headers={'Content-Type':'application/octet-stream'})
   if str(b.get('versionCode'))!=VERSION:raise RuntimeError('Unexpected version code')
  call('PUT',ep+'/tracks/alpha',json={'track':'alpha','releases':[{'name':'1.9.5','versionCodes':[VERSION],'status':'draft','releaseNotes':[{'language':'en-US','text':'SnowFood Radar is now Crave Radar. Updated branding and added a direct privacy policy link. Existing saved maps remain compatible.'}]}]})
  assert len(SHORT)<=80 and len(FULL)<=4000
  call('PATCH',ep+'/listings/en-US',json={'title':'Crave Radar','shortDescription':SHORT,'fullDescription':FULL})
  def upload(kind,p):
   with Path(p).open('rb') as f:call('POST',up+'/listings/en-US/'+kind+'?uploadType=media',data=f,headers={'Content-Type':'image/png'})
  for kind,p in [('icon','store-assets/CraveRadar-icon-512.png'),('featureGraphic','store-assets/CraveRadar-feature-1024x500.png')]:
   # Only replace the exact branding assets in the temporary edit.
   if call('GET',ep+'/listings/en-US/'+kind).get('images'):call('DELETE',ep+'/listings/en-US/'+kind)
   upload(kind,p)
  existing_screens=call('GET',ep+'/listings/en-US/phoneScreenshots').get('images',[])
  if not existing_screens:
   for p in sorted(Path('store-assets/screenshots').glob('*.png')):upload('phoneScreenshots',p)
  else:print('Existing phone screenshots preserved:',len(existing_screens),flush=True)
  call('POST',ep+':validate')
  call('POST',ep+':commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW')
  committed=True
  print('CRAVE_PLAY_STAGED: 1.9.5 (1060), alpha draft, en-US title/descriptions, icon and feature graphic. Existing screenshots preserved or two actual screenshots added.',flush=True)
 finally:
  if not committed:
   try:call('DELETE',ep)
   except Exception:pass
if __name__=='__main__':
 try:main()
 except Exception as e:
  print(str(e) if isinstance(e,RuntimeError) else 'Failed: '+type(e).__name__,file=sys.stderr)
  sys.exit(1)
