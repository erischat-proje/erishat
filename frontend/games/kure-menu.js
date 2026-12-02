(()=>{'use strict';
const base=new URL('../assets/lidya-kure/',document.currentScript.src);
const scene=()=>new URL('../lidya-games-cards-v220/'+(document.documentElement.dataset.erisTheme==='dark'?'dark':'light')+'/kure.png',base).href;
function install(){
 const launcher=document.querySelector('#games .eg-launcher-grid');
 if(launcher&&!launcher.querySelector('.kk-launcher-card')){const b=document.createElement('button');b.type='button';b.className='eg-launcher-card kk-launcher-card';b.dataset.game='kure';b.innerHTML='<img class="pg-cover" alt="" aria-hidden="true"><span class="eg-lc-title">Kaderin Küresi</span><span class="eg-lc-desc">200.704 yol · Mistik çark ve tumble</span><span class="eg-lc-play"><span>Oyna</span><span aria-hidden="true">→</span></span>';b.onclick=()=>window.ErisGameKure.open();launcher.append(b);}
 const image=launcher?.querySelector('.kk-launcher-card .pg-cover');if(image&&image.src!==scene())image.src=scene();
 const m=document.getElementById('erisGamesModal'),grid=m?.querySelector('.eg-keys');if(!grid||grid.style.display==='none'||m.querySelector('[data-scope]')?.textContent!=='KİŞİSEL OYUNLAR'||grid.querySelector('[data-game="kure"]'))return;
 const b=document.createElement('button');b.type='button';b.dataset.game='kure';(globalThis.window?.LidyaI18n?.bindText?globalThis.window.LidyaI18n.bindText(b,"Kaderin Küresi",[],"textContent"):b.textContent="Kaderin Küresi");b.onclick=()=>window.ErisGameKure.open();grid.append(b);
}
let queued=false;const schedule=()=>{if(queued)return;queued=true;requestAnimationFrame(()=>{queued=false;install();});};new MutationObserver(schedule).observe(document.body,{childList:true,subtree:true});new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['data-eris-theme']});install();
})();
