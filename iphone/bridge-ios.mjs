import { CapacitorHttp } from '@capacitor/core';
import { Geolocation } from '@capacitor/geolocation';
import { Filesystem, Directory, Encoding } from '@capacitor/filesystem';
import { Share } from '@capacitor/share';
import { Browser } from '@capacitor/browser';
import { App } from '@capacitor/app';
const K='snowfood.db';
let db='', writes=Promise.resolve(), restored=false;
function valid(s){try{const v=JSON.parse(s);return Array.isArray(v.places)&&Array.isArray(v.sources);}catch{return false;}}
function local(){try{return localStorage.getItem(K)||'';}catch{return '';}}
async function disk(){try{const r=await Filesystem.readFile({path:'map.json',directory:Directory.Data,encoding:Encoding.UTF8});return typeof r.data==='string'?r.data:'';}catch{return '';}}
export async function initIOS(){
 const l=local(),d=await disk();db=valid(l)?l:valid(d)?d:'';
 if(db){try{localStorage.setItem(K,db);}catch{}}
 restored=true;
 App.addListener('appStateChange',({isActive})=>{if(isActive)window.SnowApp?.onResume();else window.SnowApp?.onPause();});
}
const fail=(error)=>({ok:false,error});
function unsupported(){return Promise.resolve(fail('This feature is not available in the iPhone preview yet.'));}
function saveData(s){
 if(!restored||!valid(s))return false;
 try{localStorage.setItem(K,s);}catch{return false;}
 db=s;
 writes=writes.catch(()=>{}).then(async()=>{
  try{
   // Keep a recovery copy of the previous valid native snapshot.
   const prev=await disk();
   if(valid(prev))await Filesystem.writeFile({path:'map.previous.json',data:prev,directory:Directory.Data,encoding:Encoding.UTF8});
   await Filesystem.writeFile({path:'map.json',data:s,directory:Directory.Data,encoding:Encoding.UTF8});
  }catch(e){console.warn('Native map backup failed',e);}
 });
 return true;
}
async function http(req){
 try{
  const u=new URL(req.url);
  if(u.protocol!=='https:'||u.username||u.password||/^(localhost|127\.|10\.|192\.168\.|169\.254\.|172\.(1[6-9]|2\d|3[01])\.|\[)/i.test(u.hostname))return fail('Only public HTTPS endpoints are supported on iOS');
  const ms=Math.max(1000,Math.min(req.timeoutMs||30000,180000));
  const r=await CapacitorHttp.request({url:u.href,method:req.method||'GET',headers:req.headers||{},data:req.body||undefined,responseType:req.as==='base64'?'arraybuffer':'text',connectTimeout:ms,readTimeout:ms});
  const headers=r.headers||{};
  const ct=Object.entries(headers).find(([k])=>k.toLowerCase()==='content-type')?.[1]||'';
  return {ok:r.status>=200&&r.status<300,status:r.status,url:r.url||u.href,contentType:ct,body:typeof r.data==='string'?r.data:JSON.stringify(r.data)};
 }catch(e){return {ok:false,status:0,error:String(e.message||e),url:req.url};}
}
async function location(opts={}){
 try{
  let p=await Geolocation.checkPermissions();
  if(p.location!=='granted'){
   if(!opts.prompt)return fail('permission');
   p=await Geolocation.requestPermissions();
   if(p.location!=='granted')return fail('permission');
  }
  const r=await Geolocation.getCurrentPosition({enableHighAccuracy:true,timeout:15000,maximumAge:30000});
  return {ok:true,lat:r.coords.latitude,lng:r.coords.longitude,accuracy:r.coords.accuracy};
 }catch(e){return fail(String(e.message||e));}
}
function openFile(mime){
 return new Promise(resolve=>{
  const el=document.createElement('input');el.type='file';el.accept=mime==='*/*'?'':mime;
  el.style.display='none';document.body.appendChild(el);
  const done=v=>{el.remove();resolve(v);};
  el.oncancel=()=>done(fail('cancelled'));
  el.onchange=async()=>{try{const f=el.files[0];if(!f)return done(fail('cancelled'));if(f.size>25*1024*1024)return done(fail('File exceeds 25 MB'));done({ok:true,name:f.name,text:await f.text()});}catch(e){done(fail(String(e)));}};
  el.click();
 });
}
async function saveFile(name,mime,text){
 try{
  name=String(name).replace(/[^a-zA-Z0-9._-]/g,'_').slice(0,128);
  const f=await Filesystem.writeFile({path:name,data:text,directory:Directory.Cache,encoding:Encoding.UTF8});
  await Share.share({title:name,files:[f.uri]});
  return {ok:true};
 }catch(e){return fail(String(e.message||e));}
}
async function openExternal(url){
 try{const u=new URL(url);if(u.protocol==='https:')await Browser.open({url:u.href});else if(u.protocol==='http:')await Browser.open({url:u.href});}catch{}
}
export const LIMITS=Object.freeze({ocrImage:90000,ocrMedia:240000,thumb:30000,renderPage:75000,httpExtra:20000,location:45000});
export const native={
 available:true, ios:true, http, loadData:()=>db,saveData,location,saveFile,openFile,openExternal,
 getSecret:()=>'',setSecret:()=>false,
 ocrMedia:unsupported,ocrImage:unsupported,saveThumb:unsupported,uploadMedia:unsupported,pickMedia:unsupported,releaseMedia:()=>{},mediaThumb:unsupported,
 share:(text,subject)=>Share.share({text,title:subject||'Crave Radar'}).catch(()=>{}),haptic:()=>{},
 renderPage:null,openViewer:async(url)=>{await openExternal(url);return fail('cancelled');},
 signinStatus:()=>({}),clearSignins:async()=>({ok:true}),
 setAlerts:unsupported,driveRadar:unsupported,alertSettings:()=>{},alertsStatus:async()=>({ok:false,enabled:false,background:false,driving:false}),
 info:()=>({version:'1.0.0',versionCode:1,platform:'ios'}),ready:()=>{},exit:()=>{}
};
