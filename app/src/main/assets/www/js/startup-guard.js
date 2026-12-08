// Report a genuine startup failure instead of leaving apparently live but inert buttons.
(function(){
 var started=false;
 function show(){
  if(started||document.documentElement.dataset.uiReady==='true')return;
  started=true;
  var box=document.createElement('div');
  box.setAttribute('role','alert');
  box.style.cssText='position:fixed;inset:12px auto auto 12px;right:12px;z-index:99;padding:16px;background:#192525;color:#fff;border:1px solid #62dfb2;border-radius:16px';
  var p=document.createElement('p');p.textContent='SnowFood Radar could not finish opening. Your saved data has not been cleared.';
  var b=document.createElement('button');b.textContent='Restart interface';b.className='btn primary block';b.addEventListener('click',function(){location.reload()});
  box.appendChild(p);box.appendChild(b);document.body.appendChild(box);
 }
 window.addEventListener('error',function(){if(document.documentElement.dataset.uiReady!=='true')show()});
 setTimeout(function(){if(document.documentElement.dataset.uiReady!=='true')show()},15000);
})();
