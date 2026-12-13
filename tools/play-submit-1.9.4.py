"""Stage only the existing SnowFood Radar closed-test release. Never print credentials."""
import json, os, sys
from urllib.parse import quote
from google.oauth2 import service_account
from google.auth.transport.requests import AuthorizedSession

PACKAGE = 'com.snowmastered.foodradar'
VERSION = '1059'
BASE = 'https://androidpublisher.googleapis.com/androidpublisher/v3/applications/'+PACKAGE
UPLOAD = 'https://androidpublisher.googleapis.com/upload/androidpublisher/v3/applications/'+PACKAGE

def main():
    raw=os.environ.pop('GOOGLE_PLAY_SERVICE_ACCOUNT_JSON','')
    if not raw:
        raise RuntimeError('Missing GOOGLE_PLAY_SERVICE_ACCOUNT_JSON repository secret')
    info=json.loads(raw)
    if info.get('client_email')!='snow-world@snow-world-517103.iam.gserviceaccount.com':
        raise RuntimeError('Unexpected service account identity')
    creds=service_account.Credentials.from_service_account_info(info,scopes=['https://www.googleapis.com/auth/androidpublisher'])
    del info,raw
    session=AuthorizedSession(creds)
    def call(method,url,**kwargs):
        response=session.request(method,url,timeout=120,**kwargs)
        if not response.ok:
            try:
                err=response.json().get('error',{})
                message=str(err.get('message',''))[:500]
                # Only server-side error messages, never local credentials or headers.
                if 'private_key' in message.lower() or 'bearer ' in message.lower(): message='redacted'
            except Exception:
                message='No structured error'
            raise RuntimeError(f'Play API {method} HTTP {response.status_code}: {message}')
        return response.json() if response.content else {}
    edit=call('POST',BASE+'/edits',json={})['id']
    print('Google Play authenticated; SnowFood Radar application edit opened.',flush=True)
    endpoint=BASE+'/edits/'+quote(edit,safe='')
    committed=False
    try:
        tracks=call('GET',endpoint+'/tracks').get('tracks',[])
        for track in tracks:
            print('Track:',track.get('track'),'versions:',[(r.get('versionCodes',[]),r.get('status')) for r in track.get('releases',[])],flush=True)
        # Never touch production, open testing, internal testing or form-factor tracks.
        # Explicit default closed testing track; an empty track is valid for a first release.
        closed=[t for t in tracks if t.get('track')=='alpha']
        if len(closed)!=1:
            raise RuntimeError('Default alpha closed testing track not found; no track changed.')
        t=closed[0]; name=t['track']; releases=t.get('releases',[])
        first_release=not releases
        if any(r.get('status')!='completed' for r in releases):
            raise RuntimeError('Existing closed test has an unfinished release; no track changed.')
        all_versions=[int(v) for t0 in tracks for r in t0.get('releases',[]) for v in r.get('versionCodes',[])]
        if any(VERSION in r.get('versionCodes',[]) for r in releases):
            print('Version already assigned to the selected closed track; no change needed.',flush=True)
            return
        if all_versions and max(all_versions)>=int(VERSION):
            raise RuntimeError('A version code at least as high as 1059 already exists on a track; no change made.')
        bundles=call('GET',endpoint+'/bundles').get('bundles',[])
        existing=next((b for b in bundles if str(b.get('versionCode'))==VERSION),None)
        if existing:
            if existing.get('sha256','').lower()!='463d7567c4240fa6dc2d1cc27ef033a4e4fc8f3918c16781d52d20a962be4ae2':
                raise RuntimeError('Existing bundle version has different or unavailable checksum; no change made.')
        else:
            with open('SnowFoodRadar-1.9.4.aab','rb') as f:
                uploaded=call('POST',UPLOAD+'/edits/'+quote(edit,safe='')+'/bundles?uploadType=media',data=f,headers={'Content-Type':'application/octet-stream'})
            if str(uploaded.get('versionCode'))!=VERSION:
                raise RuntimeError('Unexpected uploaded version code.')
        release={'name':'1.9.4','versionCodes':[VERSION],'status':('draft' if first_release else 'completed'),'releaseNotes':[{'language':'en-US','text':'Improved location matching, nearby radar diagnostics, map recovery, offline saved locations, and family map imports.'}]}
        call('PUT',endpoint+'/tracks/'+quote(name,safe=''),json={'track':name,'releases':[release]})
        call('POST',endpoint+':validate')
        # Keep the first release in draft status; never target production.
        # A draft on an empty track is not rolled out. This app requires the
        # default review behavior; do not set changesNotSentForReview for drafts.
        if first_release:
            call('POST',endpoint+':commit?changesInReviewBehavior=ERROR_IF_IN_REVIEW')
        else:
            call('POST',endpoint+':commit?changesNotSentForReview=true&changesInReviewBehavior=ERROR_IF_IN_REVIEW')
        committed=True
        print('PLAY_STAGED: version 1.9.4 (1059), closed track '+name+(' (draft)' if first_release else '')+'. Review and publishing status must be checked in Play Console.',flush=True)
    finally:
        if not committed:
            try: call('DELETE',endpoint)
            except Exception: print('Could not discard temporary edit; it will expire.',flush=True)

if __name__=='__main__':
    try: main()
    except Exception as e:
        # Credential parsing/refresh failures can contain sensitive details; don't print them.
        if isinstance(e,RuntimeError): print(str(e),file=sys.stderr)
        else: print('Publishing failed: '+type(e).__name__+' (credential or transport details suppressed)',file=sys.stderr)
        sys.exit(1)
