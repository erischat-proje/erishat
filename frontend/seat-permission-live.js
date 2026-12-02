(() => {
'use strict';

const seatTr=key=>window.LidyaI18n?.t(key)??key;

function seatFormat(key,args=[]){
  return window.LidyaI18n?.format(key,args)
    ??String(key).replace(
      /[{]([0-9]+)[}]/g,
      (_,i)=>String(
        (typeof args[i]==='function'
          ?args[i]():args[i])??''
      )
    );
}

function seatText(node,key,args=[],attr='textContent'){
  if(!node)return;
  const marker=attr==='textContent'?'data-l10n':'data-l10n-'+attr;

  if(args.length){
    // A previous static marker must not overwrite a formatted value.
    node.removeAttribute(marker);
    if(window.LidyaI18n?.bindText){
      window.LidyaI18n.bindText(node,key,args,attr);
      return;
    }
    const value=seatFormat(key,args);
    if(attr==='textContent')node.textContent=value;
    else node.setAttribute(attr,value);
    return;
  }

  // Static system keys and server messages without arguments are not templates.
  // Preserve literal braces and remove any earlier formatted binding.
  const value=seatTr(key);
  if(window.LidyaI18n?.rawText)window.LidyaI18n.rawText(node,value,attr);
  else if(attr==='textContent')node.textContent=value;
  else node.setAttribute(attr,value);
  node.setAttribute(marker,key);
}

const api=(path,method='GET',data)=>window.ErisPlatform.api('/rooms/'+encodeURIComponent(window.ErisCurrentRoomId)+path,{method,...(data!==undefined?{body:JSON.stringify(data)}:{})});
const esc=v=>String(v??'').replace(/[&<>"']/g,c=>({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));
let modal=null,timer=null,busy=false,activeRoom=null;
const handled=new Set();
const noticeStyle=document.createElement('style');noticeStyle.textContent=".seat-permission-notice{position:fixed;right:14px;bottom:110px;z-index:62000;width:min(370px,calc(100vw - 28px));box-sizing:border-box;padding:20px;border-radius:20px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 92%, transparent);backdrop-filter:blur(12px);color:var(--ui-ink);box-shadow:0 14px 45px var(--ui-shadow)}.seat-permission-notice button{min-width:42px;min-height:42px;padding:10px;border:1px solid var(--ui-line);border-radius:12px;color:var(--ui-ink);background:color-mix(in srgb, var(--ui-raised) 7%, transparent)}.seat-permission-notice [data-close]{position:absolute;right:6px;top:6px;min-width:30px;min-height:30px;padding:4px}";document.head.append(noticeStyle);
function close(){modal?.remove();modal=null}
function panel(title,args=[]){close();const el=document.createElement('div');el.id='seatPermissionPanel';el.innerHTML="<style>#seatPermissionPanel{position:fixed;inset:0;z-index:61000;display:grid;place-items:center;padding:18px;background:color-mix(in srgb, var(--ui-panel) 76%, transparent);backdrop-filter:blur(15px);color:var(--ui-ink)}#seatPermissionPanel section{box-sizing:border-box;width:min(470px,100%);max-height:86dvh;overflow:auto;padding:0;border:1px solid var(--ui-line);border-radius:26px;background:linear-gradient(155deg,color-mix(in srgb, var(--ui-panel) 98%, transparent),color-mix(in srgb, var(--ui-panel) 98%, transparent));box-shadow:0 28px 80px var(--ui-shadow),inset 0 1px var(--ui-shadow)}#seatPermissionPanel header{position:sticky;top:0;z-index:2;display:flex;justify-content:space-between;gap:12px;align-items:center;padding:18px 20px;border-bottom:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 92%, transparent);backdrop-filter:blur(14px)}#seatPermissionPanel h3{font-size:18px;letter-spacing:.2px;margin:0;color:var(--ui-gold)}#seatPermissionPanel [data-content]{padding:18px 20px 20px}#seatPermissionPanel button,.seat-permission-notice button{min-width:42px;min-height:42px;padding:10px 15px;border:1px solid var(--ui-line);border-radius:13px;color:var(--ui-ink);background:color-mix(in srgb, var(--ui-raised) 7%, transparent);font-weight:700;transition:transform .15s ease,border-color .15s ease,background .15s ease}#seatPermissionPanel button:active,.seat-permission-notice button:active{transform:scale(.97)}#seatPermissionPanel button:disabled{opacity:.48}#seatPermissionPanel header [data-close]{padding:0;width:40px;min-width:40px;font-size:23px;background:color-mix(in srgb, var(--ui-panel) 5%, transparent)}#seatPermissionPanel .accept{background:linear-gradient(135deg,var(--ui-ok-bg),var(--ui-ok-bg));border-color:var(--ui-ok)}#seatPermissionPanel .reject{background:linear-gradient(135deg,var(--ui-danger-bg),var(--ui-danger-bg));border-color:var(--ui-danger)}#seatPermissionPanel .seat-permission-state{padding:16px;margin-bottom:15px;border:1px solid var(--ui-line);border-radius:17px;background:color-mix(in srgb, var(--ui-panel) 5%, transparent)}#seatPermissionPanel .seat-permission-state strong{display:flex;align-items:center;gap:8px;margin-bottom:6px;color:var(--ui-ink);font-size:15px}#seatPermissionPanel .seat-permission-state p{margin:0}#seatPermissionPanel .seat-permission-actions{display:grid;grid-template-columns:1fr 1fr;gap:10px}#seatPermissionPanel .seat-person{display:flex;align-items:center;gap:12px;padding:12px;margin:8px 0;border:1px solid var(--ui-line);border-radius:16px;background:color-mix(in srgb, var(--ui-panel) 4%, transparent)}#seatPermissionPanel .portrait{position:relative;flex:none;width:52px;height:52px;display:grid;place-items:center;font-size:25px}#seatPermissionPanel .portrait img{width:42px;height:42px;border-radius:50%;object-fit:cover}#seatPermissionPanel .portrait img.frame{position:absolute;width:52px;height:52px;inset:0;object-fit:contain}#seatPermissionPanel .seat-person b{flex:1;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}#seatPermissionPanel p{font-size:13px;line-height:1.55;color:var(--ui-ink)}#seatPermissionPanel [data-error]{margin:0;padding:0 20px 18px;color:var(--ui-danger)}.seat-permission-notice{position:fixed;right:14px;bottom:110px;z-index:62000;width:min(370px,calc(100vw - 28px));box-sizing:border-box;padding:20px;border-radius:20px;border:1px solid var(--ui-line);background:color-mix(in srgb, var(--ui-panel) 96%, transparent);backdrop-filter:blur(14px);color:var(--ui-ink);box-shadow:0 18px 55px var(--ui-shadow)}.seat-permission-notice [data-close]{position:absolute;right:6px;top:6px;min-width:30px;min-height:30px;padding:4px}@media(max-width:480px){#seatPermissionPanel{padding:12px}#seatPermissionPanel section{border-radius:22px}#seatPermissionPanel header{padding:16px}#seatPermissionPanel [data-content]{padding:16px}}</style><section role=\"dialog\" aria-modal=\"true\" aria-label=\""+esc(title)+'"><header><h3>✋ '+esc(title)+'</h3><button data-close aria-label="Kapat">×</button></header><div data-content></div><p data-error role="status"></p></section>';document.body.append(el);modal=el;
seatText(
  el.querySelector('section'),
  title,args,'aria-label'
);
seatText(
  el.querySelector('h3'),
  '✋ {0}',[()=>seatFormat(title,args)]
);
seatText(
  el.querySelector('[data-close]'),
  'Kapat',[],'aria-label'
);el.querySelector('[data-close]').onclick=close;el.onclick=e=>{if(e.target===el)close()};el.onkeydown=e=>{if(e.key==='Escape')close();if(e.key==='Tab'){const items=[...el.querySelectorAll('button:not(:disabled)')];if(!items.length)return;if(e.shiftKey&&document.activeElement===items[0]){e.preventDefault();items.at(-1).focus()}else if(!e.shiftKey&&document.activeElement===items.at(-1)){e.preventDefault();items[0].focus()}}};el.querySelector('[data-close]').focus();return el}
function action(el,button,fn){button.onclick=async()=>{button.disabled=true;try{await fn()}catch(e){if(el.isConnected)seatText(
  el.querySelector('[data-error]'),
  e.message||'İşlem tamamlanamadı.'
)}finally{button.disabled=false}}}
function person(row){const div=document.createElement('div');div.className='seat-person';const portrait=document.createElement('span');portrait.className='portrait';const url=window.ErisChatCosmetics?.assetUrl?.(row.avatar_asset)||row.avatar_asset;if(url){const image=document.createElement('img');image.src=url;image.alt='';portrait.append(image)}else portrait.textContent=row.avatar||'👤';const frame=window.ErisChatCosmetics?.assetUrl?.(row.frame_asset)||row.frame_asset;if(frame){const image=document.createElement('img');image.src=frame;image.alt='';image.className='frame';portrait.append(image)}const name=document.createElement('b');name.textContent=row.nickname;div.append(portrait,name);return div}
async function openSettings(){const el=panel('Koltuk İzni');try{const state=await api('/seat-permission');if(modal!==el)return;if(!state.can_manage)throw new Error('Yalnızca oda sahibi ve aktif moderatörler erişebilir.');const body=el.querySelector('[data-content]');body.innerHTML='<div class="seat-permission-state"><strong>'+(state.enabled?'✋ Koltuk izni aktif':'○ Koltuk izni kapalı')+'</strong><p>'+(state.enabled?'Boş koltuklarda el işareti görünür. Kullanıcıların oturma talepleri oda yönetiminin onayına gelir ve koltuğa kullanıcı davet edilebilir.':'Kullanıcılar uygun boş koltuklara doğrudan oturabilir. Koltuğa davet özelliği gizlidir.')+'</p></div><div class="seat-permission-actions"><button class="accept" data-on '+(state.enabled?'disabled':'')+'>✋ Koltuk İznini Aç</button><button class="reject" data-off '+(!state.enabled?'disabled':'')+'>Koltuk İznini Kapat</button></div>';for(const node of body.querySelectorAll(
  '.seat-permission-state strong,'
  +'.seat-permission-state p,'
  +'[data-on],[data-off]'
)){
  seatText(node,node.textContent);
}
for(const enabled of [true,false])action(el,body.querySelector(enabled?'[data-on]':'[data-off]'),async()=>{await api('/seat-permission','PUT',{enabled});
if(!window.__erisRoomPermissions)window.__erisRoomPermissions={};
window.__erisRoomPermissions.seat_permission=enabled;
await window.ErisRoomUI?.refresh?.();
window.dispatchEvent(new CustomEvent('erischat:seat-permission-changed',{detail:{enabled}}));
await openSettings()})}catch(e){seatText(
  el.querySelector('[data-error]'),
  e.message||'İşlem tamamlanamadı.'
)}}
async function openSeat(number){const el=panel('{0}. Koltuk • Oturma Talepleri',[number]);try{const state=await api('/seat-permission');if(modal!==el)return;if(!state.can_manage)throw new Error('Bu panel oda yetkililerine açıktır.');const body=el.querySelector('[data-content]');const rows=state.actions.filter(a=>a.kind==='request'&&a.seat_number===number);if(!rows.length)body.innerHTML='<p data-l10n="Bu koltuk için bekleyen talep yok.">Bu koltuk için bekleyen talep yok.</p>';for(const row of rows){const card=person(row);for(const accept of [true,false]){const b=document.createElement('button');b.textContent=accept?'✓':'✕';b.className=accept?'accept':'reject';seatText(
  b,accept?'Oturmayı onayla':'Oturma talebini reddet',
  [],'aria-label'
);action(el,b,async()=>{await api('/seat-actions/'+row.id+'/decision','POST',{accept});await window.ErisRoomUI?.refresh?.();await openSeat(number)});card.append(b)}body.append(card)}if(state.enabled){const invite=document.createElement('button');invite.type='button';seatText(invite,'👤 Odadan Kullanıcı Davet Et');invite.onclick=()=>openInvite(number);body.append(invite)}const sit=document.createElement('button');seatText(sit,'Kendim otur');action(el,sit,async()=>{await window.ErisRoom.joinSeat(window.ErisCurrentRoomId,number);await window.ErisRoomUI.refresh();close()});body.append(sit)}catch(e){seatText(
  el.querySelector('[data-error]'),
  e.message||'İşlem tamamlanamadı.'
)}}
async function openInvite(number){const el=panel('{0}. Koltuk • Davet Et',[number]);try{const state=await api('/seat-permission');if(modal!==el)return;if(!state.can_manage)throw new Error('Davet yetkiniz yok.');if(!state.enabled)throw new Error('Koltuk daveti için önce Koltuk İznini açın.');const body=el.querySelector('[data-content]');const members=Array.isArray(state.members)?state.members.filter(row=>row&&row.user_id):[];if(!members.length)body.innerHTML='<p data-l10n="Şu anda odada davet edilebilecek kullanıcı yok.">Şu anda odada davet edilebilecek kullanıcı yok.</p>';for(const row of members){const card=person(row),button=document.createElement('button');button.textContent='+';button.className='accept';seatText(
  button,'{0} adlı kullanıcıyı davet et',
  [row.nickname],'aria-label'
);action(el,button,async()=>{await api('/seats/'+number+'/invite','POST',{user_id:row.user_id});button.textContent='✓';button.onclick=null});card.append(button);body.append(card)}}catch(e){seatText(
  el.querySelector('[data-error]'),
  e.message||'İşlem tamamlanamadı.'
)}}
function floating(text,key,buttons=[],onClose=null){if(document.querySelector('[data-seat-alert="'+key+'"]'))return;const el=document.createElement('div');el.className='seat-permission-notice';el.dataset.seatAlert=key;el.innerHTML='<button data-close aria-label="Kapat">×</button><p></p><div data-actions></div><p data-error role="status"></p>';if(typeof text==='object'&&text!==null){
  seatText(el.querySelector('p'),text.key,text.args);
}else{
  seatText(el.querySelector('p'),text);
}
seatText(
  el.querySelector('[data-close]'),
  'Kapat',[],'aria-label'
);el.querySelector('[data-close]').onclick=async()=>{try{if(onClose)await onClose();el.remove();handled.add(key)}catch(e){seatText(
  el.querySelector('[data-error]'),
  e.message||'İşlem tamamlanamadı.'
)}};for(const [label,fn] of buttons){const b=document.createElement('button');seatText(b,label);action(el,b,async()=>{await fn();el.remove();handled.add(key)});el.querySelector('[data-actions]').append(b)}document.body.append(el)}
async function poll(){const id=window.ErisCurrentRoomId;if(!id||busy||document.visibilityState==='hidden')return;busy=true;try{const state=await api('/seat-permission');if(window.ErisCurrentRoomId!==id||activeRoom!==id)return;for(const n of state.notices){const key='n'+n.id;if(handled.has(key))continue;floating(n.text,key,[['Tamam',async()=>{await api('/seat-notices/'+n.id+'/seen','POST',{})}]],async()=>{await api('/seat-notices/'+n.id+'/seen','POST',{})})}
for(const row of state.actions){if(row.kind!=='invite'||!row.own||handled.has(row.id))continue;floating({
  key:'{0} numaralı koltuk için mikrofon daveti aldınız.',
  args:[row.seat_number]
},row.id,[['Kabul Et',async()=>{await api('/seat-actions/'+row.id+'/decision','POST',{accept:true});await window.ErisRoomUI.refresh()}],['Reddet',async()=>{await api('/seat-actions/'+row.id+'/decision','POST',{accept:false})}]]);}const pending=new Set(state.actions.filter(a=>a.kind==='invite'&&a.own).map(a=>a.id));document.querySelectorAll('[data-seat-alert]').forEach(el=>{if(!el.dataset.seatAlert.startsWith('n')&&!pending.has(el.dataset.seatAlert))el.remove()});await window.ErisRoomUI?.refresh?.();}catch{}finally{busy=false}}
function closeUi(){
  close();
  document.querySelectorAll('.seat-permission-notice').forEach(e=>e.remove());
}
window.ErisSeatPermissions={openSettings,openSeat,invite:openInvite,closeUi};
window.addEventListener('erischat:room-opened',()=>{if(activeRoom!==window.ErisCurrentRoomId){close();handled.clear();document.querySelectorAll('.seat-permission-notice').forEach(e=>e.remove())}activeRoom=window.ErisCurrentRoomId;clearInterval(timer);poll();timer=setInterval(poll,3000)});
window.addEventListener('erischat:room-closed',()=>{clearInterval(timer);activeRoom=null;close();document.querySelectorAll('.seat-permission-notice').forEach(e=>e.remove())});
})();
