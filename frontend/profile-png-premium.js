(() => {
'use strict';
const base=new URL('./assets/lidya-profile-png/',document.currentScript.src);
const theme=()=>document.documentElement.dataset.erisTheme==='dark'?'dark':'light';
const labels={'İlişki':'relationship','Hesap değiştir':'account','Çıkış yap':'logout'};
const historyBase=new URL('./assets/profile-history/',document.currentScript.src);
function historyButton(profile){const tabs=profile.querySelector('#erisProfileHub .eph-tabs');if(!tabs)return;let b=tabs.querySelector('[data-payment-history]');if(!b){b=document.createElement('button');b.type='button';b.className='pp-history-button';b.dataset.paymentHistory='1';b.setAttribute('aria-label','Lidya geçmişi');
b.setAttribute('data-l10n-aria-label','Lidya geçmişi');b.innerHTML='<img class="pp-history-art" alt="" aria-hidden="true"><span data-l10n="Lidya geçmişi">Lidya geçmişi</span>';b.addEventListener('click',e=>{e.preventDefault();e.stopPropagation();window.ErisPaymentAssistance?.openHistory?.()});const topup=tabs.querySelector('[data-tab="topup"],[data-modern-menu="topup"]');if(topup)topup.after(b);else tabs.append(b)}const img=b.querySelector('img'),src=new URL(theme()+'/topup.png',base).href;if(img.src!==src)img.src=src;}
function update(){const profile=document.getElementById('profile');if(!profile)return;historyButton(profile);for(const button of profile.querySelectorAll('#erisProfileHub .eph-tabs button')){const key=button.dataset.tab||button.dataset.modernMenu||
(button.dataset.accountAction==='switch'?'account':
 button.dataset.accountAction==='logout'?'logout':null)||Object.keys(labels).find(label=>button.textContent.trim().endsWith(label))&&labels[Object.keys(labels).find(label=>button.textContent.trim().endsWith(label))];if(!key)continue;const known=['info','posts','fan-ranking','game-ranking','collection','tasks','vip','topup','calls','notifications','privacy','blocked','rooms','suggestion','settings','relationship','account','logout'];if(!known.includes(key))continue;let picture=button.querySelector('img.pp-icon');if(!picture){picture=document.createElement('img');picture.className='pp-icon';picture.alt='';picture.setAttribute('aria-hidden','true');picture.decoding='async';const old=button.querySelector('.emp-icon,.eph-icon');if(old)old.replaceWith(picture);else button.prepend(picture)}const src=new URL(theme()+'/'+(key==='game-ranking'?'game-ranking-v2':key)+'.png',base).href;if(picture.src!==src)picture.src=src;button.dataset.pngProfile=key}}
let pending=false;function schedule(){if(pending)return;pending=true;queueMicrotask(()=>{pending=false;update()})}
function start(){update();const profile=document.getElementById('profile');if(profile)new MutationObserver(records=>{if(records.some(r=>[...r.addedNodes].some(n=>n.nodeType===1&&!n.classList.contains('pp-icon'))))schedule()}).observe(profile,{childList:true,subtree:true})}
new MutationObserver(schedule).observe(document.documentElement,{attributes:true,attributeFilter:['data-eris-theme']});window.addEventListener('erischat:theme',schedule);if(document.readyState==='loading')document.addEventListener('DOMContentLoaded',start,{once:true});else start();
})();

