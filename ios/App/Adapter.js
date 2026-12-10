// Mirrors Android's existing bridge. Unsupported operations return explicit errors.
(() => {
  let db = window.__snowInitialDB || '';
  delete window.__snowInitialDB;
  const post = (method,args,id) => window.webkit.messageHandlers.snow.postMessage({method,args,...(id === undefined ? {} : {id})});
  const asyncMethods = ['http','getLocation','ocrMedia','ocrImage','saveThumb','uploadMedia','pickMedia','mediaThumb','saveFile','openFile','renderPage','openViewer','clearSignins','setAlerts','alertsStatus'];
  const syncMethods = ['releaseMedia','openExternal','shareText','haptic','ready','exitApp'];
  const native = {
    loadData: () => db,
    saveData: s => { db = s; post('saveData',[s]); return true; },
    getSecret: () => '',
    setSecret: () => false,
    signinStatus: () => '{}',
    appInfo: () => JSON.stringify({version:'0.5.2-ios-beta',versionCode:1,platform:'ios'})
  };
  for (const m of asyncMethods) native[m] = (...args) => post(m,args.slice(0,-1),args.at(-1));
  for (const m of syncMethods) native[m] = (...args) => post(m,args);
  window.SnowNative = native;
})();